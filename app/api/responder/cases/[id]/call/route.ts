import { jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { responderCallsCustomer } from "@/lib/control-room-cases";
import { controlRoomFailure } from "@/lib/control-room-http";
import { observed } from "@/lib/observed-route";
import { enforceShared } from "@/lib/rate-limit-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE = "/api/responder/cases/[id]/call";

/** The responder calls the customer, unless they said it is not safe to talk. Neither sees the other's number. Each call is billed, so presses are bounded. */
const _post = async (req: Request, { params }: { params: Promise<{ id: string }> }, requestId: string) => {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to call.", 401);
  const limited = await enforceShared(req, "support", identity.userId,
    "Too many calls just now. If anyone is in danger, call 10111 (police) or 10177 (ambulance).");
  if (limited) return limited;
  const { id } = await params;
  try {
    return jsonOk(await responderCallsCustomer(identity.userId, id));
  } catch (err) {
    return controlRoomFailure(err, requestId, ROUTE);
  }
};

export const POST = observed(ROUTE, _post);
