import { jsonOk } from "@/lib/api";
import { observed } from "@/lib/observed-route";
import { getAdminSession, requireAdminApi } from "@/lib/auth/admin";
import { operatorReadiness } from "@/lib/auth/operator-readiness";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Can this operator open an applicant's documents?
 *
 * Asked before anybody needs the answer. Without it, a role mismatch between
 * ADMIN_EMAILS and public.profiles.role first shows up as an approvals queue
 * where every document refuses to open, at the moment somebody is trying to
 * check a driving licence.
 *
 * Reads nothing about any applicant, writes nothing, and returns only facts
 * about the caller's own account.
 */
async function _get(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const session = await getAdminSession(req);

  const readiness = await operatorReadiness(req, session.email ?? null);
  return jsonOk({ ...readiness, operator: session.email ?? null });
}

export const GET = observed("/api/admin/document-access", _get);
