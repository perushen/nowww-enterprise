import { jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { CONTROL_ROOM_TERMS, CONTROL_ROOM_TERMS_VERSION } from "@/lib/control-room-terms";
import { observed } from "@/lib/observed-route";
import { prisma } from "@/lib/prisma";
import { readJsonObject } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE = "/api/control-room/terms";

/** The terms, as shown. Public: someone deciding whether to verify should be able to read them first. */
const _get = async () => jsonOk({ version: CONTROL_ROOM_TERMS_VERSION, terms: CONTROL_ROOM_TERMS });

/**
 * Accept the terms. The version must be the one on screen, so nobody is
 * recorded as agreeing to wording they were never shown.
 */
const _post = async (req: Request) => {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to accept the terms.", 401);
  let body: Record<string, unknown>;
  try { body = await readJsonObject(req); } catch (err) { return jsonError((err as Error).message, 400); }
  if (body.version !== CONTROL_ROOM_TERMS_VERSION) {
    return jsonError("The terms have changed. Read the current version before accepting.", 409);
  }
  await prisma.user.update({ where: { id: identity.userId }, data: { safetyTermsAcceptedAt: new Date() } });
  return jsonOk({ accepted: true, version: CONTROL_ROOM_TERMS_VERSION });
};

export const GET = observed(ROUTE, _get);
export const POST = observed(ROUTE, _post);
