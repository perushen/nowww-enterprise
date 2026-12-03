import { jsonError, jsonOk } from "@/lib/api";
import { enforceShared } from "@/lib/rate-limit-store";
import { only, ValidationError } from "@/lib/validate";
import { assertTransportRecoveryOrigin, readTransportRecoveryBody, readTransportRecoveryQueue, requireTransportRecoveryOperator, resolveTransportRecovery, TransportRecoveryError } from "@/lib/transport-recovery";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
function noStore(response: Response) { response.headers.set("Cache-Control", "no-store"); return response; }
function failed(error: unknown) {
  return noStore(jsonError(error instanceof TransportRecoveryError || error instanceof ValidationError ? error.message : "The resolution could not be confirmed. Read the original status before taking another action.", error instanceof TransportRecoveryError ? error.status : error instanceof ValidationError ? 400 : 503));
}
export async function GET(req: Request) {
  try {
    const actor = await requireTransportRecoveryOperator(req);
    const limited = await enforceShared(req, "publicRead", `admin-transport-recovery:${actor.actorId}`); if (limited) return noStore(limited);
    const url = new URL(req.url);
    if ([...url.searchParams.keys()].some(key => !["cursor", "requestId"].includes(key)) || url.searchParams.getAll("cursor").length > 1 || url.searchParams.getAll("requestId").length > 1 || url.searchParams.has("cursor") && url.searchParams.has("requestId")) throw new TransportRecoveryError("Choose a queue page or one original request.", 400);
    return noStore(jsonOk(await readTransportRecoveryQueue(actor, url.searchParams.get("cursor") ?? undefined, url.searchParams.get("requestId") ?? undefined)));
  } catch (error) { return failed(error); }
}
export async function POST(req: Request) {
  try {
    const actor = await requireTransportRecoveryOperator(req);
    assertTransportRecoveryOrigin(req);
    const limited = await enforceShared(req, "claim", `admin-transport-recovery:${actor.actorId}`); if (limited) return noStore(limited);
    const body = await readTransportRecoveryBody(req); only(body, ["requestId", "reason", "confirmed"]);
    if (body.confirmed !== true) throw new TransportRecoveryError("Review and explicitly confirm this original-reference decision.", 400);
    return noStore(jsonOk(await resolveTransportRecovery(actor, body.requestId, body.reason)));
  } catch (error) { return failed(error); }
}
