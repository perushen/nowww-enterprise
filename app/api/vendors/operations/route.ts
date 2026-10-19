import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { enforceShared } from "@/lib/rate-limit-store";
import { MerchantOperatingValidationError } from "@/lib/merchant-operating-policy";
import { MerchantOperatingError, readMerchantOperatingState, readMerchantOperatingMutationRequest, updateMerchantOperatingState } from "@/lib/merchant-operating-store";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
function failed(error: unknown) {
  return jsonError(error instanceof MerchantOperatingError || error instanceof MerchantOperatingValidationError ? error.message : "Store operating settings could not be confirmed. Refresh before retrying.", error instanceof MerchantOperatingError ? error.status : error instanceof MerchantOperatingValidationError ? 400 : 503);
}
export async function GET(req: Request) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Unauthorized", 401);
  if (!requireRole(actor, ["VENDOR"])) return jsonError("Merchants only", 403);
  try {
    const vendor = await prisma.vendor.findUnique({ where: { userId: actor.userId }, select: { id: true } });
    if (!vendor) return jsonError("Complete merchant onboarding first", 404);
    return jsonOk(await readMerchantOperatingState(vendor.id), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return failed(error); }
}
export async function PATCH(req: Request) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Unauthorized", 401);
  if (!requireRole(actor, ["VENDOR"])) return jsonError("Merchants only", 403);
  const limited = await enforceShared(req, "claim", actor.userId);
  if (limited) return limited;
  try {
    const mutation = await readMerchantOperatingMutationRequest(req, false);
    return jsonOk(await updateMerchantOperatingState({ actorId: actor.userId, actorRole: "MERCHANT", ownerUserId: actor.userId, mutation }), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return failed(error); }
}
