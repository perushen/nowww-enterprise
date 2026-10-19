import assert from "node:assert/strict";
import { build } from "esbuild";
import test from "node:test";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
const bundle = await build({
  stdin: { contents: 'export * from "./lib/driver-document-expiry-alerts.ts";', resolveDir: root },
  bundle: true, write: false, platform: "node", format: "iife", globalName: "expiry", logLevel: "silent",
  plugins: [{ name: "isolated-expiry-io", setup(builder) {
    builder.onResolve({ filter: /^@\/lib\/(prisma|notifications)$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "js", contents: args.path.endsWith("prisma") ? 'export const prisma = fixture.prisma;' : 'export const createNotification = (input, tx) => fixture.notify(input, tx);' }));
  } }],
});
type Row = { id: string; userId: string; status: string; user: { name: string; documents: ReturnType<typeof doc>[] } };
function doc(id: string, expiry: string, overrides: Record<string, unknown> = {}) {
  return { id, kind: "license", uploadedAt: new Date("2026-10-01T00:00:00Z"), verifiedExpiryDate: new Date(`${expiry}T00:00:00Z`), declaredExpiryDate: null, expiryReviewedAt: new Date("2026-10-02T00:00:00Z"), expiryDecision: "VERIFIED", expiryReviewVersion: 1, ...overrides };
}
function driver(id: string, documents = [doc(`${id}-lic`, "2026-10-20"), doc(`${id}-reg`, "2027-01-01", { kind: "registration" })]): Row {
  return { id, userId: `user-${id}`, status: "OFFLINE", user: { name: "Synthetic General", documents } };
}
function fixture(rows: Row[]) {
  const state = { cursor: null as string | null, notifications: new Map<string, unknown>(), reads: [] as unknown[], failAt: 0, attempts: 0, locks: 0 };
  const tx = {
    $executeRaw: async () => { state.locks++; },
    driver: { findMany: async (query: { where: { approvalStatus: string; id?: { gt: string } }; orderBy: unknown; take: number; select: unknown }) => {
      state.reads.push(structuredClone(query));
      assert.equal(query.where.approvalStatus, "APPROVED");
      assert.deepEqual(query.orderBy, { id: "asc" });
      assert.equal("status" in query.where, false, "Offline approved drivers belong to the cohort");
      return structuredClone(rows.filter(row => !query.where.id || row.id > query.where.id.gt).slice(0, query.take));
    } },
    opsHeartbeat: {
      findUnique: async () => ({ detail: { afterDriverId: state.cursor } }),
      upsert: async (query: { update: { detail: { afterDriverId: string | null } } }) => { state.cursor = query.update.detail.afterDriverId; },
    },
  };
  const fixture = {
    prisma: { $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
      const before = { cursor: state.cursor, notifications: new Map(state.notifications) };
      try { return await work(tx); } catch (error) { state.cursor = before.cursor; state.notifications = before.notifications; throw error; }
    } },
    notify: async (input: { userId: string; idempotencyKey: string }, actualTx: unknown) => {
      assert.equal(actualTx, tx, "Outbox and cursor must use the same transaction");
      state.attempts++;
      if (state.attempts === state.failAt) throw new Error("synthetic outbox failure");
      state.notifications.set(`${input.userId}:${input.idempotencyKey}`, structuredClone(input));
      return { id: input.idempotencyKey };
    },
  };
  const service = new Function("fixture", `${bundle.outputFiles[0].text}\nreturn expiry;`)(fixture) as {
    queueDriverDocumentExpiryAlerts: (now: Date) => Promise<{ driversChecked: number; alertsEnsured: number; hasMore: boolean }>;
    readDriverDocumentExpiryOperations: (now: Date) => Promise<{ totalApproved: number; totalAttention: number; counts: Record<string, number>; items: Array<{ id: string; canReceiveNewJobs: boolean; pendingReplacement: boolean }>; truncated: boolean }>;
    driverDocumentReminderDays: () => number;
  };
  return { state, service };
}
const now = new Date("2026-10-18T12:00:00Z");

test("canonical review supersedes old adverse document; pending replacement cannot hide expired review", async () => {
  const expired = doc("old-expired", "2026-10-01");
  const replacement = doc("current-replacement", "2027-01-01", { uploadedAt: new Date("2026-10-15"), expiryReviewedAt: new Date("2026-10-16"), expiryReviewVersion: 2 });
  const pending = doc("pending-replacement", "2027-02-01", { uploadedAt: new Date("2026-10-17"), expiryReviewedAt: null, expiryDecision: null, verifiedExpiryDate: null, declaredExpiryDate: new Date("2027-02-01") });
  const a = driver("a", [expired, replacement, doc("a-reg", "2027-01-01", { kind: "registration" })]);
  const b = driver("b", [expired, pending, doc("b-reg", "2027-01-01", { kind: "registration" })]);
  const { state, service } = fixture([a, b]);
  const result = await service.queueDriverDocumentExpiryAlerts(now);
  assert.equal(result.alertsEnsured, 1);
  const payload = JSON.stringify([...state.notifications.values()]);
  assert.match(payload, /old-expired:1:expired/);
  assert.doesNotMatch(payload, /user-a|current-replacement|pending-replacement|2026-10-01/);
  const report = await service.readDriverDocumentExpiryOperations(now);
  assert.deepEqual(report.counts, { current: 1, expiring: 0, expired: 1, rejected: 0, unknown: 0 });
  assert.equal(report.items[0].id, "b"); assert.equal(report.items[0].pendingReplacement, true); assert.equal(report.items[0].canReceiveNewJobs, false);
});

test("reminders use canonical document/version/milestone and never duplicate daily inbox work", async () => {
  const { state, service } = fixture([driver("a")]);
  await service.queueDriverDocumentExpiryAlerts(now);
  await service.queueDriverDocumentExpiryAlerts(new Date("2026-10-19T12:00:00Z"));
  assert.equal(state.notifications.size, 1);
  assert.match([...state.notifications.keys()][0], /a-lic:1:expiring$/);
  await service.queueDriverDocumentExpiryAlerts(new Date("2026-10-21T12:00:00Z"));
  assert.equal(state.notifications.size, 2, "Expiry is a distinct one-off milestone");
  const payload = JSON.stringify([...state.notifications.values()]);
  assert.match(payload, /\/driver\/documents/); assert.doesNotMatch(payload, /license|registration|2026-10-20|Synthetic General|storage|reviewer/);
});

test("expiry uses South African date boundary and remains current through printed expiry date", async () => {
  const { state, service } = fixture([driver("a", [doc("lic", "2026-10-18"), doc("reg", "2027-01-01", { kind: "registration" })])]);
  await service.queueDriverDocumentExpiryAlerts(new Date("2026-10-18T21:59:59Z"));
  assert.match([...state.notifications.keys()][0], /:expiring$/);
  await service.queueDriverDocumentExpiryAlerts(new Date("2026-10-18T22:00:00Z"));
  assert.equal(state.notifications.size, 2);
  assert.match([...state.notifications.keys()][1], /:expired$/);
});

test("bounded rotation reaches drivers behind a full first page and full-cohort counts are not sampled", async () => {
  const rows = Array.from({ length: 253 }, (_, i) => driver(String(i).padStart(3, "0")));
  const { state, service } = fixture(rows);
  for (let i = 0; i < 6; i++) await service.queueDriverDocumentExpiryAlerts(now);
  assert.equal(state.notifications.size, 253); assert.equal(state.cursor, null);
  assert.equal(state.locks, 6);
  assert.ok((state.reads as Array<{ take: number }>).every(query => query.take === 51));
  const report = await service.readDriverDocumentExpiryOperations(now);
  assert.equal(report.totalApproved, 253); assert.equal(report.counts.expiring, 253); assert.equal(report.totalAttention, 253);
  assert.equal(report.items.length, 100); assert.equal(report.truncated, true);
});

test("outbox failure rolls back earlier reminders and cursor; retry reaches same driver without losing work", async () => {
  const rows = Array.from({ length: 55 }, (_, i) => driver(String(i).padStart(3, "0")));
  const { state, service } = fixture(rows);
  state.failAt = 2;
  await assert.rejects(() => service.queueDriverDocumentExpiryAlerts(now), /outbox failure/);
  assert.equal(state.cursor, null); assert.equal(state.notifications.size, 0);
  state.failAt = 0;
  const result = await service.queueDriverDocumentExpiryAlerts(now);
  assert.equal(result.driversChecked, 50); assert.equal(result.hasMore, true); assert.equal(state.notifications.size, 50); assert.equal(state.cursor, "049");
  await service.queueDriverDocumentExpiryAlerts(now);
  assert.equal(state.notifications.size, 55); assert.equal(state.cursor, null);
});

test("unknown legacy dates stay visible without fabricated expiry alerts and window bounds are deterministic", async () => {
  const { state, service } = fixture([driver("a", [])]);
  const result = await service.queueDriverDocumentExpiryAlerts(now);
  assert.equal(result.alertsEnsured, 0); assert.equal(state.notifications.size, 0);
  const report = await service.readDriverDocumentExpiryOperations(now);
  assert.equal(report.counts.unknown, 1);
  const previous = process.env.NOWWW_DRIVER_DOCUMENT_EXPIRY_REMINDER_DAYS;
  try {
    for (const [input, expected] of [["0", 0], ["90", 90], ["-1", 7], ["91", 7], ["1.5", 7], ["bad", 7]] as const) {
      process.env.NOWWW_DRIVER_DOCUMENT_EXPIRY_REMINDER_DAYS = input;
      assert.equal(service.driverDocumentReminderDays(), expected);
    }
  } finally { if (previous === undefined) delete process.env.NOWWW_DRIVER_DOCUMENT_EXPIRY_REMINDER_DAYS; else process.env.NOWWW_DRIVER_DOCUMENT_EXPIRY_REMINDER_DAYS = previous; }
});
