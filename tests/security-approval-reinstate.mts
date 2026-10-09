import assert from "node:assert/strict";
import test from "node:test";

// Isolated route regression. No provider, real actor or database is mutated.
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", ADMIN_REQUIRE_AUTH: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;
type Row = Record<string, unknown>;
let row: Row;
let writes = 0;
let race = false;
let writtenWhere: Row | undefined;
const reset = (kind: "MERCHANT" | "DRIVER", state = "SUSPENDED", docs = true) => {
  const kinds = kind === "MERCHANT" ? ["cipc", "id", "bank"] : ["id", "license", "registration", "photo"];
  row = { id: "applicant", userId: "applicant-user", businessName: "Fixture Store", status: "OFFLINE", approvalStatus: state, approvedById: "forged-old-approval", approvalUpdatedAt: new Date("2026-10-09T00:00:00Z"), user: { documents: docs ? kinds.map(kind => ({ kind, uploadedAt: new Date() })) : [] } };
  writes = 0; race = false; writtenWhere = undefined;
};
const actorModel = {
  findUnique: async () => structuredClone(row),
  update: async () => { throw new Error("Reinstatement must use a conditional write"); },
  updateMany: async ({ where, data }: { where: Row; data: Row }) => {
    writtenWhere = where;
    if (race) return { count: 0 };
    if (where.approvalStatus !== row.approvalStatus || String(where.approvalUpdatedAt) !== String(row.approvalUpdatedAt)) return { count: 0 };
    writes++; Object.assign(row, data); return { count: 1 };
  },
};
Object.assign(globalThis, { prisma: {
  user: { findUnique: async () => ({ id: "operator", role: "ADMIN", email: "ops@example.invalid", name: "Fixture operator", phone: "+27820000000" }) },
  driver: actorModel, vendor: actorModel,
  actorApprovalDecision: { create: async () => ({ id: "approval-history" }) },
  $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn((globalThis as unknown as { prisma: unknown }).prisma),
  notification: { create: async () => ({ id: "notification" }) },
  pushDevice: { findMany: async () => [] },
} });
const approvals = await import("../app/api/admin/approvals/route");
const req = (kind: string, extra: Row = {}) => new Request("https://nowww.invalid/api/admin/approvals", {
  method: "POST", headers: { "content-type": "application/json", "x-nowww-user-id": "operator" },
  body: JSON.stringify({ actor: kind, id: "applicant", action: "reinstate", ...extra }),
});
for (const kind of ["MERCHANT", "DRIVER"] as const) {
  test(`${kind}: forged historical approval cannot reinstate a nonsuspended account`, async () => {
    for (const state of ["SUBMITTED", "UNDER_REVIEW", "REJECTED", "APPROVED"]) {
      reset(kind, state, false);
      const res = await approvals.POST(req(kind, { override: true, note: "This claimed historical approval is not evidence" }));
      assert.equal(res.status, 409, state); assert.equal(writes, 0); assert.equal(row.approvalStatus, state);
    }
  });
  test(`${kind}: suspended without documents needs an explicit, meaningful override`, async () => {
    reset(kind, "SUSPENDED", false);
    assert.equal((await approvals.POST(req(kind))).status, 409);
    assert.equal((await approvals.POST(req(kind, { override: true, note: "ok" }))).status, 409);
    assert.equal(writes, 0);
    assert.equal((await approvals.POST(req(kind, { override: true, note: "Evidence held securely at the pilot office" }))).status, 200);
    assert.equal(row.approvalStatus, "APPROVED"); assert.match(String(row.approvalNote), /^APPROVED WITHOUT DOCUMENTS/);
  });
  test(`${kind}: genuine suspension with current uploads is restored conditionally`, async () => {
    reset(kind);
    assert.equal((await approvals.POST(req(kind))).status, 200);
    assert.equal(writes, 1); assert.equal(writtenWhere?.approvalStatus, "SUSPENDED");
    assert.equal(String(writtenWhere?.approvalUpdatedAt), String(new Date("2026-10-09T00:00:00Z")));
  });
  test(`${kind}: concurrent re-review cannot be overwritten by reinstatement`, async () => {
    reset(kind); race = true;
    assert.equal((await approvals.POST(req(kind))).status, 409); assert.equal(writes, 0);
  });
}
