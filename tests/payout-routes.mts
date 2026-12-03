import assert from "node:assert/strict";
import test from "node:test";

/**
 * Paying a merchant or a General, through the routes an operator uses.
 *
 * Every assertion here is about one of three ways this goes wrong: the money
 * goes twice, the money goes somewhere it should not, or an account number ends
 * up written down. Isolated: no database, no provider, no network.
 */
Object.assign(process.env, {
  NODE_ENV: "test",
  ENTERPRISE_DEMO: "true",
  ADMIN_REQUIRE_AUTH: "true",
  PAYMENT_PROVIDER: "paystack",
  PAYSTACK_SECRET_KEY: "sk_test_payout_routes",
  PAYSTACK_TRANSFERS_ENABLED: "true",
});
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

const ACCOUNT_NUMBER = "62012345678";

let users: Row[];
let vendors: Row[];
let drivers: Row[];
let payouts: Row[];
let recipients: Row[];
let ledger: Row[];
/** Everything the provider was sent, so a leak or a scaled amount is visible. */
let sent: Array<{ path: string; body: Row | null }>;
let providerReply: (path: string, body: Row | null) => { status?: number; payload: unknown };

function reset() {
  users = [
    { id: "op", email: "ops@nowww.invalid", name: "Operator", phone: "+27820000001", role: "ADMIN", supabaseId: null },
    { id: "nosy", email: "nosy@test.invalid", name: "Nosy", phone: "+27820000002", role: "USER", supabaseId: null },
    { id: "shopowner", email: "shop@test.invalid", name: "Shop Owner", phone: "+27820000003", role: "VENDOR", supabaseId: null },
  ];
  vendors = [{ id: "ven1", userId: "shopowner", businessName: "Corner Store", approvalStatus: "APPROVED" }];
  drivers = [{ id: "drv1", userId: "shopowner", approvalStatus: "APPROVED" }];
  payouts = [];
  recipients = [];
  // R500 delivered and allocated to the merchant. Negative: owed out.
  ledger = [{ account: "MERCHANT", vendorId: "ven1", amountCents: -50_000, currency: "zar", booking: { status: "COMPLETED" } }];
  sent = [];
  providerReply = () => ({ payload: { status: true, data: {} } });
  resetRateLimits();
}

Object.assign(globalThis, {
  prisma: {
    // The payout route re-checks the balance under a per-party advisory lock
    // (lib/advisory-lock.ts). This stub is single-threaded, so the transaction
    // is the stub itself and the lock is always granted. The concurrency itself
    // is covered by tests/conc-payout-lock.mts and tests/conc-advisory-lock.mts.
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({ ...(globalThis as unknown as { prisma: object }).prisma, $queryRaw: async () => [{ locked: true }] }),
    user: {
      findUnique: async ({ where }: { where: Row }) =>
        users.find((u) => u.id === where.id || u.email === where.email) ?? null,
      findFirst: async ({ where }: { where: Row }) => users.find((u) => u.supabaseId === where.supabaseId) ?? null,
    },
    vendor: {
      findUnique: async ({ where }: { where: Row }) =>
        vendors.find((v) => (where.id !== undefined && v.id === where.id) || (where.userId !== undefined && v.userId === where.userId)) ?? null,
      findMany: async () => vendors,
    },
    driver: {
      findUnique: async ({ where }: { where: Row }) => drivers.find((d) => d.id === where.id) ?? null,
      findMany: async () => drivers,
    },
    ledgerEntry: {
      findMany: async ({ where }: { where: Row }) =>
        ledger.filter((e) => e.account === where.account && (!where.vendorId || e.vendorId === where.vendorId) && (!where.driverId || e.driverId === where.driverId)),
    },
    payout: {
      // `where` is genuinely absent when the route lists recent payouts, and a
      // stub that assumed it turned a 200 into a 500 that looked like a product
      // bug. Shaped like the real client instead.
      findMany: async ({ where = {} }: { where?: Row } = {}) =>
        payouts.filter((p) =>
          (!where.status || p.status === where.status) &&
          (!where.vendorId || p.vendorId === where.vendorId) &&
          (!where.driverId || p.driverId === where.driverId)),
      findFirst: async ({ where }: { where: Row }) =>
        payouts.find((p) =>
          (!where.status || p.status === where.status) &&
          (!where.vendorId || p.vendorId === where.vendorId) &&
          (!where.driverId || p.driverId === where.driverId)) ?? null,
      findUnique: async ({ where }: { where: Row }) => payouts.find((p) => p.reference === where.reference) ?? null,
      create: async ({ data }: { data: Row }) => {
        // Both columns have database defaults, which is why recordPayout sets
        // neither. A stub without them made a recorded manual EFT look
        // statusless and railless.
        const row: Row = { id: `po${payouts.length + 1}`, createdAt: new Date(), status: "RECORDED", rail: "MANUAL", ...data };
        // The unique index on inFlightKey, behaving as Postgres does: NULLs are
        // distinct, so any number of settled payouts coexist, and a second live
        // one for the same party is refused. Without this the stub would let a
        // race through that the real database stops, and the test guarding it
        // would pass against code that has no enforcement at all.
        if (row.inFlightKey != null && payouts.some((p) => p.inFlightKey === row.inFlightKey)) {
          throw Object.assign(new Error("Unique constraint failed"), {
            code: "P2002", meta: { target: ["inFlightKey"] },
          });
        }
        payouts.push(row);
        return row;
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        // `status` arrives either as a value or as `{ in: [...] }`, because
        // reversePayout matches RECORDED and PENDING. A stub that only
        // understood the scalar form silently matched nothing.
        const matches = (status: unknown) => {
          if (!where.status) return true;
          const wanted = where.status as { in?: unknown[] } | string;
          if (typeof wanted === "object" && Array.isArray(wanted.in)) return wanted.in.includes(status);
          return status === wanted;
        };
        let count = 0;
        for (const p of payouts) {
          if (p.reference === where.reference && matches(p.status)) {
            Object.assign(p, data); count++;
          }
        }
        return { count };
      },
      count: async ({ where }: { where: Row }) =>
        payouts.filter((p) => (!where.status || p.status === where.status) && (!where.vendorId || p.vendorId === where.vendorId)).length,
    },
    paymentEvent: { upsert: async ({ create }: { create: Row }) => create },
    payoutRecipient: {
      findFirst: async ({ where }: { where: Row }) =>
        recipients.find((r) => (where.vendorId ? r.vendorId === where.vendorId : r.driverId === where.driverId)) ?? null,
      upsert: async ({ where, update, create }: { where: Row; update: Row; create: Row }) => {
        const found = recipients.find((r) => (where.vendorId ? r.vendorId === where.vendorId : r.driverId === where.driverId));
        if (found) { Object.assign(found, update); return found; }
        const row = { id: `rcp${recipients.length + 1}`, updatedAt: new Date(), ...create };
        recipients.push(row);
        return row;
      },
    },
  },
});

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith("https://api.paystack.co")) {
    const path = url.slice("https://api.paystack.co".length);
    const body = init?.body ? (JSON.parse(String(init.body)) as Row) : null;
    sent.push({ path, body });
    const answer = providerReply(path, body);
    // Legacy fixtures used "r" as a placeholder. A provider echoes the exact
    // reference we sent; explicit foreign references remain unchanged for tests.
    const data = (answer.payload as { data?: Row })?.data;
    if (data?.reference === "r" && path.startsWith("/transfer")) {
      data.reference = body?.reference ?? payouts.find(row => row.transferCode === body?.transfer_code)?.reference ?? (path.startsWith("/transfer/verify/") ? decodeURIComponent(path.slice("/transfer/verify/".length)) : undefined);
    }
    return new Response(JSON.stringify(answer.payload), {
      status: answer.status ?? 200, headers: { "content-type": "application/json" },
    });
  }
  return realFetch(input, init);
}) as typeof fetch;

const route = await import("../app/api/admin/payouts/route");
const recipientsRoute = await import("../app/api/admin/payouts/recipients/route");
const banksRoute = await import("../app/api/admin/payouts/banks/route");
const { resetRateLimits } = await import("../lib/rate-limit");
reset();

const asOperator = { "content-type": "application/json", "x-nowww-user-id": "op" };

const get = (path: string, who = "op") =>
  new Request(`https://nowww.invalid${path}`, { headers: who ? { "x-nowww-user-id": who } : {} });

const post = (path: string, body: unknown, who = "op") =>
  new Request(`https://nowww.invalid${path}`, {
    method: "POST",
    headers: who ? { ...asOperator, "x-nowww-user-id": who } : { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const json = async (res: Response) => (await res.json()) as Record<string, never>;

test("nobody but an operator can see or send a payout", async () => {
  reset();
  for (const who of ["", "nosy", "shopowner"]) {
    assert.ok([401, 403].includes((await route.GET(get("/api/admin/payouts", who))).status), `GET ${who}`);
    const res = await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 100, rail: "MANUAL", reference: "x" }, who));
    assert.ok([401, 403].includes(res.status), `POST ${who}: ${res.status}`);
  }
  assert.equal(payouts.length, 0, "nothing may be written");
});

test("the queue shows what is owed and what is ready", async () => {
  reset();
  const body = await json(await route.GET(get("/api/admin/payouts")));
  const parties = body.parties as unknown as Array<{ actor: string; id: string; balance: Row; account: Row | null }>;
  const merchant = parties.find((p) => p.id === "ven1")!;
  assert.equal(merchant.balance.owedCents, 50_000);
  assert.equal(merchant.balance.readyCents, 50_000);
  assert.equal(merchant.balance.inFlightCents, 0);
  assert.equal(merchant.account, null, "no bank details yet");
  assert.equal(body.transfersAvailable as unknown as boolean, true);
});

test("a manual EFT is recorded against its bank reference and needs one", async () => {
  reset();
  const noReference = await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 50_000, rail: "MANUAL" }));
  assert.equal(noReference.status, 400);
  assert.equal(payouts.length, 0);

  const res = await route.POST(post("/api/admin/payouts", {
    actor: "MERCHANT", id: "ven1", amountCents: 50_000, rail: "MANUAL", reference: "FNB-88213", note: "Weekly run",
  }));
  assert.equal(res.status, 201);
  assert.equal(payouts.length, 1);
  assert.equal(payouts[0].status, "RECORDED");
  assert.equal(payouts[0].rail, "MANUAL");
  assert.equal(payouts[0].recordedById, "ops@nowww.invalid", "a payout is attributable");
});

test("more than is ready is refused, whatever the screen showed", async () => {
  reset();
  // An order still in progress is allocated but not deliverable money.
  ledger.push({ account: "MERCHANT", vendorId: "ven1", amountCents: -20_000, currency: "zar", booking: { status: "PENDING" } });
  const res = await route.POST(post("/api/admin/payouts", {
    actor: "MERCHANT", id: "ven1", amountCents: 70_000, rail: "MANUAL", reference: "FNB-1",
  }));
  assert.equal(res.status, 409);
  const body = await json(res);
  assert.equal(body.readyCents as unknown as number, 50_000);
  assert.equal(body.unsettledCents as unknown as number, 20_000);
  assert.equal(payouts.length, 0, "nothing may be recorded");
});

test("a transfer with no bank details on file is refused before the provider", async () => {
  reset();
  const res = await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));
  assert.equal(res.status, 409);
  assert.match((await json(res)).error as unknown as string, /bank letter/i);
  assert.equal(sent.length, 0);
  assert.equal(payouts.length, 0);
});

/** Register a bank account the way an operator would, off the letter. */
async function registerAccount() {
  providerReply = () => ({
    payload: {
      status: true,
      data: {
        recipient_code: "RCP_live", currency: "ZAR",
        details: { account_number: ACCOUNT_NUMBER, account_name: "CORNER STORE PTY LTD", bank_name: "FNB" },
      },
    },
  });
  const res = await recipientsRoute.POST(post("/api/admin/payouts/recipients", {
    actor: "MERCHANT", id: "ven1", accountNumber: "6201 2345 678", bankCode: "250655", name: "Corner Store",
  }));
  sent = [];
  return res;
}

test("registering an account keeps the code and four digits, never the number", async () => {
  reset();
  const res = await registerAccount();
  assert.equal(res.status, 201);
  const stored = recipients[0];
  assert.equal(stored.recipientCode, "RCP_live");
  assert.equal(stored.last4, "5678");
  // The database row must not hold the number, under any key.
  assert.ok(!JSON.stringify(stored).includes(ACCOUNT_NUMBER), `stored: ${JSON.stringify(stored)}`);
});

test("and the response gives the operator the bank's own spelling to check", async () => {
  reset();
  const res = await registerAccount();
  const body = await json(res);
  // The one moment when "the letter says one company, the account is another" is
  // visible. It must not be the operator's own typing echoed back.
  assert.match(body.confirm as unknown as string, /CORNER STORE PTY LTD/);
  assert.ok(!JSON.stringify(body).includes(ACCOUNT_NUMBER), "the number must not be echoed back");
});

test("a provider refusal does not put the account number in the message", async () => {
  reset();
  providerReply = () => ({ status: 400, payload: { status: false, message: `Invalid account ${ACCOUNT_NUMBER}` } });
  const res = await recipientsRoute.POST(post("/api/admin/payouts/recipients", {
    actor: "MERCHANT", id: "ven1", accountNumber: ACCOUNT_NUMBER, bankCode: "250655", name: "Corner Store",
  }));
  assert.equal(res.status, 502);
  const text = await res.text();
  assert.ok(!text.includes(ACCOUNT_NUMBER), `leaked: ${text}`);
  assert.equal(recipients.length, 0);
});

test("obvious nonsense is refused without troubling the provider", async () => {
  reset();
  for (const bad of [
    { accountNumber: "12", bankCode: "250655", name: "Store" },
    { accountNumber: "abcdefghij", bankCode: "250655", name: "Store" },
    { accountNumber: ACCOUNT_NUMBER, bankCode: "", name: "Store" },
    { accountNumber: ACCOUNT_NUMBER, bankCode: "250655", name: "" },
  ]) {
    const res = await recipientsRoute.POST(post("/api/admin/payouts/recipients", { actor: "MERCHANT", id: "ven1", ...bad }));
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
  assert.equal(sent.length, 0);
});

test("a transfer writes the row first, then sends the exact cents", async () => {
  reset();
  await registerAccount();
  providerReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_1", reference: "r", status: "pending", amount: 50_000, currency: "ZAR" } } });
  const res = await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 50_000, rail: "TRANSFER" }));
  assert.equal(res.status, 201);
  assert.equal(payouts.length, 1);
  assert.equal(payouts[0].status, "PENDING", "not paid until the provider says so");
  assert.equal(payouts[0].rail, "PAYSTACK_TRANSFER");
  // R500,00 is 50000 cents. Not 5000000.
  assert.equal(sent[0].body?.amount, 50_000);
  // The reference we generated, which is the idempotency key on both sides.
  assert.equal(sent[0].body?.reference, payouts[0].reference);
});

test("a second transfer while one is in flight is refused", async () => {
  reset();
  await registerAccount();
  providerReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_1", reference: "r", status: "pending", amount: 10_000, currency: "ZAR" } } });
  assert.equal((await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }))).status, 201);
  sent = [];
  const second = await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));
  assert.equal(second.status, 409);
  assert.match((await json(second)).error as unknown as string, /already in progress/i);
  assert.equal(sent.length, 0, "the provider must not be asked a second time");
  assert.equal(payouts.length, 1);
});

test("money already in flight is not available to send again", async () => {
  reset();
  await registerAccount();
  providerReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_1", reference: "r", status: "pending", amount: 30_000, currency: "ZAR" } } });
  await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 30_000, rail: "TRANSFER" }));
  const body = await json(await route.GET(get("/api/admin/payouts")));
  const merchant = (body.parties as unknown as Array<{ id: string; balance: Row }>).find((p) => p.id === "ven1")!;
  assert.equal(merchant.balance.inFlightCents, 30_000);
  assert.equal(merchant.balance.paidCents, 0, "in flight is not paid");
  assert.equal(merchant.balance.readyCents, 20_000, "and is not payable again");
});

test("a provider that refuses leaves nothing in flight blocking the next attempt", async () => {
  reset();
  await registerAccount();
  providerReply = () => ({ status: 400, payload: { status: false, message: "Insufficient balance" } });
  const res = await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));
  assert.equal(res.status, 502);
  assert.equal(payouts.length, 1);
  assert.equal(payouts[0].status, "REVERSED", "a transfer that never happened must not sit pending");

  // And the merchant can be paid again straight away.
  providerReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_2", reference: "r", status: "pending", amount: 10_000, currency: "ZAR" } } });
  assert.equal((await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }))).status, 201);
});

test("waiting for a provider one-time pin is said out loud", async () => {
  reset();
  await registerAccount();
  providerReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_otp", reference: "r", status: "otp", amount: 10_000, currency: "ZAR" } } });
  const body = await json(await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" })));
  assert.equal(body.needsProviderOtp as unknown as boolean, true);
  assert.equal(payouts[0].status, "PENDING", "it has not failed, so it must not be written off");
});

test("a provider that reports immediate failure records it as reversed, not paid", async () => {
  reset();
  await registerAccount();
  providerReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_f", reference: "r", status: "failed", amount: 10_000, currency: "ZAR" } } });
  await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));
  assert.equal(payouts[0].status, "REVERSED");
});

test("with transfers switched off, only recording is offered and nothing is sent", async () => {
  reset();
  const was = process.env.PAYSTACK_TRANSFERS_ENABLED;
  delete process.env.PAYSTACK_TRANSFERS_ENABLED;
  try {
    const listed = await json(await route.GET(get("/api/admin/payouts")));
    assert.equal(listed.transfersAvailable as unknown as boolean, false);

    const transfer = await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));
    assert.equal(transfer.status, 503);
    assert.match((await json(transfer)).error as unknown as string, /Record the EFT/i);

    const register = await recipientsRoute.POST(post("/api/admin/payouts/recipients", {
      actor: "MERCHANT", id: "ven1", accountNumber: ACCOUNT_NUMBER, bankCode: "250655", name: "Store",
    }));
    assert.equal(register.status, 503);

    const banks = await json(await banksRoute.GET(get("/api/admin/payouts/banks")));
    assert.deepEqual(banks.banks as unknown as unknown[], []);

    assert.equal(sent.length, 0, "the provider must not be reachable at all");
    // Recording still works. This is the floor, not a degraded mode.
    assert.equal((await route.POST(post("/api/admin/payouts", {
      actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "MANUAL", reference: "FNB-9",
    }))).status, 201);
  } finally {
    process.env.PAYSTACK_TRANSFERS_ENABLED = was;
  }
});

test("a nonsense rail, actor, amount or party is refused", async () => {
  reset();
  const cases: Array<[Row, number]> = [
    [{ actor: "PIRATE", id: "ven1", amountCents: 100, rail: "MANUAL", reference: "x" }, 400],
    [{ actor: "MERCHANT", id: "", amountCents: 100, rail: "MANUAL", reference: "x" }, 400],
    [{ actor: "MERCHANT", id: "ven1", amountCents: 0, rail: "MANUAL", reference: "x" }, 400],
    [{ actor: "MERCHANT", id: "ven1", amountCents: 10.5, rail: "MANUAL", reference: "x" }, 400],
    [{ actor: "MERCHANT", id: "ven1", amountCents: -100, rail: "MANUAL", reference: "x" }, 400],
    [{ actor: "MERCHANT", id: "nope", amountCents: 100, rail: "MANUAL", reference: "x" }, 404],
    [{ actor: "MERCHANT", id: "ven1", amountCents: 100, rail: "CARRIER PIGEON", reference: "x" }, 400],
  ];
  for (const [body, status] of cases) {
    assert.equal((await route.POST(post("/api/admin/payouts", body))).status, status, JSON.stringify(body));
  }
  assert.equal(payouts.length, 0);
});

test("a malformed body is a 400, not a 500", async () => {
  reset();
  const res = await route.POST(new Request("https://nowww.invalid/api/admin/payouts", {
    method: "POST", headers: asOperator, body: "not json",
  }));
  assert.equal(res.status, 400);
});

test("the queue names which variable is missing, not just that transfers are off", async () => {
  reset();
  // Four variables decide this, and a deployment with three set behaves exactly
  // like one with none. "false" alone sends somebody to re-read a dashboard they
  // have already read.
  type Config = { ready: boolean; mode: string; missing: string[]; hint: string | null };
  const configuration = async (): Promise<Config> =>
    (await json(await route.GET(get("/api/admin/payouts")))).transferConfiguration as unknown as Config;

  const was = { ...process.env };
  try {
    delete process.env.PAYSTACK_TRANSFERS_ENABLED;
    let config = await configuration();
    assert.equal(config.ready, false);
    assert.ok(config.missing.some((m) => /PAYSTACK_TRANSFERS_ENABLED/.test(m)), config.missing.join("; "));
    // The step people skip.
    assert.match(String(config.hint), /redeploy/i);

    process.env.PAYSTACK_TRANSFERS_ENABLED = "true";
    delete process.env.PAYSTACK_SECRET_KEY;
    config = await configuration();
    assert.ok(config.missing.some((m) => /PAYSTACK_SECRET_KEY/.test(m)), config.missing.join("; "));

    process.env.PAYSTACK_SECRET_KEY = "sk_live_pretend";
    config = await configuration();
    assert.equal(config.mode, "live");
    assert.ok(config.missing.some((m) => /PAYSTACK_LIVE_ENABLED/.test(m)), config.missing.join("; "));

    process.env.PAYSTACK_SECRET_KEY = "sk_test_payout_routes";
    config = await configuration();
    assert.equal(config.ready, true);
    assert.deepEqual(config.missing, []);
    assert.equal(config.hint, null);
  } finally {
    Object.assign(process.env, was);
  }
});

test("no variable's value is ever returned, only whether it is set", async () => {
  reset();
  const body = await (await route.GET(get("/api/admin/payouts"))).text();
  assert.ok(!body.includes("sk_test_payout_routes"), "a key value reached the response");
});

/** Release a held transfer the way the screen does. */
const finalizeRoute = await import("../app/api/admin/payouts/finalize/route");

test("a transfer held for a pin keeps the provider's handle", async () => {
  reset();
  await registerAccount();
  providerReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_held", reference: "r", status: "otp", amount: 10_000, currency: "ZAR" } } });
  await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));
  // Stored even though the transfer has not settled. Without it the payment is
  // unreconcilable in the provider's dashboard and impossible to finish.
  assert.equal(payouts[0].transferCode, "TRF_held");
  assert.equal(payouts[0].status, "PENDING");
});

test("a pin releases the payment and only then is it paid", async () => {
  reset();
  await registerAccount();
  providerReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_held", reference: "r", status: "otp", amount: 10_000, currency: "ZAR" } } });
  await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));
  const reference = String(payouts[0].reference);

  providerReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_held", reference, status: "success", amount: 10_000, currency: "ZAR" } } });
  const res = await finalizeRoute.POST(post("/api/admin/payouts/finalize", { reference, otp: "123456" }));
  assert.equal(res.status, 200);
  assert.equal(payouts[0].status, "RECORDED");
});

test("a refused pin leaves the money unsent and unpaid, not written off", async () => {
  reset();
  await registerAccount();
  providerReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_held", reference: "r", status: "otp", amount: 10_000, currency: "ZAR" } } });
  await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));
  const reference = String(payouts[0].reference);

  providerReply = () => ({ status: 400, payload: { status: false, message: "Invalid OTP" } });
  const res = await finalizeRoute.POST(post("/api/admin/payouts/finalize", { reference, otp: "000000" }));
  assert.equal(res.status, 502);
  // Writing it off would let the same money be sent again; marking it paid would
  // lose it. It stays pending.
  assert.equal(payouts[0].status, "PENDING");
});

test("a pin cannot be tried against a payment that is already settled", async () => {
  reset();
  await registerAccount();
  providerReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_1", reference: "r", status: "success", amount: 10_000, currency: "ZAR" } } });
  await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));
  const reference = String(payouts[0].reference);
  assert.equal(payouts[0].status, "RECORDED");

  sent = [];
  const res = await finalizeRoute.POST(post("/api/admin/payouts/finalize", { reference, otp: "123456" }));
  assert.equal(res.status, 409);
  assert.equal(sent.length, 0, "the provider must not be asked about a settled payment");
});

test("the pin endpoint is behind the admin guard and refuses a non-pin", async () => {
  reset();
  for (const who of ["", "nosy"]) {
    assert.ok([401, 403].includes((await finalizeRoute.POST(post("/api/admin/payouts/finalize", { reference: "x", otp: "123456" }, who))).status));
  }
  assert.equal((await finalizeRoute.POST(post("/api/admin/payouts/finalize", { reference: "nope", otp: "123456" }))).status, 404);
});

test("the pin is never echoed back", async () => {
  reset();
  await registerAccount();
  providerReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_held", reference: "r", status: "otp", amount: 10_000, currency: "ZAR" } } });
  await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));
  const reference = String(payouts[0].reference);
  providerReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_held", reference, status: "success", amount: 10_000, currency: "ZAR" } } });
  const text = await (await finalizeRoute.POST(post("/api/admin/payouts/finalize", { reference, otp: "987654" }))).text();
  assert.ok(!text.includes("987654"), `the pin reached the response: ${text}`);
  // Nor is it kept on the row.
  assert.ok(!JSON.stringify(payouts[0]).includes("987654"));
});

const reverseRoute = await import("../app/api/admin/payouts/reverse/route");

test("a stuck payment can be released, but only with a reason", async () => {
  reset();
  await registerAccount();
  providerReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_lost", reference: "r", status: "pending", amount: 10_000, currency: "ZAR" } } });
  await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));
  const reference = String(payouts[0].reference);

  // No reason, and a reason too short to be one.
  for (const reason of [undefined, "", "lost"]) {
    const res = await reverseRoute.POST(post("/api/admin/payouts/reverse", { reference, reason }));
    assert.equal(res.status, 400, String(reason));
    assert.equal(payouts[0].status, "PENDING");
  }

  const res = await reverseRoute.POST(post("/api/admin/payouts/reverse", {
    reference, reason: "Paystack dashboard has no record of this transfer",
  }));
  assert.equal(res.status, 200);
  assert.equal(payouts[0].status, "REVERSED");
  // Who released it and why, because this is the one action that makes money
  // payable again on nothing but an assertion.
  assert.match(String(payouts[0].note), /ops@nowww\.invalid/);
  assert.match(String(payouts[0].note), /no record/);
});

test("releasing a stuck payment makes the money payable again", async () => {
  reset();
  await registerAccount();
  providerReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_lost", reference: "r", status: "pending", amount: 30_000, currency: "ZAR" } } });
  await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 30_000, rail: "TRANSFER" }));
  const reference = String(payouts[0].reference);

  let body = await json(await route.GET(get("/api/admin/payouts")));
  let merchant = (body.parties as unknown as Array<{ id: string; balance: Row }>).find((p) => p.id === "ven1")!;
  assert.equal(merchant.balance.readyCents, 20_000, "frozen while it is moving");

  await reverseRoute.POST(post("/api/admin/payouts/reverse", { reference, reason: "Never reached the provider" }));
  body = await json(await route.GET(get("/api/admin/payouts")));
  merchant = (body.parties as unknown as Array<{ id: string; balance: Row }>).find((p) => p.id === "ven1")!;
  assert.equal(merchant.balance.readyCents, 50_000, "released");
  assert.equal(merchant.balance.paidCents, 0, "and never counted as paid");
});

test("releasing twice is inert, and a stranger cannot release at all", async () => {
  reset();
  await registerAccount();
  providerReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_lost", reference: "r", status: "pending", amount: 10_000, currency: "ZAR" } } });
  await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));
  const reference = String(payouts[0].reference);
  const reason = "Confirmed with the bank that nothing left";

  assert.equal((await reverseRoute.POST(post("/api/admin/payouts/reverse", { reference, reason }))).status, 200);
  const second = await reverseRoute.POST(post("/api/admin/payouts/reverse", { reference, reason }));
  assert.equal(second.status, 200);
  assert.equal((await json(second)).alreadyReversed as unknown as boolean, true);

  for (const who of ["", "nosy", "shopowner"]) {
    const res = await reverseRoute.POST(post("/api/admin/payouts/reverse", { reference, reason }, who));
    assert.ok([401, 403].includes(res.status), `${who}: ${res.status}`);
  }
});

/**
 * An initiation that fails WITHOUT saying whether the money moved.
 *
 * A 15-second timeout and a 502 arrive looking exactly like a refusal. Before
 * this, all three reversed the row -- which freed the balance, released the
 * one-at-a-time guard, and let the retry go out under a fresh reference that
 * the provider's de-duplication had never seen. Two transfers, one record.
 */
function withRecipient() {
  recipients.push({
    id: "rcp1", vendorId: "ven1", driverId: null, recipientCode: "RCP_x",
    bankName: "FNB", last4: "5678", accountName: "Corner Store", currency: "zar",
  });
}

/** Answer /transfer one way and /transfer/verify/... another. */
function providerSplit(
  onInitiate: { status?: number; payload: unknown },
  onVerify: { status?: number; payload: unknown },
) {
  providerReply = (path) => (path.startsWith("/transfer/verify/") ? onVerify : onInitiate);
}

test("a transfer the provider DID accept is not reversed when the reply is lost", async () => {
  reset();
  withRecipient();
  providerSplit(
    { status: 502, payload: { status: false, message: "Bad gateway" } },
    { payload: { status: true, data: { transfer_code: "TRF_sent", reference: "r", status: "pending", amount: 10_000, currency: "ZAR" } } },
  );

  const res = await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));
  assert.equal(res.status, 201, "the transfer exists at the provider, so this succeeded");
  const body = await json(res);
  assert.equal(body.recoveredAfterFailedResponse as unknown as boolean, true);
  assert.equal(payouts.length, 1);
  assert.equal(payouts[0].status, "PENDING", "not reversed: the money is moving");
  assert.equal(payouts[0].transferCode, "TRF_sent", "and the code is kept so it can be reconciled");
});

test("and the money it holds is NOT offered for payment a second time", async () => {
  reset();
  withRecipient();
  providerSplit(
    { status: 502, payload: { status: false, message: "Bad gateway" } },
    { payload: { status: true, data: { transfer_code: "TRF_sent", reference: "r", status: "pending", amount: 50_000, currency: "ZAR" } } },
  );
  await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 50_000, rail: "TRANSFER" }));

  // This is the double payment, tested directly: the operator, seeing an error,
  // presses Pay again.
  const again = await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 50_000, rail: "TRANSFER" }));
  assert.equal(again.status, 409, "R500 is in flight; there is nothing ready");
  assert.equal(payouts.length, 1, "exactly one payout row");
  assert.equal(sent.filter((s) => s.path === "/transfer").length, 1, "and exactly one transfer was attempted");

  const balance = await json(await route.GET(get("/api/admin/payouts")));
  const merchant = (balance.parties as unknown as Array<{ id: string; balance: Row }>).find((p) => p.id === "ven1")!;
  assert.equal(merchant.balance.readyCents, 0, "nothing is ready while it is moving");
  assert.equal(merchant.balance.inFlightCents, 50_000);
});

test("when the provider cannot be asked either, the row is held rather than freed", async () => {
  reset();
  withRecipient();
  providerSplit(
    { status: 502, payload: { status: false, message: "Bad gateway" } },
    { status: 503, payload: { status: false, message: "Service unavailable" } },
  );

  const res = await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));
  assert.equal(res.status, 502);
  const body = await json(res);
  assert.equal(body.unresolved as unknown as boolean, true, "said plainly, not reported as a clean failure");
  assert.ok(String(body.error).includes("Do not retry"), body.error);
  assert.equal(payouts[0].status, "PENDING", "held: sending again could be sending twice");

  const again = await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));
  assert.equal(again.status, 409, "and the guard still holds");
  assert.equal(sent.filter((s) => s.path === "/transfer").length, 1);
});

test("a flat refusal is still reversed, and does not cost an extra provider call", async () => {
  reset();
  withRecipient();
  // A 4xx is the provider refusing the request. Nothing was created, so there
  // is nothing to ask about and the balance is freed immediately.
  providerSplit(
    { status: 400, payload: { status: false, message: "Insufficient balance" } },
    { payload: { status: true, data: { transfer_code: "TRF_ghost", reference: "r", status: "success", amount: 10_000, currency: "ZAR" } } },
  );

  const res = await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));
  assert.equal(res.status, 502);
  assert.equal(payouts[0].status, "REVERSED");
  assert.equal(sent.filter((s) => s.path.startsWith("/transfer/verify/")).length, 0, "no verification needed");

  providerSplit(
    { payload: { status: true, data: { transfer_code: "TRF_ok", reference: "r", status: "pending", amount: 10_000, currency: "ZAR" } } },
    { payload: { status: true, data: {} } },
  );
  assert.equal((await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }))).status, 201,
    "and the operator can try again");
});

test("an ambiguous failure the provider says it never saw is reversed", async () => {
  reset();
  withRecipient();
  providerSplit(
    { status: 502, payload: { status: false, message: "Bad gateway" } },
    { status: 404, payload: { status: false, message: "Transfer not found" } },
  );

  const res = await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));
  assert.equal(res.status, 502);
  assert.equal(payouts[0].status, "REVERSED", "404 is the provider being definite");
  assert.equal(sent.filter((s) => s.path.startsWith("/transfer/verify/")).length, 1, "it was asked");

  providerSplit(
    { payload: { status: true, data: { transfer_code: "TRF_ok", reference: "r", status: "pending", amount: 10_000, currency: "ZAR" } } },
    { payload: { status: true, data: {} } },
  );
  assert.equal((await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }))).status, 201);
});

test("a lost reply for a transfer the provider had already failed settles as reversed", async () => {
  reset();
  withRecipient();
  providerSplit(
    { status: 502, payload: { status: false, message: "Bad gateway" } },
    { payload: { status: true, data: { transfer_code: "TRF_f", reference: "r", status: "failed", amount: 10_000, currency: "ZAR" } } },
  );

  const res = await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));
  assert.equal(res.status, 201);
  assert.equal(payouts[0].status, "REVERSED", "the provider's own answer, not a guess");
  assert.equal(payouts[0].transferCode, "TRF_f");
});

/**
 * The window between "is anything in flight?" and "create the payout".
 *
 * Both reads happen before either write, so both see none in flight. The
 * references differ, so the provider de-duplicates nothing. Only the database
 * can refuse this, and only if something unique says so.
 */
test("two Pay presses at the same instant produce one payout, not two", async () => {
  reset();
  withRecipient();
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let held = 0;

  providerReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_1", reference: "r", status: "pending", amount: 25_000, currency: "ZAR" } } });

  // Hold both requests open until each has read the balance and found nothing
  // in flight, then let them both write.
  const original = payouts;
  const findFirst = (globalThis as never as { prisma: { payout: { findFirst: unknown } } }).prisma.payout.findFirst;
  (globalThis as never as { prisma: { payout: { findFirst: unknown } } }).prisma.payout.findFirst =
    async (args: { where: Row }) => {
      const answer = await (findFirst as (a: unknown) => Promise<unknown>)(args);
      if (args.where?.status === "PENDING" && ++held <= 2) {
        if (held === 2) release();
        await gate;
      }
      return answer;
    };

  const body = { actor: "MERCHANT", id: "ven1", amountCents: 25_000, rail: "TRANSFER" };
  const [a, b] = await Promise.all([
    route.POST(post("/api/admin/payouts", body)),
    route.POST(post("/api/admin/payouts", body)),
  ]);

  (globalThis as never as { prisma: { payout: { findFirst: unknown } } }).prisma.payout.findFirst = findFirst;
  assert.equal(original, payouts);

  const codes = [a.status, b.status].sort();
  assert.deepEqual(codes, [201, 409], `one paid, one refused: got ${codes.join(" and ")}`);
  assert.equal(payouts.length, 1, "one payout row");
  assert.equal(sent.filter((s) => s.path === "/transfer").length, 1, "one transfer sent");

  const refused = await json((a.status === 409 ? a : b));
  assert.ok(String(refused.error).includes("already in progress"), refused.error);
});

test("the party is payable again the moment the payout settles", async () => {
  reset();
  withRecipient();
  providerReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_a", reference: "r", status: "pending", amount: 20_000, currency: "ZAR" } } });
  assert.equal((await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 20_000, rail: "TRANSFER" }))).status, 201);
  assert.equal(payouts[0].inFlightKey, "vendor:ven1", "the slot is held while in flight");

  // Settling must release the slot, or one transfer would block a merchant for
  // good -- the exact failure the unique index could otherwise introduce.
  const { settleTransferPayout } = await import("../lib/payouts");
  await settleTransferPayout({ reference: String(payouts[0].reference), status: "RECORDED", transferCode: "TRF_a" });
  assert.equal(payouts[0].inFlightKey, null, "and released when it settles");

  providerReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_b", reference: "r", status: "pending", amount: 30_000, currency: "ZAR" } } });
  assert.equal((await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 30_000, rail: "TRANSFER" }))).status, 201,
    "so the next payout goes through");
  assert.equal(payouts.length, 2);
});

/**
 * The release hatch, now that it asks the provider first.
 *
 * Releasing a payout is the one action that makes money payable again on
 * nothing but a person's assertion. The provider often simply knows, and the
 * operator was making the call without that.
 */
test("money the provider has already sent cannot be released a second time", async () => {
  reset();
  withRecipient();
  providerSplit(
    { payload: { status: true, data: { transfer_code: "TRF_gone", reference: "r", status: "pending", amount: 10_000, currency: "ZAR" } } },
    { payload: { status: true, data: { transfer_code: "TRF_gone", reference: "r", status: "success", amount: 10_000, currency: "ZAR" } } },
  );
  await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));
  const reference = String(payouts[0].reference);

  const res = await reverseRoute.POST(post("/api/admin/payouts/reverse", {
    reference, reason: "Merchant says they never received this payment",
  }));
  assert.equal(res.status, 409, "the money has gone; this is not a judgement call");
  assert.equal(payouts[0].status, "PENDING", "and the row is untouched");
  const body = await json(res);
  assert.equal(body.providerStatus, "success");
});

test("but a transfer stuck at pending is still the operator's call, with the provider's word attached", async () => {
  reset();
  withRecipient();
  providerSplit(
    { payload: { status: true, data: { transfer_code: "TRF_stuck", reference: "r", status: "pending", amount: 10_000, currency: "ZAR" } } },
    { payload: { status: true, data: { transfer_code: "TRF_stuck", reference: "r", status: "pending", amount: 10_000, currency: "ZAR" } } },
  );
  await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));
  const reference = String(payouts[0].reference);

  // This is what the hatch is FOR: a transfer the provider never resolves. A
  // check that blocked it would remove the feature while looking like safety.
  const res = await reverseRoute.POST(post("/api/admin/payouts/reverse", {
    reference, reason: "Four days at pending and Paystack support cannot find it",
  }));
  assert.equal(res.status, 200);
  assert.equal(payouts[0].status, "REVERSED");
  assert.equal(payouts[0].inFlightKey, null, "and the merchant is payable again");
  const body = await json(res);
  assert.match(String(body.providerWarning), /still reports this transfer as "pending"/);
});

test("a transfer held for a one-time pin is released with the warning that matters", async () => {
  reset();
  withRecipient();
  providerSplit(
    { payload: { status: true, data: { transfer_code: "TRF_otp", reference: "r", status: "otp", amount: 10_000, currency: "ZAR" } } },
    { payload: { status: true, data: { transfer_code: "TRF_otp", reference: "r", status: "otp", amount: 10_000, currency: "ZAR" } } },
  );
  await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));

  const res = await reverseRoute.POST(post("/api/admin/payouts/reverse", {
    reference: String(payouts[0].reference), reason: "Paying this one by EFT instead",
  }));
  assert.equal(res.status, 200, "otp cannot advance on its own, so it stays releasable");
  const body = await json(res);
  assert.match(String(body.providerWarning), /one-time pin/);
  assert.match(String(body.providerWarning), /Cancel it at the provider/);
});

test("a provider that cannot be reached does not bolt the hatch shut", async () => {
  reset();
  withRecipient();
  providerSplit(
    { payload: { status: true, data: { transfer_code: "TRF_x", reference: "r", status: "pending", amount: 10_000, currency: "ZAR" } } },
    { status: 503, payload: { status: false, message: "Service unavailable" } },
  );
  await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10_000, rail: "TRANSFER" }));

  const res = await reverseRoute.POST(post("/api/admin/payouts/reverse", {
    reference: String(payouts[0].reference), reason: "Paystack is down and this has been stuck all morning",
  }));
  assert.equal(res.status, 200, "a hatch a provider outage can close is not a hatch");
  assert.equal(payouts[0].status, "REVERSED");
});

const storeRoute = await import("../app/api/vendors/payouts/route");
const asStore = (user?: string) => storeRoute.GET(new Request("https://nowww.invalid/api/vendors/payouts", { headers: user ? { "x-nowww-user-id": user } : {} }));

test("a store sees its own payout balance and payouts, and nobody else's", async () => {
  reset();
  payouts.push(
    { id: "mine", recipient: "MERCHANT", vendorId: "ven1", amountCents: 20_000, currency: "zar", status: "RECORDED", paidAt: new Date(), reference: "EFT-MINE" },
    { id: "theirs", recipient: "MERCHANT", vendorId: "ven2", amountCents: 99_000, currency: "zar", status: "RECORDED", paidAt: new Date(), reference: "EFT-THEIRS" },
  );
  const res = await asStore("shopowner");
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.balance.paidCents, 20_000);
  assert.equal(body.balance.readyCents, 30_000, "R500 allocated less R200 paid");
  assert.deepEqual(body.recent.map((p: Row) => p.reference), ["EFT-MINE"]);
  assert.equal(JSON.stringify(body).includes("recordedById"), false);

  assert.equal((await asStore("nosy")).status, 403, "a customer sees no store's money");
  assert.equal((await asStore()).status, 401);
});


for (const fault of ["reference", "amount", "currency"] as const) {
  test(`foreign transfer ${fault} cannot settle or save a handle on this payout`, async () => {
    reset();
    withRecipient();
    providerReply = (path, body) => ({ payload: { status: true, data: {
      transfer_code: "TRF_foreign", status: "success",
      reference: fault === "reference" ? "foreign-reference" : body?.reference ?? decodeURIComponent(path.slice("/transfer/verify/".length)),
      amount: fault === "amount" ? 9999 : 10000,
      currency: fault === "currency" ? "NGN" : "ZAR",
    } } });
    const response = await route.POST(post("/api/admin/payouts", { actor: "MERCHANT", id: "ven1", amountCents: 10000, rail: "TRANSFER" }));
    assert.equal(response.status, 502);
    assert.equal(payouts.length, 1);
    assert.equal(payouts[0].status, "PENDING", "Unknown money stays reserved for operator reconciliation");
    assert.equal(payouts[0].transferCode, undefined, "A foreign handle must never overwrite the owned payout");
    assert.equal(sent.filter(request => request.path === "/transfer").length, 1);
  });
}
