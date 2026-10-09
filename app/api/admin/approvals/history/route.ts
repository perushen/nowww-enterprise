import { prisma } from "@/lib/prisma";
import { requireAdminApi } from "@/lib/auth/admin";
import { jsonError } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Private history, deliberately separate from the ordinary applicant queue. */
export async function GET(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const url = new URL(req.url);
  const actor = url.searchParams.get("actor");
  const id = url.searchParams.get("id")?.trim();
  const after = url.searchParams.get("after")?.trim();
  if (!actor || !["MERCHANT", "DRIVER"].includes(actor) || !id || id.length > 200 || (after && after.length > 200)) {
    return jsonError("Provide actor MERCHANT or DRIVER and an account id", 400);
  }
  try {
    const decisions = await prisma.actorApprovalDecision.findMany({
      where: { actor, actorId: id }, take: 51,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
    });
    const history = decisions.slice(0, 50);
    return Response.json({ history, nextCursor: decisions.length > 50 ? history.at(-1)!.id : null }, {
      headers: { "cache-control": "private, no-store" },
    });
  } catch {
    return jsonError("Approval history unavailable", 500);
  }
}
