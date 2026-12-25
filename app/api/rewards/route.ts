import { resolveIdentity } from "@/lib/auth/identity";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { rewardsConfig, publishedTerms, TIER_WINDOW_DAYS } from "@/lib/rewards/config";
import { rewardBalance, rewardHistory } from "@/lib/rewards/ledger";
import { rewardProgress } from "@/lib/rewards/earn";
import { QualificationHistoryUnavailable } from "@/lib/rewards/qualifying-history";
import { referralCodeFor } from "@/lib/rewards/referrals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Everything this person has earned, and the terms it was earned under.
 *
 * Read-only. Nothing about rewards can be changed by asking, which is why there is
 * no write verb here at all.
 *
 * With rewards switched off this still answers, saying so — an empty balance with
 * no explanation looks like a fault, and a customer deserves to be told the
 * difference between "you have nothing" and "this is not running".
 */
export async function GET(req: Request) {
  const identity = await resolveIdentity(req);
  if(!identity){const response=jsonError("Unauthorized",401);response.headers.set("Cache-Control","private, no-store");return response;}

  const expectedOwner=req.headers.get("x-nowww-user-id");
  if(expectedOwner&&expectedOwner!==identity.userId){const response=jsonError("Account changed. Refresh rewards.",409);response.headers.set("Cache-Control","private, no-store");return response;}
  const config = rewardsConfig();

  try {
    const [balance, history, progress, code] = await Promise.all([
      rewardBalance(identity.userId),
      rewardHistory(identity.userId),
      rewardProgress(identity.userId),
      // Allocated on first look rather than at registration, so accounts that
      // never open this screen never consume a code.
      referralCodeFor(identity.userId),
    ]);

    return jsonOk({
      scope:"self",ownerId:identity.userId,authSubject:identity.supabaseId,
      enabled: config.enabled,
      balance,
      history,
      // Stated with its window, because a tier with no window is a number nobody
      // can check.
      tier: { ...progress.tier, windowDays: TIER_WINDOW_DAYS },
      missions:progress.missions,
      badges:progress.badges,
      historyReviewRequired:progress.historyReviewRequired,
      referral: {
        code,
        // Said plainly, so nobody shares a code expecting an instant payout.
        // Gated on `enabled` as well as the amount: with rewards switched off,
        // configured amounts are a plan, and promising credit that will not be
        // granted is the one thing this copy must never do.
        note:
          config.enabled && config.referrerCents > 0
            ? `Your friend gets credit after their first completed order, and so do you — ${config.referralHoldDays} days later, subject to verified completion, payment and refund status.`
            : "Referral credit is not running in this pilot.",
      },
      terms: publishedTerms(config),
      redeemMaxPercent: config.maxRedeemPercent,
    },{headers:{"Cache-Control":"private, no-store"}});
  } catch (err) {
    const response=jsonError(getErrorMessage(err, "Could not load your rewards"), err instanceof QualificationHistoryUnavailable?503:500);
    response.headers.set("Cache-Control","private, no-store");
    return response;
  }
}
