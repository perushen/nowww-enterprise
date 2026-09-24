import { jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { acceptCase, responderCase } from "@/lib/control-room-cases";
import { controlRoomFailure } from "@/lib/control-room-http";
import { observed } from "@/lib/observed-route";
import { enforceShared } from "@/lib/rate-limit-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE = "/api/responder/cases/[id]/accept";

/** Take a request. The first organisation to accept gets it; everyone else is told it has gone. */
const _post = async (req: Request, { params }: { params: Promise<{ id: string }> }, requestId: string) => {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to accept requests.", 401);
  const limited = await enforceShared(req, "claim", identity.userId);
  if (limited) return limited;
  const { id } = await params;
  try {
    await acceptCase(identity.userId, id);
    return jsonOk(await responderCase(identity.userId, id));
  } catch (err) {
    return controlRoomFailure(err, requestId, ROUTE);
  }
};

export const POST = observed(ROUTE, _post);
