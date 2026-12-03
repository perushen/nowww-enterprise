import type { Prisma, TransportRecoveryDecision, TransportRecoveryRequest } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { adminEmails, getAdminSession, requireAdminApi } from "@/lib/auth/admin";
import { resolveIdentity } from "@/lib/auth/identity";
import { sameOriginAuthRequest } from "@/lib/auth/http";

export class TransportRecoveryError extends Error {
  constructor(message: string, readonly status = 409) { super(message); this.name = "TransportRecoveryError"; }
}
/** A fence is never an ordinary validation rejection: clients must read its
 * exact owned resolution before clearing an interrupted confirmation marker. */
export class TransportConfirmationFencedError extends Error {
  constructor() { super("This original request needs its recorded resolution checked before requesting another trip."); this.name = "TransportConfirmationFencedError"; }
}
export const TRANSPORT_RECOVERY_OPEN_LIMIT = 25;
export type TransportRecoverySnapshot = {
  quoteId: string;
  state: "NOT_REQUESTED" | "PENDING_REVIEW" | "BOOKED" | "DEFINITIVELY_NOT_CREATED";
  checkedAt: string;
  requestId?: string;
  requestedAt?: string;
  resolutionId?: string;
  resolvedAt?: string;
  booking?: { id: string; type: "RIDE" | "DELIVERY"; status: string; paymentStatus: string };
};
export function transportRecoveryId(value: unknown, label = "Original reference") {
  if (typeof value !== "string" || !/^[a-zA-Z0-9-]{1,100}$/.test(value)) throw new TransportRecoveryError(`${label} is unavailable. Check your orders or contact support.`, 400);
  return value;
}
export function transportRecoveryReason(value: unknown) {
  if (typeof value !== "string") throw new TransportRecoveryError("Give a reason for this resolution.", 400);
  const reason = value.trim(), length = Array.from(reason).length;
  if (length < 10 || length > 1000 || /[\u0000-\u001f\u007f]/.test(reason)) throw new TransportRecoveryError("Give a reason of 10 to 1,000 characters without control characters.", 400);
  return reason;
}
export async function readTransportRecoveryBody(req: Request): Promise<Record<string, unknown>> {
  if (Number(req.headers.get("content-length")) > 8192) throw new TransportRecoveryError("The recovery request is too large.", 413);
  const reader = req.body?.getReader(); if (!reader) throw new TransportRecoveryError("Send a recovery request as JSON.", 400);
  const chunks: Uint8Array[] = []; let size = 0;
  while (true) {
    const part = await reader.read(); if (part.done) break;
    size += part.value.byteLength;
    if (size > 8192) { await reader.cancel(); throw new TransportRecoveryError("The recovery request is too large.", 413); }
    chunks.push(part.value);
  }
  let value: unknown;
  try { value = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new TransportRecoveryError("Send a valid recovery JSON object.", 400); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TransportRecoveryError("Send a recovery JSON object.", 400);
  return value as Record<string, unknown>;
}
export function assertTransportRecoveryOrigin(req: Request) {
  // Bearer-native clients have no ambient browser cookie and may lack Origin.
  // A browser supplying Origin must always match, even if it also sends bearer.
  const native = !req.headers.has("origin") && /^Bearer\s+\S+/i.test(req.headers.get("authorization") || "") && req.headers.get("sec-fetch-site") !== "cross-site" && req.headers.get("content-type")?.split(";")[0].trim() === "application/json";
  if (!native && !sameOriginAuthRequest(req)) throw new TransportRecoveryError("Use the signed-in NOWWW application for this recovery action.", 403);
}

const operatorProof = Symbol("verified-transport-recovery-operator");
export type TransportRecoveryOperator = { actorId: string; allowlistedEmail?: string; [operatorProof]: true };
export async function requireTransportRecoveryOperator(req: Request): Promise<TransportRecoveryOperator> {
  const denied = await requireAdminApi(req);
  if (denied) throw new TransportRecoveryError("Sign in with an authorized operator account.", denied.status);
  const actor = await resolveIdentity(req);
  if (actor?.role === "ADMIN") return { actorId: actor.userId, [operatorProof]: true };
  const session = await getAdminSession(req);
  if (session.ok && session.reason !== "public_admin" && session.email && adminEmails().includes(session.email.toLowerCase())) {
    const user = await prisma.user.findUnique({ where: { email: session.email.toLowerCase() }, select: { id: true } });
    if (user) return { actorId: user.id, allowlistedEmail: session.email.toLowerCase(), [operatorProof]: true };
  }
  throw new TransportRecoveryError("Sign in with an identifiable operator account to resolve original requests.", 403);
}
async function assertCurrentOperator(db: Prisma.TransactionClient, actor: TransportRecoveryOperator) {
  if (!actor || actor[operatorProof] !== true) throw new TransportRecoveryError("Verified operator authority is required.", 403);
  await db.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${actor.actorId} FOR SHARE`;
  const user = await db.user.findUnique({ where: { id: actor.actorId }, select: { role: true, email: true } });
  if (!user || user.role !== "ADMIN" && !(actor.allowlistedEmail && user.email.toLowerCase() === actor.allowlistedEmail && adminEmails().includes(actor.allowlistedEmail))) throw new TransportRecoveryError("Operator authority changed. Sign in and review this request again.", 403);
}

/** Shared with confirmation. Owner quota locks, when needed, precede this lock;
 * every booking/fence/request-row decision takes this exact trip key first. */
export async function lockTransportOriginal(db: Pick<Prisma.TransactionClient, "$executeRaw">, quoteId: string) {
  const id = `trip_${transportRecoveryId(quoteId)}`;
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id}, 0))`;
}
export async function assertTransportNotFenced(db: Prisma.TransactionClient, userId: string, quoteId: string) {
  const request = await db.transportRecoveryRequest.findUnique({ where: { userId_quoteId: { userId, quoteId } }, select: { status: true, decision: { select: { outcome: true } } } });
  // Even a damaged/missing audit cannot erase an adverse canonical fence.
  if (request && (request.status !== "OPEN" || request.decision)) throw new TransportConfirmationFencedError();
}
export async function markTransportRecoveryBooked(db: Prisma.TransactionClient, userId: string, quoteId: string) {
  await db.transportRecoveryRequest.updateMany({ where: { userId, quoteId, status: "OPEN" }, data: { status: "BOOKED" } });
}
type Row = TransportRecoveryRequest & { decision: TransportRecoveryDecision | null };
const bookingSelect = { id: true, userId: true, type: true, status: true, paymentStatus: true } as const;
async function snapshot(db: Prisma.TransactionClient, userId: string, quoteId: string, known?: Row | null): Promise<TransportRecoverySnapshot> {
  const row = known === undefined ? await db.transportRecoveryRequest.findUnique({ where: { userId_quoteId: { userId, quoteId } }, include: { decision: true } }) : known;
  const base = { quoteId, checkedAt: new Date().toISOString(), ...(row ? { requestId: row.id, requestedAt: row.requestedAt.toISOString() } : {}) };
  const booking = await db.booking.findUnique({ where: { id: `trip_${quoteId}` }, select: bookingSelect });
  if (booking?.userId === userId && (booking.type === "RIDE" || booking.type === "DELIVERY")) return { ...base, state: "BOOKED", booking: { id: booking.id, type: booking.type, status: booking.status, paymentStatus: booking.paymentStatus } };
  if (!row) return { ...base, state: "NOT_REQUESTED" };
  if (row.status === "FENCED") {
    const d = row.decision;
    let validReason = false;
    try { validReason = !!d && transportRecoveryReason(d.reason) === d.reason; } catch { /* Corrupt private audit is not a customer validation error. */ }
    if (!d || d.requestId !== row.id || d.userId !== userId || d.quoteId !== quoteId || d.outcome !== "FENCED" || !d.actorId || !validReason) throw new TransportRecoveryError("The original request needs operator investigation before another trip.", 503);
    return { ...base, state: "DEFINITIVELY_NOT_CREATED", resolutionId: d.id, resolvedAt: d.at.toISOString() };
  }
  if (row.status !== "OPEN" || row.decision) throw new TransportRecoveryError("The original request needs operator investigation before another trip.", 503);
  return { ...base, state: "PENDING_REVIEW" };
}
async function transaction<T>(work: (db: Prisma.TransactionClient) => Promise<T>) {
  return prisma.$transaction(async db => { await db.$executeRaw`SET LOCAL lock_timeout = '5s'`; return work(db); }, { maxWait: 5000, timeout: 10000 });
}
export async function readTransportRecovery(userId: string, rawQuoteId: unknown) {
  const quoteId = transportRecoveryId(rawQuoteId);
  return transaction(async db => { await lockTransportOriginal(db, quoteId); return snapshot(db, userId, quoteId); });
}
export async function requestTransportRecovery(userId: string, rawQuoteId: unknown) {
  const quoteId = transportRecoveryId(rawQuoteId);
  return transaction(async db => {
    const owner = `transport-recovery-owner:${userId}`;
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${owner}, 0))`;
    await lockTransportOriginal(db, quoteId);
    const prior = await db.transportRecoveryRequest.findUnique({ where: { userId_quoteId: { userId, quoteId } }, include: { decision: true } });
    const current = await snapshot(db, userId, quoteId, prior);
    if (prior || current.state === "BOOKED") return current;
    if (await db.transportRecoveryRequest.count({ where: { userId, status: "OPEN" } }) >= TRANSPORT_RECOVERY_OPEN_LIMIT) throw new TransportRecoveryError("Too many original requests need investigation. Contact support before adding another.", 429);
    const created = await db.transportRecoveryRequest.create({ data: { userId, quoteId }, include: { decision: true } });
    return snapshot(db, userId, quoteId, created);
  });
}
export async function resolveTransportRecovery(actor: TransportRecoveryOperator, rawRequestId: unknown, rawReason: unknown) {
  const requestId = transportRecoveryId(rawRequestId, "Recovery request"), reason = transportRecoveryReason(rawReason);
  const original = await prisma.transportRecoveryRequest.findUnique({ where: { id: requestId }, select: { userId: true, quoteId: true } });
  if (!original) throw new TransportRecoveryError("Recovery request unavailable.", 404);
  return transaction(async db => {
    await lockTransportOriginal(db, original.quoteId);
    await assertCurrentOperator(db, actor);
    const row = await db.transportRecoveryRequest.findUnique({ where: { id: requestId }, include: { decision: true } });
    if (!row || row.userId !== original.userId || row.quoteId !== original.quoteId) throw new TransportRecoveryError("Recovery request changed. Read it again before resolving.");
    if (row.decision) {
      if (row.decision.actorId !== actor.actorId || row.decision.reason !== reason) throw new TransportRecoveryError("This request already has a recorded decision. Read its original status.");
      return snapshot(db, row.userId, row.quoteId, row);
    }
    const current = await snapshotForDecision(db, row.userId, row.quoteId);
    // A missing booking after a recorded BOOKED state is corruption, not proof
    // it was never created. Likewise, never silently replace a missing fence
    // audit with a new decision: retain the reference for investigation.
    if (row.status === "FENCED" || row.status === "BOOKED" && !current) throw new TransportRecoveryError("The original request needs operator investigation before another trip.", 503);
    const outcome = current ? "BOOKED" : "FENCED";
    // Audit and fence are one commit. No payment, driver, booking or intake
    // update is made by this operation, including when an existing trip wins.
    await db.transportRecoveryDecision.create({ data: { requestId, userId: row.userId, quoteId: row.quoteId, actorId: actor.actorId, reason, outcome } });
    const decided = await db.transportRecoveryRequest.update({ where: { id: requestId }, data: { status: outcome }, include: { decision: true } });
    return snapshot(db, row.userId, row.quoteId, decided);
  });
}
async function snapshotForDecision(db: Prisma.TransactionClient, userId: string, quoteId: string) {
  const booking = await db.booking.findUnique({ where: { id: `trip_${quoteId}` }, select: bookingSelect });
  return booking?.userId === userId && (booking.type === "RIDE" || booking.type === "DELIVERY") ? booking : null;
}
export async function readTransportRecoveryQueue(actor: TransportRecoveryOperator, cursor?: string, requestId?: string) {
  if (cursor !== undefined) transportRecoveryId(cursor, "Queue cursor");
  if (requestId !== undefined) transportRecoveryId(requestId, "Recovery request");
  return transaction(async db => {
    if (requestId !== undefined) {
      const row = await db.transportRecoveryRequest.findUnique({ where: { id: requestId }, include: { decision: true } });
      if (!row) { await assertCurrentOperator(db, actor); throw new TransportRecoveryError("Recovery request unavailable.", 404); }
      await lockTransportOriginal(db, row.quoteId);
      await assertCurrentOperator(db, actor);
      return snapshot(db, row.userId, row.quoteId);
    }
    await assertCurrentOperator(db, actor);
    const rows = await db.transportRecoveryRequest.findMany({ where: { status: "OPEN" }, orderBy: [{ requestedAt: "asc" }, { id: "asc" }], take: 26, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
    const selected = rows.slice(0, 25);
    const users = await db.user.findMany({ where: { id: { in: selected.map(row => row.userId) } }, select: { id: true, name: true } });
    return { items: selected.map(row => ({ id: row.id, quoteId: row.quoteId, requestedAt: row.requestedAt.toISOString(), customer: { name: users.find(user => user.id === row.userId)?.name ?? null } })), nextCursor: rows.length > 25 ? selected.at(-1)!.id : null, checkedAt: new Date().toISOString() };
  });
}
