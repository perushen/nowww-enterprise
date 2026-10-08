import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { CommerceError, commerceType } from "@/lib/agent-commerce";
import { publicEvidence, productConstraintIssue } from "@/lib/product-evidence";
import type { NoahConstraints } from "@/lib/noah-constraints";

export const INVENTORY_HOLD_MS = 30 * 60_000;
type Item = { productId: string; quantity: number; unitCents: number; name?: string };
/** Reserve counted products only. Null stock stays explicitly untracked. No provider call occurs here. */
export async function reserveInventory(tx: Prisma.TransactionClient, bookingId: string, items: Item[], vendorId: string, constraints: NoahConstraints = {}, expectedType?: string) {
  // A single hold per order makes retries one business effect.
  if (await tx.inventoryHold.findUnique({ where: { bookingId } })) return;
  await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Vendor" WHERE "id" = ${vendorId} FOR SHARE`);
  const vendor = await tx.vendor.findUnique({ where: { id: vendorId } });
  if (!vendor || vendor.approvalStatus !== "APPROVED" || vendor.proposalOnly) throw new CommerceError("This merchant is no longer available to take orders. Review your basket.");
  const held: Array<{ productId: string; quantity: number }> = [];
  // The same product row lock is used by stock and evidence operators. Their updates
  // cannot race final authorisation, including products with untracked inventory.
  for (const item of [...items].sort((a, b) => a.productId.localeCompare(b.productId))) {
    await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Product" WHERE "id" = ${item.productId} FOR UPDATE`);
    const product = await tx.product.findUnique({ where: { id: item.productId } });
    if (!product || product.vendorId !== vendorId || !product.available || !product.priceConfirmed || Math.round(product.price * 100) !== item.unitCents) throw new CommerceError("The product or its price changed. Review your basket again.");
    const type = commerceType(product.category);
    if (!type || !vendor.services.includes(type) || expectedType && type !== expectedType || item.name && product.name !== item.name) throw new CommerceError("The product details changed. Review your basket again.");
    const issue = productConstraintIssue({ name: product.name, dietaryEvidence: publicEvidence(product.dietaryEvidence) }, constraints);
    if (issue) throw new CommerceError(issue);
    if (product.stockRemaining === null) continue;
    const result = await tx.product.updateMany({ where: {
      id: item.productId, vendorId, available: true, price: product.price,
      stockRemaining: { gte: item.quantity }, vendor: { approvalStatus: "APPROVED", proposalOnly: false },
    }, data: { stockRemaining: { decrement: item.quantity } } });
    if (!result.count) throw new CommerceError("There is not enough stock for this quantity. Review your basket again.");
    held.push({ productId: item.productId, quantity: item.quantity });
  }
  if (held.length) await tx.inventoryHold.create({ data: { bookingId, items: held, expiresAt: new Date(Date.now() + INVENTORY_HOLD_MS) } });
}
/** Called by recovery. Lock the booking before releasing: a late payment then sees CANCELLED and must be refunded. */
export async function expireInventoryHolds(now = new Date(), take = 50) {
  const holds = await prisma.inventoryHold.findMany({ where: { status: "ACTIVE", expiresAt: { lte: now } }, orderBy: { expiresAt: "asc" }, take });
  let released = 0;
  for (const candidate of holds) {
    released += await prisma.$transaction(async tx => {
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Booking" WHERE "id" = ${candidate.bookingId} FOR UPDATE`);
      const booking = await tx.booking.findUnique({ where: { id: candidate.bookingId } });
      const hold = await tx.inventoryHold.findUnique({ where: { bookingId: candidate.bookingId } });
      if (!hold || hold.status !== "ACTIVE" || hold.expiresAt > now) return 0;
      if (!booking) throw new Error("Inventory hold has no booking; operator review required");
      if (["PAID", "REFUNDED"].includes(booking.paymentStatus) || booking.status === "COMPLETED") {
        // Paid cancellations/returns need an operator's physical restock decision.
        await tx.inventoryHold.updateMany({ where: { bookingId: hold.bookingId, status: "ACTIVE" }, data: { status: "CONSUMED" } });
        return 0;
      }
      const claimed = await tx.inventoryHold.updateMany({ where: { bookingId: hold.bookingId, status: "ACTIVE" }, data: { status: "RELEASED" } });
      if (!claimed.count) return 0;
      await tx.booking.updateMany({ where: { id: hold.bookingId, paymentStatus: { in: ["UNPAID", "PENDING", "FAILED"] } }, data: { status: "CANCELLED", dispatchReady: false, lifecycleUpdatedAt: now } });
      const items = hold.items as Array<{ productId: string; quantity: number }>;
      for (const item of items) {
        const restored = await tx.product.updateMany({ where: { id: item.productId, stockRemaining: { not: null } }, data: { stockRemaining: { increment: item.quantity } } });
        if (!restored.count) throw new Error("Tracked product changed while reserved; operator review required");
      }
      await tx.bookingEvent.create({ data: { bookingId: hold.bookingId, event: "CANCELLED", actorType: "SYSTEM", previousState: booking.status, nextState: "CANCELLED", metadata: { reason: "inventory reservation expired before payment" } } });
      return 1;
    });
  }
  return released;
}
