import { after } from "next/server";
import { jsonError, jsonOk } from "@/lib/api";
import { notifyCustomerOnWhatsApp } from "@/lib/control-room-notify";
import { getAdminSession, requireAdminApi } from "@/lib/auth/admin";
import { resolveIdentity } from "@/lib/auth/identity";
import {
  addMember, createOrganisation, decideOrganisation, operatorEnd, operatorOverview,
  removeMember, revokeIdentity, updateOrganisation, verifyIdentity,
} from "@/lib/control-room-admin";
import { controlRoomFailure } from "@/lib/control-room-http";
import { observed } from "@/lib/observed-route";
import { prisma } from "@/lib/prisma";
import { readJsonObject } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE = "/api/admin/control-room";

/** Who to record as having acted: the operator's account, when they have one. */
async function operatorId(req: Request) {
  const identity = await resolveIdentity(req);
  if (identity?.role === "ADMIN") return identity.userId;
  const session = await getAdminSession(req);
  if (!session.ok || !session.email) return null;
  const known = await prisma.user.findUnique({ where: { email: session.email }, select: { id: true } });
  return known?.id ?? null;
}

/** The operator's Control Room: organisations, identity checks waiting, and open cases. */
const _get = async (req: Request, _ctx: unknown, requestId: string) => {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  try {
    return jsonOk(await operatorOverview());
  } catch (err) {
    return controlRoomFailure(err, requestId, ROUTE);
  }
};

/** One action per request, named, so the audit reads as what the operator meant. */
const _post = async (req: Request, _ctx: unknown, requestId: string) => {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  let body: Record<string, unknown>;
  try { body = await readJsonObject(req); } catch (err) { return jsonError((err as Error).message, 400); }
  const orgId = typeof body.orgId === "string" ? body.orgId : "";
  try {
    switch (body.action) {
      case "create_organisation": {
        const org = await createOrganisation(body);
        return jsonOk({ id: org.id });
      }
      case "update_organisation": await updateOrganisation(orgId, body); break;
      case "decide_organisation": await decideOrganisation(orgId, body.decision, body.note); break;
      case "add_member": await addMember(orgId, body.email); break;
      case "remove_member": await removeMember(orgId, body.userId); break;
      case "verify_identity": await verifyIdentity(body.userId, await operatorId(req)); break;
      case "revoke_identity": await revokeIdentity(body.userId); break;
      case "end_case": {
        await operatorEnd(body.caseId, body.status, body.reason, await operatorId(req));
        const caseId = String(body.caseId);
        after(() => notifyCustomerOnWhatsApp(caseId).catch(() => null));
        break;
      }
      default: return jsonError("Unknown action.", 400);
    }
    return jsonOk(await operatorOverview());
  } catch (err) {
    return controlRoomFailure(err, requestId, ROUTE);
  }
};

export const GET = observed(ROUTE, _get);
export const POST = observed(ROUTE, _post);
