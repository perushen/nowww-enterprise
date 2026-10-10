import { Prisma } from "@prisma/client";
import { CommerceError } from "@/lib/commerce-error";
import { prisma } from "@/lib/prisma";

type Pickup = { address: string; lat: number; lng: number };
type Merchant = { pickupVerified?: boolean; approvalStatus?: string; proposalOnly?: boolean; user?: { address?: unknown } } | null;
function place(value: unknown): value is Pickup {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const p = value as Partial<Pickup>;
  return typeof p.address === "string" && p.address.trim().length >= 3 && p.address.length <= 300 &&
    typeof p.lat === "number" && Number.isFinite(p.lat) && Math.abs(p.lat) <= 90 &&
    typeof p.lng === "number" && Number.isFinite(p.lng) && Math.abs(p.lng) <= 180;
}

/** Vendor.pickupVerified is the reviewed shop pin, not a driver's collection OTP. */
export function assertMerchantPickup(merchant: Merchant, quotedPickup?: unknown): Pickup {
  if (!merchant || merchant.pickupVerified !== true || !place(merchant.user?.address))
    throw new CommerceError("This merchant's delivery pickup point needs verification. Choose collection or try again later.");
  const current = merchant.user.address;
  if (quotedPickup !== undefined && (!place(quotedPickup) || current.address !== quotedPickup.address || current.lat !== quotedPickup.lat || current.lng !== quotedPickup.lng))
    throw new CommerceError("Merchant pickup address changed. Request a new quote.");
  return { address: current.address, lat: current.lat, lng: current.lng };
}

/** The owner changes the pin under the reciprocal Vendor FOR UPDATE lock. */
export async function lockMerchantPickup(tx: Prisma.TransactionClient, vendorId: string, quotedPickup: unknown) {
  if (!place(quotedPickup)) throw new CommerceError("Merchant pickup address changed. Request a new quote.");
  await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Vendor" WHERE "id" = ${vendorId} FOR SHARE`);
  const merchant = await tx.vendor.findUnique({ where: { id: vendorId } });
  if (!merchant || merchant.proposalOnly || merchant.approvalStatus !== "APPROVED")
    throw new CommerceError("This merchant is no longer available to take orders. Review your basket.");
  await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "User" WHERE "id" = ${merchant.userId} FOR SHARE`);
  const user = await tx.user.findUnique({ where: { id: merchant.userId }, select: { address: true } });
  assertMerchantPickup({ ...merchant, user: user ?? undefined }, quotedPickup);
}

/** Revalidate persisted delivery orders, including legacy untracked/no-cart orders. */
export async function assertCheckoutPickup(booking: { vendorId: string | null; fulfillment: string | null; pickup: unknown }) {
  if (!booking.vendorId || booking.fulfillment !== "delivery") return;
  await prisma.$transaction(tx => lockMerchantPickup(tx, booking.vendorId!, booking.pickup));
}

/** Re-onboarding must merge the address read after the owner's pin lock. */
export async function readOnboardingUser(tx: Prisma.TransactionClient, email: string) {
  let user = await tx.user.findUnique({ where: { email } });
  if (user?.role === "VENDOR") {
    await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Vendor" WHERE "userId" = ${user.id} FOR UPDATE`);
    await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "User" WHERE "id" = ${user.id} FOR UPDATE`);
    user = await tx.user.findUnique({ where: { email } });
  }
  return user;
}
