import { jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { enforceShared } from "@/lib/rate-limit-store";
import { only, ValidationError } from "@/lib/validate";
import { assertTransportRecoveryOrigin, readTransportRecovery, readTransportRecoveryBody, requestTransportRecovery, TransportRecoveryError } from "@/lib/transport-recovery";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
function noStore(response: Response) { response.headers.set("Cache-Control", "no-store"); return response; }
function failed(error: unknown) {
  return noStore(jsonError(error instanceof TransportRecoveryError || error instanceof ValidationError ? error.message : "The original request could not be checked. Keep its reference and try again.", error instanceof TransportRecoveryError ? error.status : error instanceof ValidationError ? 400 : 503));
}
export async function GET(req: Request) {
  try {
    const actor = await resolveIdentity(req); if (!actor) return noStore(jsonError("Sign in to check your original request.", 401));
    const limited = await enforceShared(req, "publicRead", `transport-recovery:${actor.userId}`); if (limited) return noStore(limited);
    const url = new URL(req.url); if ([...url.searchParams.keys()].some(key => key !== "quoteId") || url.searchParams.getAll("quoteId").length !== 1) throw new TransportRecoveryError("Choose one original reference to check.", 400);
    return noStore(jsonOk(await readTransportRecovery(actor.userId, url.searchParams.get("quoteId"))));
  } catch (error) { return failed(error); }
}
export async function POST(req: Request) {
  try {
    const actor = await resolveIdentity(req); if (!actor) return noStore(jsonError("Sign in to request an original-reference review.", 401));
    assertTransportRecoveryOrigin(req);
    const limited = await enforceShared(req, "support", `transport-recovery:${actor.userId}`); if (limited) return noStore(limited);
    const body = await readTransportRecoveryBody(req); only(body, ["quoteId"]);
    return noStore(jsonOk(await requestTransportRecovery(actor.userId, body.quoteId)));
  } catch (error) { return failed(error); }
}
