import { jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { responderQueue } from "@/lib/control-room-cases";
import { controlRoomFailure } from "@/lib/control-room-http";
import { observed } from "@/lib/observed-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE = "/api/responder/queue";

/** Requests this organisation could accept, and the ones it has. Polled by the dashboard. */
const _get = async (req: Request, _ctx: unknown, requestId: string) => {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to see your queue.", 401);
  try {
    return jsonOk(await responderQueue(identity.userId));
  } catch (err) {
    return controlRoomFailure(err, requestId, ROUTE);
  }
};

export const GET = observed(ROUTE, _get);
