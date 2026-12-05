import { jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { quoteFor } from "@/lib/control-room-cases";
import { controlRoomFailure } from "@/lib/control-room-http";
import { observed } from "@/lib/observed-route";
import { readJsonObject } from "@/lib/validate";
import { enforceShared } from "@/lib/rate-limit-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE = "/api/control-room/quote";

/** What asking for this kind of help, here, would cost. Creates nothing. */
const _post = async (req: Request, _ctx: unknown, requestId: string) => {
  const identity = await resolveIdentity(req);
  const limited = await enforceShared(req, "publicRead", identity?.userId);
  if (limited) return limited;
  let body: Record<string, unknown>;
  try { body = await readJsonObject(req); } catch (err) { return jsonError((err as Error).message, 400); }
  try {
    return jsonOk(await quoteFor(identity?.userId ?? null, { service: body.service, lat: body.lat, lng: body.lng }));
  } catch (err) {
    return controlRoomFailure(err, requestId, ROUTE);
  }
};

export const POST = observed(ROUTE, _post);
