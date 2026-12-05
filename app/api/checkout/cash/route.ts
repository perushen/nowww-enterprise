import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireCashAccess } from "@/lib/auth/cash-session";
import { CASH_CAP_CENTS, CASH_FRESHSTOP_VENDOR, CASH_REHEARSAL_PROVIDER } from "@/lib/cash-rehearsal";
import { prisma } from "@/lib/prisma";
import { enforceShared } from "@/lib/rate-limit-store";
import { only, readJsonObject, requireId, ValidationError } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const candidate = {
  type: "GROCERY", fulfillment: "delivery", status: "PENDING", paymentStatus: "UNPAID",
  merchantStatus: "AWAITING_PAYMENT", dispatchReady: false, driverId: null, creditAppliedCents: 0,
  vendorId: CASH_FRESHSTOP_VENDOR, currency: "zar", stripeSessionId: null, stripePaymentIntentId: null,
  paidAt: null, totalCents: { gt: 0, lte: CASH_CAP_CENTS },
  AND: [
    { aiAgentLog: { path: ["source"], equals: "noah-commerce" } },
    { aiAgentLog: { path: ["testMode"], equals: true } },
  ],
  vendor: { is: { approvalStatus: "APPROVED", proposalOnly: false, pickupVerified: true } },
  paystackAttempt: { is: null },
  orderLines: { some: {} },
} satisfies Prisma.BookingWhereInput;

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { "cache-control": "private, no-store" } });
}

/** A scoped synthetic choice, never a payment or dispatch. */
export async function GET(req: Request) {
  const session = await requireCashAccess(req);
  if (session.status !== 200) return json({error:session.status===404?"Not found":"Sign in to the approved rehearsal account."},session.status);
  const {actor,scope} = session.access;
  if (actor.role !== "USER") return json({ error: "Sign in to the rehearsal as a customer." }, 403);
  const bookingId = new URL(req.url).searchParams.get("bookingId");
  if (!bookingId || bookingId.length > 128) return json({ error: "Choose an order." }, 400);
  const booking = await prisma.booking.findFirst({
    where: { ...candidate, AND: [scope, ...candidate.AND], id: bookingId, userId: actor.userId, OR: [{ paymentProvider: null }, { paymentProvider: CASH_REHEARSAL_PROVIDER }] },
    select: { paymentProvider: true, totalCents: true },
  });
  if (!booking || booking.totalCents == null) return json({ available: false });
  return json({ available: true, selected: booking.paymentProvider === CASH_REHEARSAL_PROVIDER, amountCents: booking.totalCents, testOnly: true });
}

export async function POST(req: Request) {
  const session = await requireCashAccess(req);
  if (session.status !== 200) return json({error:session.status===404?"Not found":"Sign in to the approved rehearsal account."},session.status);
  const {actor,scope} = session.access;
  if (actor.role !== "USER") return json({ error: "Sign in to the rehearsal as a customer." }, 403);
  try {
    const body = await readJsonObject(req);
    only(body, ["bookingId", "reviewedCents", "confirmed"]);
    const bookingId = requireId(body, "bookingId", "Order");
    const reviewedCents = body.reviewedCents;
    if (body.confirmed !== true || typeof reviewedCents !== "number" || !Number.isSafeInteger(reviewedCents) || reviewedCents <= 0 || reviewedCents > CASH_CAP_CENTS) {
      return json({ error: "Review and confirm the exact cash amount first." }, 400);
    }
    const limited = await enforceShared(req, "checkout", actor.userId, "Too many payment attempts. Wait a moment and try again.");
    if (limited) return limited;
    const result = await prisma.$transaction(async (tx) => {
      const scoped = { ...candidate, AND: [scope, ...candidate.AND], id: bookingId, userId: actor.userId, totalCents: reviewedCents };
      // This CAS competes on the same booking row as hosted checkout. Cash
      // changes only the route selection; no cash receipt or payment exists yet.
      const claimed = await tx.booking.updateMany({
        where: { ...scoped, paymentProvider: null },
        data: { paymentProvider: CASH_REHEARSAL_PROVIDER },
      });
      if (claimed.count === 1) {
        // History and choice have one transaction, so a retry never writes twice.
        await tx.bookingEvent.create({ data: {
          bookingId, event: "CASH_REHEARSAL_SELECTED", actorType: "CUSTOMER", actorId: actor.userId,
          previousState: "UNPAID", nextState: "UNPAID", metadata: { amountCents: reviewedCents, currency: "ZAR", testOnly: true },
        } });
        return { selected: true, reused: false };
      }
      const prior = await tx.booking.findFirst({ where: { ...scoped, paymentProvider: CASH_REHEARSAL_PROVIDER }, select: { id: true } });
      return { selected: Boolean(prior), reused: Boolean(prior) };
    });
    if (!result.selected) return json({ error: "Cash is not available for this order or the total changed. Review the order again." }, 409);
    return json({ ...result, amountCents: reviewedCents, paymentStatus: "UNPAID", dispatched: false, testOnly: true });
  } catch (e) {
    if (e instanceof ValidationError) return json({ error: e.message }, 400);
    return json({ error: "We couldn't confirm the rehearsal choice. Refresh the order before trying again." }, 500);
  }
}
