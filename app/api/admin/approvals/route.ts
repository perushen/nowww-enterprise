import { prisma } from "@/lib/prisma";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { requireAdminApi, getAdminSession } from "@/lib/auth/admin";
import { notifyCustomer } from "@/lib/notifications";
import type { ApprovalStatus } from "@prisma/client";
import { DECLARATION_NOTICE, readDeclarations } from "@/lib/onboarding-declarations";
import { UPLOAD_NOTICE, readUploads } from "@/lib/onboarding-uploads";
import { MIN_OVERRIDE_REASON, gateApproval } from "@/lib/onboarding-approval-gate";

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
          approvalNote: true, approvalUpdatedAt: true, proposalOnly: true, pickupVerified: true,
          // `address` carries what the applicant declared at sign-up. It was not
          // selected before, so the operator was deciding on a name and a phone
          // number. It is read into a tidy shape below rather than returned raw,
          // so whatever else accumulates in that blob is not handed out with it.
          user: {
            select: {
              name: true, email: true, phone: true, address: true,
              // What the applicant actually uploaded. Only the kind and the
              // time: a storage path in a queue response is a durable pointer
              // to a stranger's identity document sitting in a browser cache.
              // The links are minted one at a time by
              // /api/admin/approvals/documents and last two minutes.
              documents: { select: { kind: true, uploadedAt: true } },
            },
          },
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
          plate: true, vehicleMake: true, vehicleModel: true, vehicleYear: true, vehicleColour: true,
          user: {
            select: {
              name: true, email: true, phone: true, address: true,
              documents: { select: { kind: true, uploadedAt: true } },
            },
          },
        },
      }),
      Promise.all([
        prisma.vendor.count({ where: { approvalStatus: { in: ["SUBMITTED", "UNDER_REVIEW"] } } }),
        prisma.driver.count({ where: { approvalStatus: { in: ["SUBMITTED", "UNDER_REVIEW"] } } }),
      ]),
    ]);

    // The raw `address` blob never leaves the server. Each applicant is reduced
    // to the checklist they filled in, and the contact fields are named rather
    // than spread, so whatever else accumulates in that blob cannot be handed
    // out by accident later.
    const withDeclarations = <T extends {
      user?: {
        name?: string | null; email?: string | null; phone?: string | null; address?: unknown;
        documents?: Array<{ kind: string; uploadedAt: Date }> | null;
      } | null;
    }>(
      row: T,
      actor: "DRIVER" | "MERCHANT",
    ) => {
      // Tolerant of a missing relation for the same reason readDeclarations is
      // tolerant of an odd blob: one unusual row must not take down the queue for
      // every applicant behind it.
      const person = row.user ?? {};
      return {
        ...row,
        user: { name: person.name ?? null, email: person.email ?? null, phone: person.phone ?? null },
        declarations: readDeclarations(person.address, actor),
        // The distinction the operator needs at a glance: a tick is something
        // the applicant typed, an upload is a file they sent. Only the kinds
        // and the latest time; the files themselves are a separate request.
        uploads: readUploads(person.documents, actor),
      };
    };

    return jsonOk({
      merchants: merchants.map((m) => withDeclarations(m, "MERCHANT")),
      drivers: drivers.map((d) => withDeclarations(d, "DRIVER")),
      pending: { merchants: counts[0], drivers: counts[1] },
      // Sent with the data so a screen cannot render the ticks without it.
      declarationNotice: DECLARATION_NOTICE,
      uploadNotice: UPLOAD_NOTICE,
    });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Approval queue unavailable"), 500);
  }
}

export async function POST(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const session = await getAdminSession(req);

  let body: { actor?: string; id?: string; action?: string; note?: string; override?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }
  // null and [] are valid JSON: req.json() returns them and the catch
  // above never runs, so a property access on one is an uncaught TypeError.
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonError("Send a JSON object.", 400);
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

  // Approval fields are mutable snapshots, not proof of a historical approval.
  // Reinstatement must start from a suspension and recheck the current evidence;
  // an explicit, recorded override remains available for documents held offline.
  let noteToStore: string | null = note || null;
  let suspendedAt: Date | undefined;
  if (action === "approve" || action === "reinstate") {
    const applicantUser =
      actor === "MERCHANT"
        ? await prisma.vendor.findUnique({
            where: { id },
            select: { approvalStatus: true, approvalUpdatedAt: true, user: { select: { documents: { select: { kind: true, uploadedAt: true } } } } },
          })
        : await prisma.driver.findUnique({
            where: { id },
            select: { approvalStatus: true, approvalUpdatedAt: true, user: { select: { documents: { select: { kind: true, uploadedAt: true } } } } },
          });
    if (!applicantUser) return jsonError(actor === "MERCHANT" ? "Merchant not found" : "General not found", 404);
    if (action === "reinstate") {
      if (applicantUser.approvalStatus !== "SUSPENDED") {
        return jsonError("Only a suspended account can be reinstated. Use the approval review for this account.", 409);
      }
      suspendedAt = applicantUser.approvalUpdatedAt;
    }

    const verdict = gateApproval({
      uploads: readUploads(applicantUser.user?.documents, actor),
      override: body.override === true,
      note,
    });
    if (!verdict.allowed) {
      return jsonError(verdict.reason, 409, {
        missingRequired: verdict.missingRequired,
        requiresOverride: verdict.requiresOverride,
        minReasonLength: MIN_OVERRIDE_REASON,
      });
    }
    noteToStore = verdict.note;
  }

  try {
    const data = {
      approvalStatus: next,
      approvalNote: noteToStore,
      approvalUpdatedAt: new Date(),
      approvedById: session.email || "operator",
    };

    if (actor === "MERCHANT") {
      const vendor = await prisma.vendor.findUnique({ where: { id }, select: { userId: true, businessName: true } });
      if (!vendor) return jsonError("Merchant not found", 404);
      if (action === "reinstate") {
        const changed = await prisma.vendor.updateMany({ where: { id, approvalStatus: "SUSPENDED", approvalUpdatedAt: suspendedAt }, data });
        if (!changed.count) return jsonError("Account status changed. Refresh and review it again.", 409);
      } else {
        await prisma.vendor.update({ where: { id }, data });
      }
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
    const driverData = { ...data, ...(offline ? { status: "OFFLINE" as const } : {}) };
    if (action === "reinstate") {
      const changed = await prisma.driver.updateMany({ where: { id, approvalStatus: "SUSPENDED", approvalUpdatedAt: suspendedAt }, data: driverData });
      if (!changed.count) return jsonError("Account status changed. Refresh and review it again.", 409);
    } else {
      await prisma.driver.update({ where: { id }, data: driverData });
    }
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
