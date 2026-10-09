import assert from "node:assert/strict";
import test from "node:test";
import type { Prisma } from "@prisma/client";

Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", ADMIN_REQUIRE_AUTH: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;
type Row = Record<string, unknown>;
type Subject = { id: string; userId: string; approvalStatus: string; approvalUpdatedAt: Date; status: string;
  user: { documents: Array<{ kind: string; uploadedAt: Date; storagePath: string }> } };
type Decision = { actor: string; actorId: string; operator: string; action: string; previousStatus: string; nextStatus: string;
  note: string | null; evidence: Array<{uploaded: boolean; uploadedAt: string | null}> };
let row: Subject, history: Decision[], failAudit: boolean, race: boolean, busyRace: boolean;
function reset(kind: string) {
  row = { id: "subject", userId: "subject-user", approvalStatus: "SUBMITTED", approvalUpdatedAt: new Date(), status: "ONLINE",
    user: { documents: (kind === "MERCHANT" ? ["cipc", "id", "bank"] : ["id", "license", "registration", "photo"])
      .map(kind => ({ kind, uploadedAt: new Date(), storagePath: "private/never-copy-this" })) } };
  history = []; failAudit = false; race = false; busyRace = false;
}
const model = {
  findUnique: async () => structuredClone(row),
  updateMany: async ({where, data}: {where: Pick<Subject,"approvalStatus" | "approvalUpdatedAt"> & {status?:string}; data: Partial<Subject>}) => {
    if (busyRace) { row.status = "BUSY"; busyRace = false; }
    if (where.status !== undefined && where.status !== row.status) return {count:0};
    if (race || where.approvalStatus !== row.approvalStatus || +where.approvalUpdatedAt !== +row.approvalUpdatedAt) return { count: 0 };
    Object.assign(row, data); return { count: 1 };
  },
};
const db = {
  vendor: model, driver: model,
  user: { findUnique: async ({where}: {where:{id:string}}) => ({ id: where.id, role: where.id === "operator" ? "ADMIN" : "USER", email: `${where.id}@example.invalid` }) },
  actorApprovalDecision: {
    create: async ({data}: {data:Decision}) => { if (failAudit) throw new Error("private note must not escape"); history.push(structuredClone(data)); return { id: String(history.length), ...data }; },
    findMany: async ({where}: {where:Pick<Decision,"actor" | "actorId">}) => history.filter(h => h.actor === where.actor && h.actorId === where.actorId),
  },
  notification: { create: async () => ({ id: "notification" }) },
};
const transaction = async <T,>(fn: (tx: Prisma.TransactionClient) => Promise<T>) => {
  const previous = structuredClone({row, history});
  try { return await fn(db as unknown as Prisma.TransactionClient); }
  catch(e) { ({row, history} = previous); throw e; }
};
Object.assign(globalThis, { prisma: {...db, $transaction: transaction} });
const route = await import("../app/api/admin/approvals/route");
const read = await import("../app/api/admin/approvals/history/route");
function req(kind: string, action: string, extra: Row = {}) {
  return new Request("https://nowww.invalid/api/admin/approvals", { method: "POST",
    headers: { "content-type": "application/json", "x-nowww-user-id": "operator" },
    body: JSON.stringify({ actor: kind, id: "subject", action, ...extra }),
  });
}
for (const kind of ["MERCHANT", "DRIVER"]) {
  test(`${kind}: approval, suspension and reinstatement preserve every operator decision`, async () => {
    reset(kind); row.user.documents = [];
    assert.equal((await route.POST(req(kind, "approve", { override: true, note: "Documents held securely offline" }))).status, 200);
    const original = structuredClone(history[0]);
    assert.equal((await route.POST(req(kind, "suspend", { note: "Investigate reported issue" }))).status, 200);
    assert.equal((await route.POST(req(kind, "reinstate", { override: true, note: "Offline documents rechecked by operator" }))).status, 200);
    assert.equal(history.length, 3); assert.deepEqual(history[0], original);
    assert.deepEqual(history.map(h => [h.previousStatus,h.nextStatus]), [["SUBMITTED","APPROVED"],["APPROVED","SUSPENDED"],["SUSPENDED","APPROVED"]]);
    assert.ok(history.every(h => h.actor === kind && h.actorId === "subject" && h.operator === "operator@example.invalid"));
    assert.match(String(original.note), /APPROVED WITHOUT DOCUMENTS/);
  });
  test(`${kind}: audit insertion failure rolls back approval and returns no private error`, async () => {
    reset(kind); failAudit = true;
    const res = await route.POST(req(kind,"approve"));
    assert.equal(res.status, 500); assert.equal(row.approvalStatus,"SUBMITTED"); assert.equal(history.length,0);
    assert.doesNotMatch(await res.text(), /private note/);
  });
  test(`${kind}: a lost decision race writes no historical success`, async () => {
    reset(kind); race = true;
    assert.equal((await route.POST(req(kind,"approve"))).status,409); assert.equal(history.length,0);
  });
  test(`${kind}: audit captures evidence checklist without document locations`, async () => {
    reset(kind);
    assert.equal((await route.POST(req(kind,"approve"))).status,200);
    assert.ok(history[0].evidence.every(e => e.uploaded ? typeof e.uploadedAt === "string" : e.uploadedAt === null));
    assert.doesNotMatch(JSON.stringify(history), /storagePath|private\/never/);
  });
}
test("a driver accepting a job during suspension is not overwritten to OFFLINE", async () => {
  reset("DRIVER"); row.approvalStatus = "APPROVED"; busyRace = true;
  assert.equal((await route.POST(req("DRIVER","suspend",{note:"Review reported issue"}))).status,409);
  assert.equal(row.status,"BUSY"); assert.equal(row.approvalStatus,"APPROVED"); assert.equal(history.length,0);
});
test("approval history is admin-only, filtered and never cached", async () => {
  reset("MERCHANT"); await route.POST(req("MERCHANT","approve"));
  const get = (actor: string, query = "actor=MERCHANT&id=subject") => new Request(`https://nowww.invalid/api/admin/approvals/history?${query}`, {headers:{"x-nowww-user-id":actor}});
  assert.equal((await read.GET(get("customer"))).status,401);
  assert.equal((await read.GET(get("operator","actor=BAD&id=subject"))).status,400);
  const res = await read.GET(get("operator")); assert.equal(res.status,200);
  assert.equal(res.headers.get("cache-control"),"private, no-store");
  assert.equal((await res.json()).history.length,1);
  assert.deepEqual((await (await read.GET(get("operator","actor=DRIVER&id=subject"))).json()).history,[]);
});
