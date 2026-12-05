import { after } from "next/server";
import { jsonError, jsonOk } from "@/lib/api";
import { notifyCustomerOnWhatsApp } from "@/lib/control-room-notify";
import { resolveIdentity } from "@/lib/auth/identity";
import { advanceByResponder, responderCase } from "@/lib/control-room-cases";
import { controlRoomFailure } from "@/lib/control-room-http";
import { observed } from "@/lib/observed-route";
import { readJsonObject } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE = "/api/responder/cases/[id]";

/** A request this organisation accepted, with its location. Each read is logged on the case. */
const _get = async (req: Request, { params }: { params: Promise<{ id: string }> }, requestId: string) => {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to see this request.", 401);
  const { id } = await params;
  try {
    return jsonOk(await responderCase(identity.userId, id));
  } catch (err) {
    return controlRoomFailure(err, requestId, ROUTE);
  }
};

/** On the way, arrived, or closed with a reason. */
const _patch = async (req: Request, { params }: { params: Promise<{ id: string }> }, requestId: string) => {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to update this request.", 401);
  let body: Record<string, unknown>;
  try { body = await readJsonObject(req); } catch (err) { return jsonError((err as Error).message, 400); }
  const { id } = await params;
  try {
    await advanceByResponder(identity.userId, id, body.status, body.reason);
    after(() => notifyCustomerOnWhatsApp(id).catch(() => null));
    return jsonOk(await responderCase(identity.userId, id));
  } catch (err) {
    return controlRoomFailure(err, requestId, ROUTE);
  }
};

export const GET = observed(ROUTE, _get);
export const PATCH = observed(ROUTE, _patch);
