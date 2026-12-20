import { isDeepStrictEqual } from "node:util";
import { Prisma } from "@prisma/client";
import { jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { localFreshStop, fixturePackId as productId } from "@/lib/freshstop-pilot";
import { generateOtp } from "@/lib/otp";
import { only, readJsonObject, ValidationError } from "@/lib/validate";
import { prisma } from "@/lib/prisma";

const vendorId = "vendor_freshstop_umkomaas";
const dropoff = { address: "Test address, Umkomaas", lat: -30.2131, lng: 30.8042 };
const pickup = { address: "Fixture shop", lat: -30.2061, lng: 30.7951 };

// Lock all three inputs until the booking and debit commit. PostgreSQL row
// versions also invalidate reviews if stock or price changes and changes back.
async function shelf(tx: Prisma.TransactionClient, lock = true) {
  const [row] = await tx.$queryRaw<{
    name: string; price: number; units: number; revision: string;
  }[]>`
    SELECT p.name, p.price, s.units,
           concat_ws('/', p.xmin::text, s.xmin::text, v.xmin::text) AS revision
    FROM "PilotStock" s JOIN "Product" p ON s."productId" = p.id
    JOIN "Vendor" v ON p."vendorId" = v.id
    WHERE p.id = ${productId} AND v.id = ${vendorId}
      AND NOT s.paused AND s.units > 0 AND p.available AND p."priceConfirmed"
      AND p.category = 'GROCERY' AND 'GROCERY' = ANY(v.services)
      AND NOT v."proposalOnly" AND v."pickupVerified" AND v."approvalStatus" = 'APPROVED'
    ${lock ? Prisma.sql`FOR UPDATE OF s, p, v` : Prisma.empty}`;
  if (!row) return null;
  const unitCents = Math.round(row.price * 100);
  if (!Number.isSafeInteger(unitCents) || unitCents < 50 || unitCents > 10000000 ||
      unitCents / 100 !== row.price) return null;
  const deliveryCents = 1500;
  return { vendorId, productId, name: row.name, units: row.units, revision: row.revision,
    pickup, dropoff, unitCents, deliveryCents, totalCents: unitCents + deliveryCents };
}

async function buyer(req: Request) {
  if (!localFreshStop()) return jsonError("Unavailable", 404);
  const actor = await resolveIdentity(req);
  if (actor?.mode !== "demo" || actor.role !== "USER" || actor.userId !== "fixture-buyer")
    return jsonError("Fixture customer required", 403);
  return actor.userId;
}

function summary({ name, unitCents, deliveryCents, totalCents }: NonNullable<Awaited<ReturnType<typeof shelf>>>) {
  return { name, unitCents, deliveryCents, totalCents, dropoff: { address: dropoff.address } };
}

// Recover by authenticated ownership even when a tab lost the confirmation
// response, the shelf has changed or intake is paused. No browser storage.
function activeOrder(tx: Prisma.TransactionClient, userId: string) {
  return tx.booking.findFirst({
    where: { userId, vendorId, orderLines: { some: { productId } },
      status: { notIn: ["CANCELLED", "COMPLETED"] } },
    orderBy: { createdAt: "desc" },
    select: { id: true, totalCents: true, type: true, status: true,
      paymentStatus: true, merchantStatus: true, fulfillment: true },
  });
}

export async function GET(req: Request) {
  const userId = await buyer(req);
  if (typeof userId !== "string") return userId;
  const order = await activeOrder(prisma, userId);
  const pack = order ? null : await shelf(prisma, false);
  return jsonOk({ order, pack: pack && summary(pack) }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: Request) {
  const userId = await buyer(req);
  if (typeof userId !== "string") return userId;
  let reviewId: string | null = null;
  try {
    const body = await readJsonObject(req);
    if (body.action === "review") {
      only(body, ["action"]);
    } else {
      only(body, ["confirmed", "reviewId"]);
      if (body.confirmed !== true || typeof body.reviewId !== "string" || body.reviewId.length !== 36)
        return jsonError("Review and explicitly confirm one pack.", 400);
      reviewId = body.reviewId;
    }
  } catch (error) {
    if (error instanceof ValidationError) return jsonError(error.message, 400);
    throw error;
  }

  const stale = () => jsonError("Unavailable or changed. Review the pack again.", 409);
  return prisma.$transaction(async tx => {
    if (reviewId === null) {
      const snapshot = await shelf(tx);
      if (!snapshot) return stale();
      const expiresAt = new Date(Date.now() + 300000);
      const { id } = await tx.pilotReview.create({ data: { userId, snapshot, expiresAt } });
      // Keep internal row versions, stock counts and pickup coordinates server-side.
      return jsonOk({ reviewId: id, expiresAt, ...summary(snapshot) });
    }
    // Serialize duplicate confirmations before checking expiry or intake.
    await tx.$queryRaw`SELECT id FROM "PilotReview" WHERE id = ${reviewId} AND "userId" = ${userId} FOR UPDATE`;
    const prior = await tx.pilotReview.findUnique({ where: { id: reviewId, userId } });
    if (!prior) return stale();
    if (prior.bookingId) return jsonOk({ bookingId: prior.bookingId });
    const pack = await shelf(tx);
    if (!pack || prior.expiresAt.getTime() <= Date.now() || !isDeepStrictEqual(pack, prior.snapshot))
      return stale();

    // Serialize against the stock debit before checking for a second active
    // delivery from another tab. Never silently substitute a different order.
    if (await activeOrder(tx, userId))
      return jsonError("You already have a delivery in progress. Check your orders.", 409);
    await tx.pilotStock.update({ where: { productId }, data: { units: { decrement: 1 } } });
    const { name, unitCents, totalCents, deliveryCents } = pack;
    const items = [{ name, productId, quantity: 1, unitCents }];
    const booking = await tx.booking.create({ data: {
      userId, vendorId, pickup, dropoff, type: "GROCERY", fulfillment: "delivery",
      merchantStatus: "AWAITING_PAYMENT", totalCents, total: totalCents / 100,
      pickupCode: generateOtp(6), otpCode: generateOtp(6),
      aiAgentLog: { source: "freshstop-fixture", testMode: true, items, transportCents: deliveryCents, totalCents },
      orderLines: { create: { productId, vendorId, nameSnapshot: name, categorySnapshot: "GROCERY",
        unitCents, quantity: 1, lineTotalCents: unitCents } },
    } });
    await tx.pilotReview.update({ where: { id: prior.id }, data: { bookingId: booking.id } });
    return jsonOk({ bookingId: booking.id });
  });
}
