import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { hasSupabase } from "@/lib/env";
import { PLACEHOLDER_OWNER } from "@/lib/proposal-go-live";

/**
 * Handing a pilot proposal store to its real owner, and confirming its pickup
 * point. Shared by scripts/wire-pilot-accounts.mts and the operator's own page
 * (/admin/approvals), so there is one set of rules whichever is used. Both
 * used to need a terminal with the production database's credentials.
 */

export class PilotAccountError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
  }
}

/** Emails read from the database are shown like this: enough to recognise, not a list to copy. */
export function maskedEmail(email: string) {
  const [name, domain] = email.split("@");
  return domain ? `${name.slice(0, 1)}***@${domain}` : "***";
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/**
 * Make `email`'s account the owner of `vendorId`.
 *
 * Refuses an account that is an operator's or a General's, an account that
 * already owns another store, and -- unless `force` -- a store that already has
 * a real owner, which would strand them. `force` is for the command line only.
 */
export async function linkStoreOwner(input: { vendorId: string; email: string; force?: boolean }) {
  const email = input.email.trim().toLowerCase();
  if (!email.includes("@")) throw new PilotAccountError("Enter the owner's email address.", 400);
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    throw new PilotAccountError(`No account for ${email}. The owner signs up at /onboard/customer first (not /onboard/merchant, which makes a second store).`, 404);
  }
  // Linking makes the account a merchant. An operator or a General linked by
  // mistake would lose what they are.
  if (user.role !== "USER" && user.role !== "VENDOR") {
    throw new PilotAccountError(`${email} has the role ${user.role}. Link the store owner's own account, never an operator's or a General's.`);
  }
  // With Supabase on, an account with no identity cannot sign in, so the
  // console could never be opened: fail now rather than produce that dead end.
  if (hasSupabase() && !user.supabaseId) {
    throw new PilotAccountError(`${email} has not finished signing up. They confirm their email first, then link again.`);
  }

  const vendor = await prisma.vendor.findUnique({ where: { id: input.vendorId }, include: { user: { select: { address: true, email: true } } } });
  if (!vendor) throw new PilotAccountError("That store does not exist.", 404);
  if (vendor.userId === user.id) return { businessName: vendor.businessName, alreadyLinked: true };
  if (!PLACEHOLDER_OWNER.test(vendor.user.email) && !input.force) {
    throw new PilotAccountError(`${vendor.businessName} already belongs to ${maskedEmail(vendor.user.email)}. Linking it would take it from them.`);
  }
  const existing = await prisma.vendor.findUnique({ where: { userId: user.id } });
  if (existing && existing.id !== vendor.id) {
    throw new PilotAccountError(`${email} already owns ${existing.businessName}. Use the owner's own account for this store.`);
  }

  await prisma.$transaction(async (tx) => {
    // Conditional on the owner it was read with, so two operators linking at
    // once cannot both succeed.
    const moved = await tx.vendor.updateMany({ where: { id: vendor.id, userId: vendor.userId }, data: { userId: user.id, pickupVerified: false } });
    if (!moved.count) throw new PilotAccountError("Someone else has just changed this store's owner. Refresh and check.");
    // The pickup point lives on the owner's address, so it moves with the
    // account. Merged, never replacing: the record also holds their finished
    // profile, and replacing it sent the owner to the customer area.
    await tx.user.update({
      where: { id: user.id },
      data: { role: "VENDOR", address: { ...asObject(user.address), ...asObject(vendor.user.address) } as Prisma.InputJsonObject },
    });
  });
  return { businessName: vendor.businessName, alreadyLinked: false };
}

/**
 * Record that someone stood at the shop door and the pin is right. Generals
 * are sent to it. Cleared by itself when the store moves the pin.
 */
export async function confirmStorePickup(vendorId: string) {
  return prisma.$transaction(async tx => {
  await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Vendor" WHERE "id" = ${vendorId} FOR UPDATE`);
  const vendor = await tx.vendor.findUnique({ where: { id: vendorId } });
  if (!vendor) throw new PilotAccountError("That store does not exist.", 404);
  await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "User" WHERE "id" = ${vendor.userId} FOR SHARE`);
  const user = await tx.user.findUnique({ where: { id: vendor.userId }, select: { address: true } });
  const place = asObject(user?.address) as { address?: string; lat?: unknown; lng?: unknown };
  if (typeof place.address !== "string" || place.address.trim().length < 3 || place.address.length > 300 ||
    typeof place.lat !== "number" || !Number.isFinite(place.lat) || Math.abs(place.lat) > 90 ||
    typeof place.lng !== "number" || !Number.isFinite(place.lng) || Math.abs(place.lng) > 180) {
    throw new PilotAccountError(`${vendor.businessName} has no pickup point yet. The owner saves it on /merchant first.`);
  }
  await tx.vendor.update({ where: { id: vendor.id }, data: { pickupVerified: true } });
  return { businessName: vendor.businessName, address: place.address ?? "", lat: place.lat, lng: place.lng };
  });
}
