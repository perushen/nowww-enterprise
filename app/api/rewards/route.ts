import { resolveIdentity } from "@/lib/auth/identity";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { rewardsConfig, publishedTerms, TIER_WINDOW_DAYS } from "@/lib/rewards/config";
import { rewardBalance, rewardHistory } from "@/lib/rewards/ledger";
import { badgesFor, missionSnapshot, tierSnapshot } from "@/lib/rewards/earn";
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
  if (!identity) return jsonError("Unauthorized", 401);

  const config = rewardsConfig();

  try {
    const [balance, history, tier, missions, badges, code] = await Promise.all([
      rewardBalance(identity.userId),
      rewardHistory(identity.userId),
      tierSnapshot(identity.userId),
      missionSnapshot(identity.userId),
      badgesFor(identity.userId),
      // Allocated on first look rather than at registration, so accounts that
      // never open this screen never consume a code.
      referralCodeFor(identity.userId),
    ]);

    return jsonOk({
      enabled: config.enabled,
      balance,
      history,
      // Stated with its window, because a tier with no window is a number nobody
      // can check.
      tier: { ...tier, windowDays: TIER_WINDOW_DAYS },
      missions,
      badges,
      referral: {
        code,
        // Said plainly, so nobody shares a code expecting an instant payout.
        // Gated on `enabled` as well as the amount: with rewards switched off,
        // configured amounts are a plan, and promising credit that will not be
        // granted is the one thing this copy must never do.
        note:
          config.enabled && config.referrerCents > 0
            ? `Your friend gets credit after their first completed order, and so do you — ${config.referralHoldDays} days later, once the order can no longer be refunded.`
            : "Referral credit is not running in this pilot.",
      },
      terms: publishedTerms(config),
      redeemMaxPercent: config.maxRedeemPercent,
    });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Could not load your rewards"), 500);
  }
}
