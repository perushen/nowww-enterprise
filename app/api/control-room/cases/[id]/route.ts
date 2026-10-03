import { jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { customerCase } from "@/lib/control-room-cases";
import { controlRoomFailure } from "@/lib/control-room-http";
import { observed } from "@/lib/observed-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE = "/api/control-room/cases/[id]";

/** A customer's own request and where it stands. Polled by the status screen. */
const _get = async (req: Request, { params }: { params: Promise<{ id: string }> }, requestId: string) => {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to see this request.", 401);
  const { id } = await params;
  try {
    return jsonOk(await customerCase(identity.userId, id));
  } catch (err) {
    return controlRoomFailure(err, requestId, ROUTE);
  }
};

export const GET = observed(ROUTE, _get);
