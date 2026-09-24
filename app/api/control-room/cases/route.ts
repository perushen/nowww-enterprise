import { after } from "next/server";
import { jsonCreated, jsonError } from "@/lib/api";
import { alertResponders } from "@/lib/control-room-notify";
import { resolveIdentity } from "@/lib/auth/identity";
import { requestHelp } from "@/lib/control-room-cases";
import { controlRoomFailure } from "@/lib/control-room-http";
import { observed } from "@/lib/observed-route";
import { readJsonObject } from "@/lib/validate";
import { enforceShared } from "@/lib/rate-limit-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE = "/api/control-room/cases";

/**
 * Ask for help. Eligibility is checked again inside, on the server, whatever
 * the screen showed: signed in, identity verified, terms accepted.
 *
 * Bounded like a support case: enough for a real emergency and a correction,
 * not enough to flood responders' queues.
 */
const _post = async (req: Request, _ctx: unknown, requestId: string) => {
  const identity = await resolveIdentity(req);
  const limited = await enforceShared(req, "support", identity?.userId,
    "Too many requests. If anyone is in danger right now, call 10111 (police) or 10177 (ambulance).");
  if (limited) return limited;
  let body: Record<string, unknown>;
  try { body = await readJsonObject(req); } catch (err) { return jsonError((err as Error).message, 400); }
  try {
    const created = await requestHelp(identity?.userId ?? null, body);
    // Responders' phones, after the customer already has their answer.
    after(() => alertResponders(created.id).catch(() => null));
    return jsonCreated({ id: created.id, reference: created.reference });
  } catch (err) {
    return controlRoomFailure(err, requestId, ROUTE);
  }
};

export const POST = observed(ROUTE, _post);
