import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { evaluateMerchantOperatingPolicy, parseMerchantOperatingMutation, parseMerchantOperatingPolicy, type MerchantOperatingMutation, type MerchantOperatingSnapshotDTO } from "@/lib/merchant-operating-policy";

export class MerchantOperatingError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}
type OperatingDb = Pick<Prisma.TransactionClient, "vendor" | "booking" | "$queryRaw">;
export const merchantOperatingSelect = { id: true, businessName: true, approvalStatus: true, proposalOnly: true, services: true, acceptingOrders: true, operatingPolicy: true, operatingRevision: true } as const;
export type MerchantOperatingOptions = { now?: Date; totalCents?: number; excludeBookingId?: string; policyRequired?: boolean };
export function merchantOperatingPolicyRequired() {
  const configured = process.env.NOWWW_MERCHANT_OPERATING_POLICY_REQUIRED;
  if (configured === undefined || configured === "" || configured === "false") return false;
  if (configured === "true") return true;
  throw new MerchantOperatingError("Merchant ordering configuration needs operator review before taking new orders.", 503);
}

/** Count all obligations, including unpaid/refunded nonterminal rows. No recent
 * row sample, payment-status shortcut or automatic timeout frees capacity. */
export function merchantActiveOrderWhere(vendorId: string, excludeBookingId?: string): Prisma.BookingWhereInput {
  return { vendorId, status: { notIn: ["CANCELLED", "COMPLETED"] }, ...(excludeBookingId ? { id: { not: excludeBookingId } } : {}) };
}
export async function readMerchantOperatingState(vendorId: string, db: OperatingDb = prisma, options: MerchantOperatingOptions = {}): Promise<MerchantOperatingSnapshotDTO> {
  const vendor = await db.vendor.findUnique({ where: { id: vendorId }, select: merchantOperatingSelect });
  if (!vendor) throw new MerchantOperatingError("This merchant is no longer available.", 404);
  const activeOrders = await db.booking.count({ where: merchantActiveOrderWhere(vendorId, options.excludeBookingId) });
  const evaluation = evaluateMerchantOperatingPolicy({ acceptingOrders: vendor.acceptingOrders, policy: vendor.operatingPolicy, activeOrders, totalCents: options.totalCents, policyRequired: options.policyRequired ?? merchantOperatingPolicyRequired(), now: options.now });
  let policy = null;
  try { if (vendor.operatingPolicy !== null) policy = parseMerchantOperatingPolicy(vendor.operatingPolicy); } catch { /* Invalid configuration is visible via evaluation; never sent as usable policy. */ }
  return { vendorId: vendor.id, businessName: vendor.businessName, approvalStatus: vendor.approvalStatus, proposalOnly: vendor.proposalOnly, services: vendor.services, revision: vendor.operatingRevision, acceptingOrders: vendor.acceptingOrders, policy, activeOrders, evaluation };
}

/** Inside new-commitment transactions take User SHARE before Vendor UPDATE,
 * matching the existing profile-edit lock order. Caller may pass lock:false
 * only after taking that Vendor lock, or for a nonbinding quote check. */
export async function assertMerchantOperatingAdmission(vendorId: string, db: OperatingDb, options: MerchantOperatingOptions & { lock?: boolean } = {}) {
  if (options.lock !== false) await db.$queryRaw`SELECT "id" FROM "Vendor" WHERE "id" = ${vendorId} FOR UPDATE`;
  const state = await readMerchantOperatingState(vendorId, db, options);
  if (!state.evaluation.canAcceptNewOrders) throw new MerchantOperatingError(state.evaluation.reason);
  return state;
}

/** Authorization comes from the caller's authenticated account, never a body
 * owner ID. Merchant decisions cannot supply policy or another merchant ID. */
export async function updateMerchantOperatingState(input: {
  actorId: string;
  actorRole: "MERCHANT" | "ADMIN";
  ownerUserId?: string;
  mutation: MerchantOperatingMutation;
}): Promise<MerchantOperatingSnapshotDTO> {
  // Defense in depth for non-route callers; re-parse the complete permitted DTO.
  const mutation = parseMerchantOperatingMutation(input.mutation, input.actorRole === "ADMIN");
  if (!input.actorId || input.actorRole === "MERCHANT" && (!input.ownerUserId || input.actorId !== input.ownerUserId)) throw new MerchantOperatingError("Sign in with the store owner's own account.", 403);
  return prisma.$transaction(async tx => {
    const selected = input.actorRole === "MERCHANT"
      ? await tx.vendor.findUnique({ where: { userId: input.ownerUserId }, select: { id: true } })
      : mutation.vendorId ? { id: mutation.vendorId } : null;
    if (!selected) throw new MerchantOperatingError("Complete merchant onboarding first.", 404);
    await tx.$queryRaw`SELECT "id" FROM "Vendor" WHERE "id" = ${selected.id} FOR UPDATE`;
    const vendor = await tx.vendor.findUnique({ where: { id: selected.id }, select: { ...merchantOperatingSelect, userId: true } });
    if (!vendor || input.actorRole === "MERCHANT" && vendor.userId !== input.ownerUserId) throw new MerchantOperatingError("This store is not available to your account.", 404);
    if (vendor.operatingRevision !== mutation.expectedRevision) throw new MerchantOperatingError("These operating settings changed. Refresh and review them before trying again.");
    const data: Prisma.VendorUpdateManyMutationInput = { operatingRevision: { increment: 1 }, ...(mutation.acceptingOrders === undefined ? {} : { acceptingOrders: mutation.acceptingOrders }), ...(mutation.policy === undefined ? {} : { operatingPolicy: mutation.policy === null ? Prisma.DbNull : mutation.policy as unknown as Prisma.InputJsonValue }) };
    const changed = await tx.vendor.updateMany({ where: { id: vendor.id, operatingRevision: mutation.expectedRevision }, data });
    if (changed.count !== 1) throw new MerchantOperatingError("These operating settings changed. Refresh before trying again.");
    await tx.merchantOperatingAudit.create({ data: {
      vendorId: vendor.id, actorId: input.actorId, actorRole: input.actorRole, reason: mutation.reason, revision: vendor.operatingRevision + 1,
      previous: { acceptingOrders: vendor.acceptingOrders, operatingPolicy: vendor.operatingPolicy, operatingRevision: vendor.operatingRevision } as Prisma.InputJsonObject,
      next: { acceptingOrders: mutation.acceptingOrders ?? vendor.acceptingOrders, operatingPolicy: mutation.policy === undefined ? vendor.operatingPolicy : mutation.policy, operatingRevision: vendor.operatingRevision + 1 } as Prisma.InputJsonObject,
    } });
    return readMerchantOperatingState(vendor.id, tx);
  });
}

/** Bound the request before JSON parsing; never reflect parse/error details. */
export async function readMerchantOperatingMutationRequest(req: Request, admin: boolean) {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > 65_536) throw new MerchantOperatingError("Operating settings are too large.", 413);
  const reader = req.body?.getReader();
  if (!reader) throw new MerchantOperatingError("Send operating settings as a JSON object.", 400);
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    bytes += chunk.value.byteLength;
    if (bytes > 65_536) { await reader.cancel(); throw new MerchantOperatingError("Operating settings are too large.", 413); }
    chunks.push(chunk.value);
  }
  let raw: unknown;
  try { raw = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new MerchantOperatingError("Send valid JSON operating settings.", 400); }
  return parseMerchantOperatingMutation(raw, admin);
}
