import { resolveIdentity } from "@/lib/auth/identity";
import { getErrorMessage, jsonCreated, jsonError } from "@/lib/api";
import { enforce } from "@/lib/rate-limit";
import { rewardsConfig } from "@/lib/rewards/config";
import { claimReferral } from "@/lib/rewards/referrals";
import { ValidationError, only, readJsonObject, requireString } from "@/lib/validate";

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
  const expectedOwner=req.headers.get("x-nowww-user-id");
  if(expectedOwner&&expectedOwner!==identity.userId)return jsonError("Account changed. Refresh rewards.",409);

  // A null body used to reach `body.code` outside the try below and become a
  // 500. `readJsonObject` refuses it as a 400, and `only` refuses a field this
  // route does not read rather than ignoring it.
  let code: string;
  try {
    const body = await readJsonObject(req);
    only(body, ["code"]);
    code = requireString(body, "code", { label: "Referral code", max: 64 });
  } catch (err) {
    if (err instanceof ValidationError) return jsonError(err.message, 400);
    return jsonError("Enter the code your friend gave you", 400);
  }

  const limited = enforce(req, "support", identity.userId, "Too many attempts. Check the code and try later.");
  if (limited) return limited;

  const config = rewardsConfig();
  if (!config.enabled) {
    return jsonError("Referrals are not running in this pilot.", 409);
  }

  try {
    const outcome = await claimReferral({ refereeId: identity.userId, code });
    if (!outcome.ok) return jsonError(outcome.reason, outcome.status);

    const response=jsonCreated({
      scope:"self",ownerId:identity.userId,authSubject:identity.supabaseId,
      referral: { id: outcome.referralId, status: outcome.status },
      notice: `Recorded. Referral credit requires a verified first completed order and at least ${config.referralHoldDays} days of review.`,
    });
    response.headers.set("Cache-Control","private, no-store");return response;
  } catch (err) {
    return jsonError(getErrorMessage(err, "Could not record that referral"), 500);
  }
}
