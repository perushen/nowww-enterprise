import { jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { cancelByCustomer, customerCase } from "@/lib/control-room-cases";
import { controlRoomFailure } from "@/lib/control-room-http";
import { observed } from "@/lib/observed-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE = "/api/control-room/cases/[id]/cancel";

/** The customer's false-alarm path. Allowed until the responder has arrived. */
const _post = async (req: Request, { params }: { params: Promise<{ id: string }> }, requestId: string) => {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to cancel this request.", 401);
  const { id } = await params;
  try {
    await cancelByCustomer(identity.userId, id);
    return jsonOk(await customerCase(identity.userId, id));
  } catch (err) {
    return controlRoomFailure(err, requestId, ROUTE);
  }
};

export const POST = observed(ROUTE, _post);
