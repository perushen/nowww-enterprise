import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { evaluateServiceIntake, normalizedServiceIntakeScopes, parseServiceIntakeMutation, parseServiceIntakeSnapshot, ServiceIntakeValidationError, SERVICE_INTAKE_SCOPES, type ServiceIntakeScope, type ServiceIntakeSnapshot, type ServiceIntakeMutation } from "@/lib/service-intake-policy";

export class ServiceIntakeError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}
type IntakeDb = Pick<Prisma.TransactionClient, "serviceIntakeControl" | "$queryRaw">;
const unavailable = "New requests are temporarily unavailable. Check existing requests or contact Support.";
async function safeIntakeOperation<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); }
  catch (error) {
    if (error instanceof ServiceIntakeError || error instanceof ServiceIntakeValidationError) throw error;
    throw new ServiceIntakeError(unavailable, 503);
  }
}
const controlSelect = { scope: true, accepting: true, revision: true } as const;
export async function assertServiceIntake(scopes: readonly ServiceIntakeScope[], db: IntakeDb = prisma) {
  const selected = normalizedServiceIntakeScopes(scopes);
  const rows = await safeIntakeOperation(() => db.serviceIntakeControl.findMany({ where: { scope: { in: selected } }, select: controlSelect }));
  const evaluation = evaluateServiceIntake(selected, rows);
  if (!evaluation.open) throw new ServiceIntakeError(evaluation.reason, evaluation.status === "PAUSED" ? 409 : 503);
  return evaluation;
}

/** Always GLOBAL first, then the shared fixed scope order. Locking is separate
 * from the admission assertion so a duplicate can recover an existing owned
 * commitment while paused. Missing rows cannot authorize a new commitment. */
export async function lockServiceIntake(scopes: readonly ServiceIntakeScope[], db: Pick<Prisma.TransactionClient, "$queryRaw">) {
  for (const scope of normalizedServiceIntakeScopes(scopes)) await safeIntakeOperation(() => db.$queryRaw`SELECT "scope" FROM "ServiceIntakeControl" WHERE "scope" = ${scope} FOR SHARE`);
}
export async function lockAndAssertServiceIntake(scopes: readonly ServiceIntakeScope[], db: IntakeDb) {
  await lockServiceIntake(scopes, db);
  return assertServiceIntake(scopes, db);
}

/** Authorized operator DTO only. Other callers use the fixed public evaluation. */
export async function readServiceIntakeSnapshot(db: Pick<Prisma.TransactionClient, "serviceIntakeControl" | "serviceIntakeDecision"> = prisma): Promise<ServiceIntakeSnapshot> {
  return safeIntakeOperation(async () => {
  const rows = await db.serviceIntakeControl.findMany({ where: { scope: { in: [...SERVICE_INTAKE_SCOPES] } }, select: controlSelect });
  if (evaluateServiceIntake(SERVICE_INTAKE_SCOPES, rows).status === "UNAVAILABLE") throw new ServiceIntakeError("Service intake settings need operator review before taking new requests.", 503);
  const controls = await Promise.all(SERVICE_INTAKE_SCOPES.map(async scope => {
    const row = rows.find(row => row.scope === scope)!;
    const decision = await db.serviceIntakeDecision.findFirst({ where: { scope, revision: row.revision }, orderBy: { revision: "desc" }, select: { id: true, actorId: true, reason: true, revision: true, previousAccepting: true, accepting: true, at: true } });
    return { scope, accepting: row.accepting, revision: row.revision, reviewStatus: decision ? "REVIEWED" as const : "UNREVIEWED" as const, latestDecision: decision ? { ...decision, at: decision.at.toISOString() } : null };
  }));
  try { return parseServiceIntakeSnapshot({ controls, checkedAt: new Date().toISOString() }); }
  catch { throw new ServiceIntakeError("Service intake settings need operator review before taking new requests.", 503); }
  });
}
export async function updateServiceIntake(actorId: string, input: ServiceIntakeMutation): Promise<ServiceIntakeSnapshot> {
  if (!actorId || actorId.length > 200) throw new ServiceIntakeError("Sign in with an identifiable operator account.", 403);
  const mutation = parseServiceIntakeMutation(input);
  return safeIntakeOperation(() => prisma.$transaction(async tx => {
    // Both GLOBAL updates and service updates obey the same lock order. A
    // service-specific resumption cannot override the GLOBAL control.
    if (mutation.scope !== "GLOBAL") await tx.$queryRaw`SELECT "scope" FROM "ServiceIntakeControl" WHERE "scope" = 'GLOBAL' FOR SHARE`;
    await tx.$queryRaw`SELECT "scope" FROM "ServiceIntakeControl" WHERE "scope" = ${mutation.scope} FOR UPDATE`;
    const row = await tx.serviceIntakeControl.findUnique({ where: { scope: mutation.scope }, select: controlSelect });
    if (!row || typeof row.accepting !== "boolean" || !Number.isSafeInteger(row.revision) || row.revision < 0) throw new ServiceIntakeError("Service intake settings need operator review before changing them.", 503);
    if (row.revision !== mutation.expectedRevision) throw new ServiceIntakeError("This intake decision changed. Refresh and review it before trying again.");
    const changed = await tx.serviceIntakeControl.updateMany({ where: { scope: mutation.scope, revision: mutation.expectedRevision }, data: { accepting: mutation.accepting, revision: { increment: 1 } } });
    if (changed.count !== 1) throw new ServiceIntakeError("This intake decision changed. Refresh before trying again.");
    await tx.serviceIntakeDecision.create({ data: { scope: mutation.scope, actorId, reason: mutation.reason, revision: row.revision + 1, previousAccepting: row.accepting, accepting: mutation.accepting } });
    return readServiceIntakeSnapshot(tx);
  }));
}

export async function readServiceIntakeMutation(req: Request) {
  const maximum = 16_384;
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maximum) throw new ServiceIntakeError("The intake decision is too large.", 413);
  const reader = req.body?.getReader();
  if (!reader) throw new ServiceIntakeError("Send an intake decision as a JSON object.", 400);
  const chunks: Uint8Array[] = []; let bytes = 0;
  while (true) {
    const chunk = await reader.read(); if (chunk.done) break;
    bytes += chunk.value.byteLength;
    if (bytes > maximum) { await reader.cancel(); throw new ServiceIntakeError("The intake decision is too large.", 413); }
    chunks.push(chunk.value);
  }
  let parsed: unknown;
  try { parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new ServiceIntakeError("Send a valid JSON intake decision.", 400); }
  return parseServiceIntakeMutation(parsed);
}
