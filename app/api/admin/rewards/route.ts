import { prisma } from "@/lib/prisma";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { requireAdminApi, getAdminSession } from "@/lib/auth/admin";
import { publishedTerms, rewardsConfig } from "@/lib/rewards/config";
import { grantReward } from "@/lib/rewards/ledger";
import { rewardPaymentSelect } from "@/lib/rewards/payment-qualification";
import { decideHeldReferral, referralApprovalState,referralSelect } from "@/lib/rewards/referrals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The operator's view of what the platform is giving away, and the referrals
 * waiting on a person.
 *
 * Every number here states the window it covers. A reward system nobody can see
 * the cost of is a reward system that eventually surprises somebody.
 */
export async function GET(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;

  const config = rewardsConfig();
  const since = new Date(Date.now() - 30 * 86_400_000);

  try {
    const [granted, redeemed, clawedBack, held, pending, outstanding] = await Promise.all([
      prisma.rewardEntry.aggregate({
        _sum: { amountCents: true }, _count: true,
        where: { amountCents: { gt: 0 }, status: { in: ["POSTED", "PENDING"] }, createdAt: { gte: since } },
      }),
      prisma.rewardEntry.aggregate({
        _sum: { amountCents: true }, _count: true,
        where: { kind: "REDEMPTION", status: "POSTED", createdAt: { gte: since } },
      }),
      prisma.rewardEntry.aggregate({
        _sum: { amountCents: true }, _count: true,
        where: { kind: "CLAWBACK", createdAt: { gte: since } },
      }),
      prisma.referral.findMany({
        where: {status:{in:["PENDING","QUALIFIED"]},OR:[{heldForReview:true},{status:"QUALIFIED"}]},
        orderBy: { createdAt: "asc" },
        take: 100,
        select: {
          ...referralSelect,code:true,createdAt:true,
          referrer: { select: { id: true, name: true, email: true } },
          referee: { select: { id: true, name: true, email: true } },
        },
      }),
      prisma.rewardEntry.aggregate({
        _sum: { amountCents: true }, _count: true,
        where: { status: "PENDING", amountCents: { gt: 0 } },
      }),
      // What the platform still owes: live credit nobody has spent yet.
      prisma.rewardEntry.aggregate({
        _sum: { amountCents: true },
        where: { status: { in: ["POSTED", "RESERVED"] } },
      }),
    ]);

    const qualifyingIds=[...new Set(held.flatMap(row=>row.qualifiedBookingId?[row.qualifiedBookingId]:[]))];
    const qualifying=qualifyingIds.length?await prisma.booking.findMany({where:{id:{in:qualifyingIds}},select:{...rewardPaymentSelect,userId:true}}):[];
    const byId=new Map(qualifying.map(row=>[row.id,row]));
    return jsonOk({
      config: {
        enabled: config.enabled,
        cashbackRate: config.cashbackRate,
        cashbackMaxCents: config.cashbackMaxCents,
        welcomeCents: config.welcomeCents,
        missionCents: config.missionCents,
        referrerCents: config.referrerCents,
        refereeCents: config.refereeCents,
        referralHoldDays: config.referralHoldDays,
        referralsPerWindow: config.referralsPerWindow,
        expiryDays: config.expiryDays,
        maxRedeemPercent: config.maxRedeemPercent,
        // None of these are approved commercial policy, and the screen says so.
        approved: false,
      },
      terms: publishedTerms(config),
      window: { days: 30, since },
      granted: { cents: granted._sum.amountCents ?? 0, entries: granted._count },
      redeemed: { cents: Math.abs(redeemed._sum.amountCents ?? 0), entries: redeemed._count },
      clawedBack: { cents: Math.abs(clawedBack._sum.amountCents ?? 0), entries: clawedBack._count },
      onHold: { cents: pending._sum.amountCents ?? 0, entries: pending._count },
      /**
       * The real number: credit granted and not yet spent is a liability, not a
       * marketing cost that has already been paid.
       */
      outstandingLiabilityCents: outstanding._sum.amountCents ?? 0,
      heldReferrals: await Promise.all(held.map(async row=>({...row,approvalState:await referralApprovalState(row,byId.get(row.qualifiedBookingId??"")??null)}))),
    },{headers:{"Cache-Control":"private, no-store"}});
  } catch (err) {
    return jsonError(getErrorMessage(err, "Could not load rewards"), 500);
  }
}

/**
 * Decide a held referral, or grant credit by hand.
 *
 * Both always carry a reason, and the reason is what the customer is shown. An
 * operator granting credit without saying why is a reward nobody can explain later.
 */
export async function POST(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;

  let body: { action?: unknown; referralId?: unknown; approve?: unknown; reason?: unknown; userId?: unknown; amountCents?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }
  // null and [] are valid JSON: req.json() returns them and the catch
  // above never runs, so a property access on one is an uncaught TypeError.
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonError("Send a JSON object.", 400);
  }

  const action = String(body.action || "").toLowerCase();
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  if (reason.length < 5) return jsonError("Give a reason the customer can be shown", 400);

  const session = await getAdminSession(req);

  try {
    if (action === "referral") {
      const referralId = typeof body.referralId === "string" ? body.referralId.trim() : "";
      if (!referralId) return jsonError("referralId required", 400);
      if(typeof body.approve!=="boolean")return jsonError("An explicit approve or refuse decision is required",400);
      const outcome = await decideHeldReferral({ referralId, approve: body.approve === true, reason });
      if (!outcome) return jsonError("No held referral with that id", 404);
      if("blocked" in outcome&&typeof outcome.blocked==="string")return jsonError(outcome.blocked,409);
      return jsonOk({ ok: true, approved: outcome.approved });
    }

    if (action === "grant") {
      const userId = typeof body.userId === "string" ? body.userId.trim() : "";
      const amountCents = typeof body.amountCents==="number"?body.amountCents:NaN;
      if (!userId) return jsonError("userId required", 400);
      if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > 500_000) {
        return jsonError("Amount must be between 1 cent and R5000", 400);
      }
      if (!rewardsConfig().enabled) return jsonError("Rewards are not running in this pilot.", 409);

      if(!session.email)return jsonError("A verified operator identity is required.",409);
      const granted = await grantReward({
        userId,
        amountCents,
        kind: "OPERATOR_GRANT",
        reason,
        // The operator's identity is in the reference, so two operators granting
        // the same apology do not silently collapse into one.
        reference: `operator:${session.email ?? "unknown"}:${Date.now()}:${userId}`,
        detail: { grantedBy: session.email },
        authorization:{source:"OPERATOR_AUTHORIZED",actor:session.email},
      });
      return granted
        ? jsonOk({ ok: true, entryId: granted.id })
        : jsonError("Nothing was granted", 409);
    }

    return jsonError("action must be referral or grant", 400);
  } catch (err) {
    return jsonError(getErrorMessage(err, "Could not apply that decision"), 500);
  }
}
