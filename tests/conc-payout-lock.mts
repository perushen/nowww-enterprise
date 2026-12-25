import assert from "node:assert/strict";
import test from "node:test";
import { syntheticLivePayment } from "./support/verified-live-payment";

/**
 * Two payouts for the same party at the same instant, without a database.
 *
 * The defect this guards: each request read "ready to pay" before either had
 * written, so two operators (or one double submit under two bank references)
 * both passed the check and the merchant was recorded as paid twice. A
 * transfer and a manual EFT could do the same to each other.
 *
 * The fix holds a per-party Postgres advisory lock across a re-read of the
 * balance and the write. The fake client models the lock the way Postgres does:
 * `pg_try_advisory_xact_lock` on a key is refused while another transaction
 * holds it, and the lock is released when the transaction ends.
 */
Object.assign(process.env, {
  NODE_ENV: "test",
  ENTERPRISE_DEMO: "true",
  ADMIN_REQUIRE_AUTH: "true",
  PAYMENT_PROVIDER: "paystack",
  PAYSTACK_SECRET_KEY: "sk_live_conc_payout_lock",
  PAYSTACK_LIVE_ENABLED: "true",
  PAYSTACK_TRANSFERS_ENABLED: "true",
});
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

let payouts: Row[];
let ledger: Row[];
let recipients: Row[];
/** In order: lock taken/released, balance reads, payout writes. */
let trail: string[];
/** The key the most recent lock holder took, for tagging reads and writes in `trail`. */
let currentLockKey: string | null = null;
/** When set, balance reads wait here until `after` of them have arrived. */
let gate: { after: number; seen: number; open: () => void; opened: Promise<void> } | null;

function reset() {
  payouts = [];
  recipients = [];
  // R200 delivered and owed to the merchant; R200 owed to a General.
  ledger = [
    { account: "MERCHANT", vendorId: "ven1", amountCents: -20_000, currency: "zar", booking: syntheticLivePayment("completed-merchant",20000) },
    { account: "DRIVER", driverId: "drv1", amountCents: -20_000, currency: "zar", booking: syntheticLivePayment("completed-driver",20000) },
  ];
  trail = [];
  gate = null;
}

function holdBalanceReadsUntil(after: number) {
  let open: () => void = () => {};
  const opened = new Promise<void>((resolve) => { open = resolve; });
  gate = { after, seen: 0, open, opened };
}

const users = [{ id: "op", email: "ops@nowww.invalid", name: "Operator", phone: "+27820000001", role: "ADMIN", supabaseId: null }];

const db = {
  user: {
    findUnique: async ({ where }: { where: Row }) => users.find((u) => u.id === where.id || u.email === where.email) ?? null,
    findFirst: async () => null,
  },
  vendor: { findUnique: async ({ where }: { where: Row }) => (where.id === "ven1" ? { id: "ven1", businessName: "Corner Store" } : null) },
  driver: { findUnique: async ({ where }: { where: Row }) => (where.id === "drv1" ? { id: "drv1" } : null) },
  ledgerEntry: {
    findMany: async ({ where }: { where: Row }) => {
      trail.push(`read${currentLockKey ? " (locked)" : ""}`);
      const rows = ledger.filter((e) => e.account === where.account &&
        (!where.vendorId || e.vendorId === where.vendorId) && (!where.driverId || e.driverId === where.driverId));
      if (gate && gate.seen < gate.after) {
        gate.seen++;
        if (gate.seen === gate.after) gate.open();
        await gate.opened;
      }
      return rows;
    },
  },
  payout: {
    findMany: async ({ where = {} }: { where?: Row } = {}) =>
      payouts.filter((p) => (!where.status || p.status === where.status) &&
        (!where.vendorId || p.vendorId === where.vendorId) && (!where.driverId || p.driverId === where.driverId)),
    findFirst: async ({ where }: { where: Row }) =>
      payouts.find((p) => (!where.status || p.status === where.status) &&
        (!where.vendorId || p.vendorId === where.vendorId) && (!where.driverId || p.driverId === where.driverId)) ?? null,
    findUnique: async ({ where }: { where: Row }) => payouts.find((p) => p.reference === where.reference) ?? null,
    create: async ({ data }: { data: Row }) => {
      trail.push(`write${currentLockKey ? " (locked)" : ""}`);
      const row: Row = { id: `po${payouts.length + 1}`, createdAt: new Date(), status: "RECORDED", rail: "MANUAL", ...data };
      if (row.inFlightKey != null && payouts.some((p) => p.inFlightKey === row.inFlightKey)) {
        throw Object.assign(new Error("Unique constraint failed"), { code: "P2002", meta: { target: ["inFlightKey"] } });
      }
      payouts.push(row);
      return row;
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      let count = 0;
      for (const p of payouts) if (p.reference === where.reference && (!where.status || p.status === where.status)) { Object.assign(p, data); count++; }
      return { count };
    },
  },
  payoutRecipient: {
    findFirst: async ({ where }: { where: Row }) =>
      recipients.find((r) => (where.vendorId ? r.vendorId === where.vendorId : r.driverId === where.driverId)) ?? null,
  },
  // The shared rate limiter's store. Refusing here makes it fall back to its
  // in-process counter, which resetRateLimits clears.
  $queryRaw: async () => { throw new Error("no rate-limit table in this test"); },
};

/**
 * An interactive transaction that understands pg_try_advisory_xact_lock the way
 * Postgres does: it answers false while another open transaction holds the key,
 * and a key taken is held until the transaction's callback finishes.
 */
const held = new Set<string>();
async function $transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
  const mine: string[] = [];
  const tx = {
    ...db,
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join("?");
      if (!sql.includes("pg_try_advisory_xact_lock")) throw new Error(`unexpected SQL: ${sql}`);
      const key = String(values[0]);
      if (held.has(key)) return [{ locked: false }];
      held.add(key);
      mine.push(key);
      currentLockKey = key;
      trail.push(`lock ${key}`);
      return [{ locked: true }];
    },
  };
  try {
    return await fn(tx);
  } finally {
    for (const key of mine) {
      held.delete(key);
      trail.push(`unlock ${key}`);
      if (currentLockKey === key) currentLockKey = null;
    }
  }
}

Object.assign(globalThis, { prisma: { ...db, $transaction } });

let transfersSent = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url === "https://api.paystack.co/transfer") {
    transfersSent++;
    const body = JSON.parse(String(init?.body)) as Row;
    return new Response(JSON.stringify({ status: true, data: { transfer_code: `TRF_${transfersSent}`, reference: body.reference, status: "pending", amount: body.amount, currency: "ZAR" } }), { status: 200 });
  }
  return realFetch(input, init);
}) as typeof fetch;

const route = await import("../app/api/admin/payouts/route");
const { resetRateLimits } = await import("../lib/rate-limit");

const pay = (body: Row) =>
  route.POST(new Request("https://nowww.invalid/api/admin/payouts", {
    method: "POST",
    headers: { "content-type": "application/json", "x-nowww-user-id": "op" },
    body: JSON.stringify(body),
  }));
const manual = (reference: string, actor = "MERCHANT", id = "ven1") => pay({ actor, id, amountCents: 20_000, rail: "MANUAL", reference });
const transfer = (actor = "MERCHANT", id = "ven1") => pay({ actor, id, amountCents: 20_000, rail: "TRANSFER" });

test("two manual payouts under different references: one recorded, one refused", async () => {
  reset();
  resetRateLimits();
  // Both requests have read "R200 ready" before either writes -- the race.
  holdBalanceReadsUntil(2);
  const [a, b] = await Promise.all([manual("EFT-A"), manual("EFT-B")]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409]);
  assert.equal(payouts.length, 1, "the merchant is recorded as paid once");
  const refused = (await (a.status === 409 ? a : b).json()) as Row;
  assert.equal(refused.readyCents, 0, "and is told what is actually ready now");
});

test("the balance is re-read and the payout written while the party's lock is held", async () => {
  reset();
  resetRateLimits();
  assert.equal((await manual("EFT-1")).status, 201);
  const lock = trail.indexOf("lock payout:vendor:ven1");
  assert.ok(lock >= 0, `took the per-party advisory lock: ${trail.join(", ")}`);
  assert.ok(trail.slice(lock).includes("read (locked)"), "re-read under the lock");
  assert.ok(trail.slice(lock).includes("write (locked)"), "wrote under the lock");
  assert.ok(trail.indexOf("write (locked)") < trail.indexOf("unlock payout:vendor:ven1"), "and only then released it");
});

test("a manual EFT and a transfer for the same merchant cannot both go", async () => {
  reset();
  resetRateLimits();
  recipients = [{ id: "rcp1", vendorId: "ven1", recipientCode: "RCP_ven1", bankName: "Test", last4: "0000", accountName: "Corner Store" }];
  holdBalanceReadsUntil(2);
  const [a, b] = await Promise.all([transfer(), manual("EFT-X")]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409]);
  assert.equal(payouts.length, 1);
  assert.equal(transfersSent, a.status === 201 ? 1 : 0, "money is sent only by the request that won");
  assert.ok(trail.includes("write (locked)"), "the transfer's PENDING row is written under the lock too");
});

test("a General is covered by the same lock, under its own key", async () => {
  reset();
  resetRateLimits();
  holdBalanceReadsUntil(3);
  const results = await Promise.all([manual("D-1", "DRIVER", "drv1"), manual("D-2", "DRIVER", "drv1"), manual("D-3", "DRIVER", "drv1")]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409]);
  assert.equal(payouts.length, 1);
  assert.ok(trail.includes("lock payout:driver:drv1"));
});

test("different parties do not wait on each other's lock", async () => {
  reset();
  resetRateLimits();
  const [m, d] = await Promise.all([manual("M-1"), manual("D-1", "DRIVER", "drv1")]);
  assert.equal(m.status, 201);
  assert.equal(d.status, 201);
  assert.equal(payouts.length, 2);
});

test("two payouts that both fit are both recorded, and every lock is released", async () => {
  reset();
  resetRateLimits();
  ledger.push({ account: "MERCHANT", vendorId: "ven1", amountCents: -20_000, currency: "zar", booking: syntheticLivePayment("additional-merchant",20000) });
  // R400 ready: two R200 payouts at once both fit, so both go.
  holdBalanceReadsUntil(2);
  const [a, b] = await Promise.all([manual("EFT-1"), manual("EFT-2")]);
  assert.deepEqual([a.status, b.status], [201, 201]);
  assert.equal(payouts.length, 2);
  assert.equal(trail.filter((t) => t.startsWith("lock")).length, trail.filter((t) => t.startsWith("unlock")).length);
});
