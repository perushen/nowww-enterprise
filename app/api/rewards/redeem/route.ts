import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { enforce } from "@/lib/rate-limit";
import { rewardsConfig } from "@/lib/rewards/config";
import { rewardBalance } from "@/lib/rewards/ledger";
import { applyCreditToBooking, creditCeilingFor, removeCreditFromBooking } from "@/lib/rewards/redemption";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Applying reward credit to an order, and taking it back off.
 *
 * Only before checkout starts. Changing what is owed after a provider session
 * exists is how someone ends up paying an amount nobody can reconcile, so the
 * helper refuses it rather than trying to be clever.
 */

/** How much credit this order could take, and how much is available. */
export async function GET(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized", 401);

  const bookingId = new URL(req.url).searchParams.get("bookingId")?.trim();
  if (!bookingId) return jsonError("bookingId required", 400);

  try {
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true, userId: true, total: true, totalCents: true,
        creditAppliedCents: true, paymentStatus: true, stripeSessionId: true,
        paymentProvider: true, vendor: { select: { proposalOnly: true } },
      },
    });
    if (!booking || booking.userId !== identity.userId) return jsonError("Order not found", 404);

    const config = rewardsConfig();
    const totalCents = booking.totalCents ?? Math.round(booking.total * 100);
    const balance = await rewardBalance(identity.userId);
    const ceiling = creditCeilingFor(totalCents, config);
    const checkoutStarted = Boolean(booking.stripeSessionId || booking.paymentProvider);

    return jsonOk({
      enabled: config.enabled,
      totalCents,
      creditAppliedCents: booking.creditAppliedCents,
      amountDueCents: totalCents - booking.creditAppliedCents,
      availableCents: balance.availableCents,
      // The lower of what the policy allows, what the order can take and what
      // this person actually has.
      maxApplicableCents: Math.min(ceiling, balance.availableCents),
      maxRedeemPercent: config.maxRedeemPercent,
      canApply:
        config.enabled &&
        !checkoutStarted &&
        booking.paymentStatus !== "PAID" &&
        !booking.vendor?.proposalOnly &&
        booking.creditAppliedCents === 0 &&
        ceiling > 0 &&
        balance.availableCents > 0,
    });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Could not load credit for this order"), 500);
  }
}

export async function POST(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized", 401);

  let body: { bookingId?: unknown; creditCents?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }

  // Counted against the checkout policy: this is a step in the payment funnel.
  const limited = enforce(req, "checkout", identity.userId);
  if (limited) return limited;

  const bookingId = typeof body.bookingId === "string" ? body.bookingId.trim() : "";
  const creditCents = Math.floor(Number(body.creditCents));
  if (!bookingId) return jsonError("bookingId required", 400);

  try {
    const outcome = await applyCreditToBooking({
      bookingId, userId: identity.userId, requestedCents: creditCents,
    });
    return outcome.ok
      ? jsonOk({
          creditAppliedCents: outcome.creditAppliedCents,
          amountDueCents: outcome.amountDueCents,
        })
      : jsonError(outcome.reason, outcome.status);
  } catch (err) {
    return jsonError(getErrorMessage(err, "Could not apply your credit"), 500);
  }
}

export async function DELETE(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized", 401);

  const bookingId = new URL(req.url).searchParams.get("bookingId")?.trim();
  if (!bookingId) return jsonError("bookingId required", 400);

  try {
    const outcome = await removeCreditFromBooking({ bookingId, userId: identity.userId });
    return outcome.ok
      ? jsonOk({ creditAppliedCents: 0, amountDueCents: outcome.amountDueCents })
      : jsonError(outcome.reason, outcome.status);
  } catch (err) {
    return jsonError(getErrorMessage(err, "Could not remove your credit"), 500);
  }
}
