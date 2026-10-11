import type { ApprovalStatus, Prisma } from "@prisma/client";
import { gateApproval, MIN_OVERRIDE_REASON } from "@/lib/onboarding-approval-gate";
import { readUploads } from "@/lib/onboarding-uploads";

export type ApprovalActor = "MERCHANT" | "DRIVER";

/** Caller must authenticate the operator; state and history share one transaction. */
export async function applyActorApproval(tx: Prisma.TransactionClient, input: {
  actor: ApprovalActor; id: string; action: string; next: ApprovalStatus;
  note: string; override: boolean; operator: string;
}) {
  const select = {
    userId: true, approvalStatus: true, approvalUpdatedAt: true,
    user: { select: { documents: { select: { kind: true, uploadedAt: true } } } },
  } as const;
  const row = input.actor === "MERCHANT"
    ? await tx.vendor.findUnique({ where: { id: input.id }, select })
    : await tx.driver.findUnique({ where: { id: input.id }, select: { ...select, status: true } });
  if (!row) return { error: input.actor === "MERCHANT" ? "Merchant not found" : "General not found", status: 404 } as const;
  if (input.action === "reinstate" && row.approvalStatus !== "SUSPENDED") {
    return { error: "Only a suspended account can be reinstated. Use the approval review for this account.", status: 409 } as const;
  }
  const uploads = readUploads(row.user?.documents, input.actor);
  let note = input.note || null;
  if (input.action === "approve" || input.action === "reinstate") {
    const verdict = gateApproval({ uploads, override: input.override, note: input.note });
    if (!verdict.allowed) return {
      error: verdict.reason, status: 409,
      details: { missingRequired: verdict.missingRequired, requiresOverride: verdict.requiresOverride, minReasonLength: MIN_OVERRIDE_REASON },
    } as const;
    note = verdict.note;
  }
  // Strictly advance the version even if two decisions occur in one millisecond.
  const at = new Date(Math.max(Date.now(), row.approvalUpdatedAt.getTime() + 1));
  const where = { id: input.id, approvalStatus: row.approvalStatus, approvalUpdatedAt: row.approvalUpdatedAt };
  const data = { approvalStatus: input.next, approvalNote: note, approvalUpdatedAt: at, approvedById: input.operator };
  const driverStatus = "status" in row ? row.status : null;
  const changed = input.actor === "MERCHANT"
    ? await tx.vendor.updateMany({ where, data })
    : await tx.driver.updateMany({ where: { ...where, status: driverStatus ?? undefined }, data: { ...data, ...(input.next !== "APPROVED" && driverStatus !== "BUSY" ? { status: "OFFLINE" as const } : {}) } });
  if (changed.count !== 1) return { error: "Account status changed. Refresh and review it again.", status: 409 } as const;
  // This must throw on persistence failure: committing a decision without its
  // historical evidence is forbidden. No document locations/content are copied.
  await tx.actorApprovalDecision.create({ data: {
    actor: input.actor, actorId: input.id, operator: input.operator, action: input.action,
    previousStatus: row.approvalStatus, nextStatus: input.next, note,
    evidence: uploads.items.map(item => ({ kind: item.id, uploaded: item.uploaded, uploadedAt: item.uploadedAt })),
    createdAt: at,
  } });
  return { userId: row.userId, stillOnJob: input.next !== "APPROVED" && driverStatus === "BUSY" } as const;
}
