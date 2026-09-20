import { resolveIdentity } from "@/lib/auth/identity";
import { getErrorMessage, jsonCreated, jsonError } from "@/lib/api";
import { enforce } from "@/lib/rate-limit";
import { rewardsConfig } from "@/lib/rewards/config";
import { claimReferral } from "@/lib/rewards/referrals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Enter the code a friend gave you.
 *
 * This records an attribution and grants nothing: the credit comes after the first
 * order is completed and its refund window has passed. Rate limited because
 * guessing codes is otherwise free, and a wrong code is refused with the same
 * words as an unknown one so the endpoint cannot be used to enumerate them.
 */
export async function POST(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized", 401);

  let body: { code?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }

  const limited = enforce(req, "support", identity.userId, "Too many attempts. Check the code and try later.");
  if (limited) return limited;

  const config = rewardsConfig();
  if (!config.enabled) {
    return jsonError("Referrals are not running in this pilot.", 409);
  }

  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!code) return jsonError("Enter the code your friend gave you", 400);

  try {
    const outcome = await claimReferral({ refereeId: identity.userId, code });
    if (!outcome.ok) return jsonError(outcome.reason, outcome.status);

    return jsonCreated({
      referral: { id: outcome.referralId, status: outcome.status },
      notice: `Recorded. Credit arrives after your first completed order, plus ${config.referralHoldDays} days.`,
    });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Could not record that referral"), 500);
  }
}
