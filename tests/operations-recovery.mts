import assert from "node:assert/strict";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import test from "node:test";

// Actual worker, route, pilot limits and constant-time cron guard. Only DB and
// dispatch I/O are synthetic; importing a money worker fails the bundle guard.
const root = fileURLToPath(new URL("..", import.meta.url));
const bundle = await build({
  stdin: { contents: 'export * from "./lib/operations-recovery.ts"; export * from "./app/api/cron/operations/route.ts";', resolveDir: root },
  bundle: true, write: false, platform: "node", format: "iife", globalName: "operationsService", logLevel: "silent",
  // Notifications use Next's after hook; load its actual package with Node so
  // compiled package internals keep their __dirname rather than being inlined.
  external: ["next/server"],
  define: { "process.env.CRON_SECRET": '"synthetic-operations-cron"', "process.env.DATABASE_URL": '"postgresql://localhost/isolated-fingerprint-only"' },
  plugins: [{ name: "operations-io-and-financial-boundary", setup(builder) {
    builder.onResolve({ filter: /paystack|stripe|ledger|rewards|payouts|\/recovery$|auth\/admin/ }, args => {
      throw new Error(`Operations must not import a financial or privileged-session worker: ${args.path}`);
    });
    builder.onResolve({ filter: /^@\/lib\/(prisma|dispatch-offers|driver-document-expiry-alerts)$/ }, args => ({ path: args.path, namespace: "synthetic" }));
    builder.onLoad({ filter: /.*/, namespace: "synthetic" }, args => ({ loader: "js", contents:
      args.path === "@/lib/prisma" ? "export const prisma = fixture.prisma;" :
      args.path === "@/lib/driver-document-expiry-alerts" ? "export const queueDriverDocumentExpiryAlerts = () => fixture.expiry();" :
        "export const expireLapsedOffers = () => fixture.expire(); export const openWave = (id, config) => fixture.wave(id, config);",
    }));
  } }],
});

type Result = { offersExpired: number; wavesOpened: number; paymentRecoveryDeferred: number; errors: string[] };
type Service = { runOperationsRecovery: () => Promise<Result>; GET: (request: Request) => Promise<Response>; POST: (request: Request) => Promise<Response> };
function fixture() {
  const state = {
    rows: [] as Array<{ id: string; dispatchOpenedAt: Date | null }>,
    expiryFails: false, expireFails: false, readFails: false, countFails: false, heartbeatFails: false,
    failedWaves: new Set<string>(), waveCalls: [] as string[], queries: [] as unknown[], receipts: [] as unknown[], expiredReads: 0,
    prisma: {} as Record<string, unknown>,
    expire: async () => { state.expiredReads++; if (state.expireFails) throw new Error("private@example.invalid synthetic-secret"); return 2; },
    expiry: async () => { if (state.expiryFails) throw new Error("synthetic-private-expiry"); return { driversChecked: 0, alertsEnsured: 0, batchLimit: 50, hasMore: false }; },
    wave: async (id: string) => { state.waveCalls.push(id); if (state.failedWaves.has(id)) throw new Error("private@example.invalid synthetic-secret"); return { offered: 1 }; },
  };
  // No cancellation, booking updates, refunds, transfers or reward tables exist
  // at this boundary: an accidental extra write cannot silently pass.
  state.prisma = {
    inventoryReservation: { findMany: async () => [] },
    booking: { count: async () => {
      if (state.countFails) throw new Error("private@example.invalid synthetic-secret");
      return state.rows.filter(row => row.dispatchOpenedAt && Date.now() - row.dispatchOpenedAt.getTime() > 600000).length;
    }, findMany: async (query: { where: { OR: Array<{ dispatchOpenedAt: null | { gte: Date } }> }; take: number }) => {
      state.queries.push(query);
      if (state.readFails) throw new Error("private@example.invalid synthetic-secret");
      const cutoff = query.where.OR[1].dispatchOpenedAt as { gte: Date };
      return structuredClone(state.rows.filter(row => row.dispatchOpenedAt === null || row.dispatchOpenedAt >= cutoff.gte).slice(0, query.take));
    } },
    opsHeartbeat: { upsert: async (receipt: unknown) => {
      if (state.heartbeatFails) throw new Error("private@example.invalid synthetic-secret");
      state.receipts.push(structuredClone(receipt));
    } },
  };
  const service = new Function("fixture", "require", `${bundle.outputFiles[0].text}\nreturn operationsService;`)(state, createRequireForCrypto) as Service;
  return { state, service };
}
// The bundled real cron guard uses Node crypto; no provider client is loaded.
import { createRequire } from "node:module";
const createRequireForCrypto = createRequire(import.meta.url);

test("operations preserves the paid ready delivery queue and defers exhausted bookings without money writes", async () => {
  const { state, service } = fixture();
  state.rows = [{ id: "synthetic-exhausted-private", dispatchOpenedAt: new Date(0) }, { id: "synthetic-ready", dispatchOpenedAt: null }];
  const result = await service.runOperationsRecovery();
  assert.deepEqual(result, { offersExpired: 2, wavesOpened: 1, paymentRecoveryDeferred: 1, documentExpiry: { driversChecked: 0, alertsEnsured: 0, batchLimit: 50, hasMore: false }, errors: [] });
  assert.deepEqual(state.waveCalls, ["synthetic-ready"]);
  const query = state.queries[0] as { where: { OR: unknown[] }; orderBy: unknown; take: number; select: unknown };
  assert.equal(query.take, 50); assert.deepEqual(query.orderBy, { createdAt: "asc" });
  assert.deepEqual(query.select, { id: true, dispatchOpenedAt: true });
  assert.equal(query.where.OR.length, 2);
  const receipt = state.receipts[0] as { where: unknown; create: { detail: unknown }; update: { detail: unknown } };
  assert.deepEqual(receipt.where, { name: "operations" }, "A nonfinancial run must not make financial recovery appear recent");
  assert.deepEqual(receipt.create.detail, result);
  assert.doesNotMatch(JSON.stringify(result) + JSON.stringify(receipt), /private|synthetic-ready|synthetic-secret|@/);
});

test("offer expiry and individual wave failures do not skip later dispatch or heartbeat steps", async () => {
  const { state, service } = fixture();
  state.expireFails = true;
  state.rows = ["failing-first", "works-later", "failing-last"].map(id => ({ id, dispatchOpenedAt: null }));
  state.failedWaves = new Set(["failing-first", "failing-last"]);
  const result = await service.runOperationsRecovery();
  assert.deepEqual(state.waveCalls, ["failing-first", "works-later", "failing-last"]);
  assert.equal(result.wavesOpened, 1);
  assert.deepEqual(result.errors, ["expire_offers", "dispatch_wave"]);
  assert.equal(state.receipts.length, 1);
  assert.doesNotMatch(JSON.stringify(result) + JSON.stringify(state.receipts), /private@example|synthetic-secret|failing-first/);
});

test("a failed dispatch read still attempts its heartbeat and errors expose only fixed step codes", async () => {
  const { state, service } = fixture();
  state.readFails = true; state.heartbeatFails = true;
  const result = await service.runOperationsRecovery();
  assert.equal(state.expiredReads, 1);
  assert.deepEqual(state.waveCalls, []);
  assert.deepEqual(result.errors, ["dispatch_read", "heartbeat"]);
  assert.doesNotMatch(JSON.stringify(result), /private|synthetic-secret|@/);
});

test("a full batch of financially deferred jobs cannot starve an eligible operational job", async () => {
  const { state, service } = fixture();
  state.rows = [...Array.from({ length: 60 }, (_, i) => ({ id: `expired-${i}`, dispatchOpenedAt: new Date(0) })), { id: "eligible-after-backlog", dispatchOpenedAt: null }];
  const result = await service.runOperationsRecovery();
  assert.equal(result.paymentRecoveryDeferred, 60);
  assert.equal(result.wavesOpened, 1);
  assert.deepEqual(state.waveCalls, ["eligible-after-backlog"]);
  assert.deepEqual(result.errors, []);
});

test("an unreadable deferred count cannot stop eligible dispatch or impersonate a clean run", async () => {
  const { state, service } = fixture(); state.countFails = true;
  state.rows = [{ id: "still-eligible", dispatchOpenedAt: null }];
  const result = await service.runOperationsRecovery();
  assert.deepEqual(state.waveCalls, ["still-eligible"]);
  assert.deepEqual(result.errors, ["dispatch_deferred"]);
});

test("anonymous, malformed and account-session requests cannot invoke operations on either HTTP verb", async () => {
  const { state, service } = fixture();
  for (const handler of [service.GET, service.POST]) {
    for (const value of [undefined, "Bearer synthetic-account-session", "synthetic-operations-cron"]) {
      const response = await handler(new Request("http://localhost/api/cron/operations", { headers: value ? { authorization: value } : {} }));
      assert.equal(response.status, 401);
      const payload = await response.json();
      assert.equal(payload.error, "Unauthorized");
      assert.doesNotMatch(JSON.stringify(payload), /synthetic-operations-cron|synthetic-account-session/);
    }
  }
  assert.equal(state.expiredReads, 0); assert.equal(state.queries.length, 0); assert.equal(state.receipts.length, 0);
});

test("authenticated operations returns a redacted summary and signals partial failure", async () => {
  const { state, service } = fixture();
  const request = () => new Request("http://localhost/api/cron/operations", { headers: { authorization: "Bearer synthetic-operations-cron" } });
  state.rows = [{ id: "private-booking", dispatchOpenedAt: new Date(0) }];
  const response = await service.GET(request());
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.paymentRecoveryDeferred, 1);
  assert.deepEqual(Object.keys(payload).sort(), ["documentExpiry", "durationMs", "errors", "offersExpired", "paymentRecoveryDeferred", "ranAt", "wavesOpened"]);
  assert.doesNotMatch(JSON.stringify(payload), /private|synthetic-operations-cron|@/);
  state.expireFails = true;
  const failed = await service.POST(request());
  assert.equal(failed.status, 207);
  assert.deepEqual((await failed.json()).errors, ["expire_offers"]);
});

 test("document expiry failure remains visible without skipping dispatch or heartbeat", async () => {
  const { state, service } = fixture();
  state.expiryFails = true;
  state.rows = [{ id: "eligible", dispatchOpenedAt: null }];
  const result = await service.runOperationsRecovery();
  assert.equal(result.wavesOpened, 1);
  assert.deepEqual(result.errors, ["document_expiry"]);
  assert.equal(state.receipts.length, 1);
  assert.doesNotMatch(JSON.stringify(result), /synthetic-private-expiry/);
});
