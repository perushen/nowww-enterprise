import {verifyRewardReservation} from "@/lib/rewards/lot-provenance";
import {knownTestPayment} from "@/lib/test-payment";
import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { enforce } from "@/lib/rate-limit";
import { rewardsConfig } from "@/lib/rewards/config";
import { rewardBalance } from "@/lib/rewards/ledger";
import { applyCreditToBooking, creditCeilingFor, removeCreditFromBooking } from "@/lib/rewards/redemption";
import { ValidationError, only, readJsonObject, requireCents, requireId } from "@/lib/validate";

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
  if (!identity) return jsonError("Unauthorized",401);
  const expectedOwner=req.headers.get("x-nowww-user-id");
  if(expectedOwner&&expectedOwner!==identity.userId)return jsonError("Account changed. Refresh your order.",409);

  const bookingId = new URL(req.url).searchParams.get("bookingId")?.trim();
  if (!bookingId) return jsonError("bookingId required", 400);

  try {
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true, userId: true, total: true, totalCents: true,
        creditAppliedCents: true, paymentStatus: true, stripeSessionId: true,
        paymentProvider:true,status:true,aiAgentLog:true, vendor: { select: { proposalOnly: true } },
      },
    });
    if (!booking || booking.id!==bookingId||booking.userId !== identity.userId) return jsonError("Order not found", 404);

    const config = rewardsConfig();
    const totalCents = booking.totalCents ?? Math.round(booking.total * 100);
    const balance = await rewardBalance(identity.userId);
    const ceiling = creditCeilingFor(totalCents, config);
    const checkoutStarted = Boolean(booking.stripeSessionId || booking.paymentProvider);

    const reservationReviewRequired=booking.creditAppliedCents>0&&!await verifyRewardReservation(prisma,booking);
    return jsonOk({
      scope:"self",ownerId:identity.userId,bookingId,
      enabled: config.enabled,
      totalCents,
      creditAppliedCents: booking.creditAppliedCents,
      amountDueCents: totalCents - booking.creditAppliedCents,
      availableCents:balance.availableCents,reviewCents:balance.reviewCents,reservationReviewRequired,
      canRemove:!checkoutStarted&&booking.creditAppliedCents>0&&["UNPAID","FAILED"].includes(booking.paymentStatus)&&!["CANCELLED","COMPLETED"].includes(booking.status),
      // The lower of what the policy allows, what the order can take and what
      // this person actually has.
      maxApplicableCents: Math.min(ceiling, balance.availableCents),
      maxRedeemPercent: config.maxRedeemPercent,
      canApply:
        config.enabled &&
        !checkoutStarted &&
        ["UNPAID","FAILED"].includes(booking.paymentStatus)&&!["CANCELLED","COMPLETED"].includes(booking.status)&&!knownTestPayment(booking)&&
        !booking.vendor?.proposalOnly &&
        booking.creditAppliedCents === 0 &&
        ceiling > 0 &&
        balance.availableCents > 0,
    },{headers:{"Cache-Control":"private, no-store"}});
  } catch (err) {
    const response=jsonError(getErrorMessage(err, "Could not load credit for this order"), 503);response.headers.set("Cache-Control","private, no-store");return response;
  }
}

export async function POST(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized",401);
  const expectedOwner=req.headers.get("x-nowww-user-id");
  if(expectedOwner&&expectedOwner!==identity.userId)return jsonError("Account changed. Refresh your order.",409);

  let bookingId: string;
  let creditCents: number;
  try {
    const body = await readJsonObject(req);
    only(body, ["bookingId", "creditCents"]);
    bookingId = requireId(body, "bookingId", "bookingId");
    // Was `Math.floor(Number(body.creditCents))`, which accepts "50", true and
    // null by coercion and turns a missing field into NaN. The domain layer
    // does refuse NaN with a 400, so this was not a live defect — but a money
    // field should be refused at the edge with a message that says why, rather
    // than coerced and then caught three layers down.
    creditCents = requireCents(body, "creditCents", { min: 1, label: "creditCents" });
  } catch (err) {
    if (err instanceof ValidationError) return jsonError(err.message, 400);
    throw err;
  }

  // Counted against the checkout policy: this is a step in the payment funnel.
  const limited = enforce(req, "checkout", identity.userId);
  if (limited) return limited;

  try {
    const outcome = await applyCreditToBooking({
      bookingId, userId: identity.userId, requestedCents: creditCents,
    });
    return outcome.ok
      ? jsonOk({
          scope:"self",ownerId:identity.userId,bookingId,creditAppliedCents: outcome.creditAppliedCents,
          amountDueCents: outcome.amountDueCents,
        },{headers:{"Cache-Control":"private, no-store"}})
      : jsonError(outcome.reason, outcome.status);
  } catch (err) {
    return jsonError(getErrorMessage(err, "Could not apply your credit"), 500);
  }
}

export async function DELETE(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized",401);
  const expectedOwner=req.headers.get("x-nowww-user-id");
  if(expectedOwner&&expectedOwner!==identity.userId)return jsonError("Account changed. Refresh your order.",409);

  const bookingId = new URL(req.url).searchParams.get("bookingId")?.trim();
  if (!bookingId) return jsonError("bookingId required", 400);

  try {
    const outcome = await removeCreditFromBooking({ bookingId, userId: identity.userId });
    return outcome.ok
      ? jsonOk({scope:"self",ownerId:identity.userId,bookingId,creditAppliedCents:0,amountDueCents:outcome.amountDueCents},{headers:{"Cache-Control":"private, no-store"}})
      : jsonError(outcome.reason, outcome.status);
  } catch (err) {
    return jsonError(getErrorMessage(err, "Could not remove your credit"), 500);
  }
}
