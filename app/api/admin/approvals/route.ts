import { prisma } from "@/lib/prisma";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { requireAdminApi, getAdminSession } from "@/lib/auth/admin";
import { notifyCustomer } from "@/lib/notifications";
import type { ApprovalStatus } from "@prisma/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Operator approval queue for merchants and drivers.
 *
 * Registration only ever submits. Nothing here can be reached by the applicant:
 * both verbs are behind the admin guard, and the applicant's own routes read
 * approval state without being able to write it.
 */

const ACTORS = ["MERCHANT", "DRIVER"] as const;
type Actor = (typeof ACTORS)[number];

/** Operator verbs mapped to the state they set. */
const TRANSITIONS: Record<string, ApprovalStatus> = {
  review: "UNDER_REVIEW",
  approve: "APPROVED",
  reject: "REJECTED",
  suspend: "SUSPENDED",
  reinstate: "APPROVED",
};

export async function GET(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;

  const url = new URL(req.url);
  const statusParam = url.searchParams.get("status");
  const status = statusParam ? (statusParam.toUpperCase() as ApprovalStatus) : null;
  const where = status ? { approvalStatus: status } : {};

  try {
    const [merchants, drivers, counts] = await Promise.all([
      prisma.vendor.findMany({
        where,
        take: 100,
        orderBy: { approvalUpdatedAt: "asc" },
        select: {
          id: true, businessName: true, services: true, approvalStatus: true,
          approvalNote: true, approvalUpdatedAt: true,
          user: { select: { name: true, email: true, phone: true } },
          _count: { select: { products: true } },
        },
      }),
      prisma.driver.findMany({
        where,
        take: 100,
        orderBy: { approvalUpdatedAt: "asc" },
        select: {
          id: true, vehicle: true, rideProduct: true, status: true,
          approvalStatus: true, approvalNote: true, approvalUpdatedAt: true,
          locationUpdatedAt: true,
          user: { select: { name: true, email: true, phone: true } },
        },
      }),
      Promise.all([
        prisma.vendor.count({ where: { approvalStatus: { in: ["SUBMITTED", "UNDER_REVIEW"] } } }),
        prisma.driver.count({ where: { approvalStatus: { in: ["SUBMITTED", "UNDER_REVIEW"] } } }),
      ]),
    ]);

    return jsonOk({
      merchants,
      drivers,
      pending: { merchants: counts[0], drivers: counts[1] },
    });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Approval queue unavailable"), 500);
  }
}

export async function POST(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const session = await getAdminSession(req);

  let body: { actor?: string; id?: string; action?: string; note?: string };
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }

  const actor = String(body.actor || "").toUpperCase() as Actor;
  const action = String(body.action || "").toLowerCase();
  const id = typeof body.id === "string" ? body.id.trim() : "";
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
  const next = TRANSITIONS[action];

  if (!ACTORS.includes(actor) || !id || !next) {
    return jsonError("Provide actor MERCHANT or DRIVER, an id, and a valid action", 400);
  }
  // Rejection and suspension are the decisions a person will be asked about later.
  if ((action === "reject" || action === "suspend") && note.length < 3) {
    return jsonError("A reason is required to reject or suspend an account", 400);
  }

  try {
    const data = {
      approvalStatus: next,
      approvalNote: note || null,
      approvalUpdatedAt: new Date(),
      approvedById: session.email || "operator",
    };

    if (actor === "MERCHANT") {
      const vendor = await prisma.vendor.findUnique({ where: { id }, select: { userId: true, businessName: true } });
      if (!vendor) return jsonError("Merchant not found", 404);
      await prisma.vendor.update({ where: { id }, data });
      await notifyCustomer({
        userId: vendor.userId,
        title: next === "APPROVED" ? "Merchant account approved" : `Merchant account ${next.toLowerCase().replace("_", " ")}`,
        body: next === "APPROVED"
          ? "Your catalogue is now live on NOWWW."
          : note || "Open your merchant portal for details.",
        type: `MERCHANT_${next}`,
        href: "/merchant",
      });
      return jsonOk({ ok: true, actor, id, approvalStatus: next });
    }

    const driver = await prisma.driver.findUnique({ where: { id }, select: { userId: true, status: true } });
    if (!driver) return jsonError("General not found", 404);
    // Losing approval must also remove the account from dispatch immediately.
    const offline = next !== "APPROVED" && driver.status !== "BUSY";
    await prisma.driver.update({
      where: { id },
      data: { ...data, ...(offline ? { status: "OFFLINE" as const } : {}) },
    });
    await notifyCustomer({
      userId: driver.userId,
      title: next === "APPROVED" ? "General account approved" : `General account ${next.toLowerCase().replace("_", " ")}`,
      body: next === "APPROVED"
        ? "You can now go online and receive jobs."
        : note || "Open the General app for details.",
      type: `DRIVER_${next}`,
      href: "/driver",
    });
    return jsonOk({
      ok: true, actor, id, approvalStatus: next,
      // An account mid-job is not yanked offline; the operator is told instead.
      stillOnJob: next !== "APPROVED" && driver.status === "BUSY",
    });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Approval update failed"), 500);
  }
}
