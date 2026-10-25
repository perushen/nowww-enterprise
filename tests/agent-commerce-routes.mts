import { openServiceIntakeFixture } from "./helpers/service-intake-fixture";
import assert from "node:assert/strict";
import test from "node:test";

/**
 * What the agentic commerce routes are allowed to say when they fail.
 *
 * Both of them used to answer with `error.message` for anything that escaped,
 * and the catalogue query is the first thing `prepareQuote` does. Measured
 * before the fix, a signed-in caller whose quote hit a database blip was told:
 *
 *   Invalid `prisma.product.findMany()` invocation:
 *   Can't reach database server at `ep-...-pooler.eu-central-1.aws.neon.tech:5432`
 *
 * That names our database host to anyone who can hold an account. The rule is
 * the one /api/transport/quote already settled on: a message written for a
 * person is shown to them, everything else becomes a generic line and a log.
 */
Object.assign(process.env, {
  NODE_ENV: "test",
  ENTERPRISE_DEMO: "true",
  NOAH_QUOTE_SECRET: "x".repeat(40),
  STRIPE_SECRET_KEY: "sk_test_x",
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_x",
});
delete process.env.VERCEL_ENV;

const IDENTITY = { id: "rider", email: "rider@test.invalid", name: "Rider", phone: "+27821112222", role: "USER" };

/** A Prisma-shaped failure: the real ones name the datasource. */
const dbError = Object.assign(
  new Error(
    "\nInvalid `prisma.product.findMany()` invocation:\n\n" +
      "Can't reach database server at `ep-cool-water-123456-pooler.eu-central-1.aws.neon.tech:5432`",
  ),
  { code: "P1001", clientVersion: "7.0.0" },
);

function database(products: () => Promise<unknown>) {
  Object.assign(globalThis, {
    prisma: {
    serviceIntakeControl: openServiceIntakeFixture,
      user: { findUnique: async () => IDENTITY },
      product: { findMany: products },
      booking: { findUnique: async () => null },
      vendor: { findUnique: async () => null },
    },
  });
}

database(async () => {
  throw dbError;
});

const quote = await import("../app/api/agent/quote/route");
const confirm = await import("../app/api/agent/confirm/route");
const { CommerceError, signQuote } = await import("../lib/agent-commerce");

const post = (path: string, body: unknown) =>
  new Request(`https://nowww.invalid${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-nowww-user-id": "rider" },
    body: JSON.stringify(body),
  });

const basket = { items: [{ productId: "p1", quantity: 1 }], fulfillment: "collection" };

const token = signQuote({
  id: "11111111-1111-1111-1111-111111111111",
  userId: "rider",
  expiresAt: Date.now() + 60_000,
  vendorId: "v1",
  merchant: "M",
  type: "GROCERY",
  fulfillment: "collection",
  items: [{ productId: "p1", quantity: 1, name: "Bread", unitCents: 1500 }],
  totalCents: 1500,
} as never);

const leaks = (error: string) =>
  /prisma|neon\.tech|postgres|invocation|ep-[a-z0-9-]+|:5432|at .*\.ts:\d+/i.test(error);

test("a database failure never names our infrastructure to the caller", async () => {
  const res = await quote.POST(post("/api/agent/quote", basket));
  const { error } = (await res.json()) as { error: string };
  assert.equal(res.status, 400);
  assert.ok(!leaks(error), `leaked internals: ${JSON.stringify(error)}`);
  assert.match(error, /could not price that basket/i);
});

test("confirm errors hide infrastructure and preserve an unknown transaction outcome", async () => {
  const res = await confirm.POST(post("/api/agent/confirm", { token, confirmed: true }));
  const { error, code } = (await res.json()) as { error: string; code: string };
  assert.equal(res.status, 503);
  assert.equal(code, "confirmation_unknown");
  assert.ok(!leaks(error), `leaked internals: ${JSON.stringify(error)}`);
  assert.match(error, /check your orders/i);
  assert.doesNotMatch(error, /nothing has been charged|no order.*created/i);
});

test("a message written for the customer still reaches them", async () => {
  // The distinction the fix turns on. If this fails, the generic reply has
  // swallowed the facts a customer needs to fix their own basket.
  database(async () => []);
  const res = await quote.POST(post("/api/agent/quote", basket));
  assert.equal(res.status, 400);
  assert.match(((await res.json()) as { error: string }).error, /no longer available/i);

  const empty = await quote.POST(post("/api/agent/quote", { items: [], fulfillment: "collection" }));
  assert.match(((await empty.json()) as { error: string }).error, /1–20 products/);
});

test("an expired quote is told so, rather than told to try again later", async () => {
  const expired = signQuote({
    ...JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString()),
    expiresAt: Date.now() - 1_000,
  } as never);
  const res = await confirm.POST(post("/api/agent/confirm", { token: expired, confirmed: true }));
  assert.equal(res.status, 409);
  const result = await res.json();
  assert.match(result.error, /Quote expired/);
  assert.equal(result.code, "confirmation_rejected", "rejection describes this attempt; it does not prove an earlier attempt created no booking");
});

test("both routes refuse a field they do not read", async () => {
  // The mass-assignment case: a caller who believes they set their own total.
  const q = await quote.POST(post("/api/agent/quote", { ...basket, totalCents: 1 }));
  assert.equal(q.status, 400);
  assert.match(((await q.json()) as { error: string }).error, /Unexpected field: totalCents/);

  const c = await confirm.POST(post("/api/agent/confirm", { token, confirmed: true, totalCents: 1 }));
  assert.equal(c.status, 400);
  assert.match(((await c.json()) as { error: string }).error, /Unexpected field: totalCents/);
});

test("a body that is not a JSON object is a 400, not a 500", async () => {
  for (const raw of ["null", "[1,2]", '"x"', "7", "{not json"]) {
    const res = await quote.POST(
      new Request("https://nowww.invalid/api/agent/quote", {
        method: "POST",
        headers: { "content-type": "application/json", "x-nowww-user-id": "rider" },
        body: raw,
      }),
    );
    assert.equal(res.status, 400, `body ${raw} was not refused cleanly`);
  }
});

test("the marker carries no status, so adopting it could not move one", () => {
  // CommerceError exists to be recognised, not to decide a status: the routes
  // keep the statuses they already returned. If it grew a `status` field, a
  // route might start honouring it and silently change its contract.
  const err = new CommerceError("x");
  assert.equal((err as unknown as { status?: number }).status, undefined);
  assert.equal(err.name, "CommerceError");
  assert.ok(err instanceof Error);
});
