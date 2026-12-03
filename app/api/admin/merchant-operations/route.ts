import { getAdminSession, requireAdminApi } from "@/lib/auth/admin";
import { resolveIdentity } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { enforceShared } from "@/lib/rate-limit-store";
import { MerchantOperatingValidationError } from "@/lib/merchant-operating-policy";
import { MerchantOperatingError, readMerchantOperatingState, readMerchantOperatingMutationRequest, updateMerchantOperatingState } from "@/lib/merchant-operating-store";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
function failed(error: unknown) {
  return jsonError(error instanceof MerchantOperatingError || error instanceof MerchantOperatingValidationError ? error.message : "Merchant operating review could not be confirmed. Refresh before retrying.", error instanceof MerchantOperatingError ? error.status : error instanceof MerchantOperatingValidationError ? 400 : 503);
}
export async function GET(req: Request) {
  const denied = await requireAdminApi(req); if (denied) return denied;
  const vendorId = new URL(req.url).searchParams.get("vendorId");
  if (vendorId !== null && !/^[a-zA-Z0-9_-]{1,200}$/.test(vendorId)) return jsonError("Choose a valid merchant", 400);
  try {
    const vendors = await prisma.vendor.findMany({ where: vendorId ? { id: vendorId } : {}, select: { id: true }, orderBy: { id: "asc" }, take: vendorId ? 1 : 51 });
    const merchants = await Promise.all(vendors.slice(0, 50).map(async vendor => {
      const state = await readMerchantOperatingState(vendor.id);
      if (!vendorId) return state;
      const decisions = await prisma.merchantOperatingAudit.findMany({ where: { vendorId: vendor.id }, select: { id: true, actorId: true, actorRole: true, reason: true, revision: true, at: true, previous: true, next: true }, orderBy: { revision: "desc" }, take: 10 });
      return { ...state, recentDecisions: decisions.map(({ previous, next, ...decision }) => {
        const before = previous && typeof previous === "object" && !Array.isArray(previous) ? previous : {};
        const after = next && typeof next === "object" && !Array.isArray(next) ? next : {};
        return { ...decision, at: decision.at.toISOString(), changes: {
          policyChanged: JSON.stringify(before.operatingPolicy) !== JSON.stringify(after.operatingPolicy),
          ...(typeof before.acceptingOrders === "boolean" && typeof after.acceptingOrders === "boolean" && before.acceptingOrders !== after.acceptingOrders ? { acceptingOrders: { from: before.acceptingOrders, to: after.acceptingOrders } } : {}),
        } };
      }) };
    }));
    return jsonOk({ merchants, targetedVendorId: vendorId, truncated: vendors.length > 50 }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return failed(error); }
}
export async function PATCH(req: Request) {
  const denied = await requireAdminApi(req); if (denied) return denied;
  const actor = await resolveIdentity(req), session = await getAdminSession(req);
  const actorId = actor?.role === "ADMIN" ? actor.userId : session.email ? (await prisma.user.findUnique({ where: { email: session.email }, select: { id: true } }))?.id : null;
  if (!actorId) return jsonError("Sign in with an identifiable operator account to review operating settings.", 403);
  const limited = await enforceShared(req, "claim", actorId); if (limited) return limited;
  try {
    const mutation = await readMerchantOperatingMutationRequest(req, true);
    return jsonOk(await updateMerchantOperatingState({ actorId, actorRole: "ADMIN", mutation }), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return failed(error); }
}
