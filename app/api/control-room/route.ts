import { jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { CONTROL_ROOM_SERVICES, URGENCIES, controlRoomEnabled, eligibility } from "@/lib/control-room";
import { CONTROL_ROOM_TERMS_EFFECTIVE_AT } from "@/lib/control-room-terms";
import { openCaseFor } from "@/lib/control-room-cases";
import { controlRoomFailure } from "@/lib/control-room-http";
import { observed } from "@/lib/observed-route";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE = "/api/control-room";

/**
 * What the help screen needs before anyone has typed: whether this person may
 * ask, why not if not, what can be asked for, and any request already open.
 *
 * Answers signed-out callers too, with the reason, because the screen must
 * still explain itself -- and show the official numbers -- to them.
 */
const _get = async (req: Request, _ctx: unknown, requestId: string) => {
  try {
    const identity = await resolveIdentity(req);
    const user = identity
      ? await prisma.user.findUnique({
          where: { id: identity.userId },
          select: { idVerifiedAt: true, safetyTermsAcceptedAt: true },
        })
      : null;
    const verdict = eligibility({ enabled: controlRoomEnabled(), user });
    return jsonOk({
      enabled: controlRoomEnabled(),
      eligible: verdict.ok,
      reason: verdict.ok ? null : verdict.reason,
      message: verdict.ok ? null : verdict.message,
      // Each step on its own, because the reason above names only the first
      // one missing and the verify screen shows both.
      identityVerified: Boolean(user?.idVerifiedAt),
      termsAccepted: Boolean(user?.safetyTermsAcceptedAt && user.safetyTermsAcceptedAt >= CONTROL_ROOM_TERMS_EFFECTIVE_AT),
      services: Object.entries(CONTROL_ROOM_SERVICES).map(([id, s]) => ({ id, ...s })),
      urgencies: Object.entries(URGENCIES).map(([id, label]) => ({ id, label })),
      openCase: identity ? await openCaseFor(identity.userId) : null,
    });
  } catch (err) {
    return controlRoomFailure(err, requestId, ROUTE);
  }
};

export const GET = observed(ROUTE, _get);
