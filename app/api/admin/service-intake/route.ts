import { getAdminSession, requireAdminApi } from "@/lib/auth/admin";
import { resolveIdentity } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { enforceShared } from "@/lib/rate-limit-store";
import { ServiceIntakeValidationError } from "@/lib/service-intake-policy";
import { ServiceIntakeError, readServiceIntakeMutation, readServiceIntakeSnapshot, updateServiceIntake } from "@/lib/service-intake-store";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
function noStore(response: Response) { response.headers.set("Cache-Control", "no-store"); return response; }
function failed(error: unknown) {
  return noStore(jsonError(error instanceof ServiceIntakeError || error instanceof ServiceIntakeValidationError ? error.message : "The intake decision could not be confirmed. Refresh settings before retrying.", error instanceof ServiceIntakeError ? error.status : error instanceof ServiceIntakeValidationError ? 400 : 503));
}
async function operatorId(req: Request) {
  const actor = await resolveIdentity(req);
  if (actor?.role === "ADMIN") return actor.userId;
  const session = await getAdminSession(req);
  return session.ok && session.email ? (await prisma.user.findUnique({ where: { email: session.email }, select: { id: true } }))?.id ?? null : null;
}
export async function GET(req: Request) {
  try {
    const denied = await requireAdminApi(req); if (denied) return noStore(denied);
    if (!await operatorId(req)) return noStore(jsonError("Sign in with an identifiable operator account to read service intake.", 403));
    return jsonOk(await readServiceIntakeSnapshot(), { headers: { "Cache-Control": "no-store" } });
  }
  catch (error) { return failed(error); }
}
export async function PATCH(req: Request) {
  try {
    const denied = await requireAdminApi(req); if (denied) return noStore(denied);
    const actorId = await operatorId(req);
    if (!actorId) return noStore(jsonError("Sign in with an identifiable operator account to change service intake.", 403));
    const limited = await enforceShared(req, "claim", actorId); if (limited) return noStore(limited);
    return jsonOk(await updateServiceIntake(actorId, await readServiceIntakeMutation(req)), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return failed(error); }
}
