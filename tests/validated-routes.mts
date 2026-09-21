import assert from "node:assert/strict";
import test from "node:test";

/**
 * The validation helpers are tested on their own. This checks they are actually
 * wired into the routes that move money, and wired ahead of everything else —
 * a malformed body must be refused before a database is touched, before a rate
 * limit is spent, and certainly before a payment provider is called.
 */
Object.assign(process.env, {
  NODE_ENV: "test",
  ENTERPRISE_DEMO: "true",
  ADMIN_REQUIRE_AUTH: "true",
  NOWWW_REWARDS_ENABLED: "true",
  NOWWW_REWARDS_MAX_REDEEM_PERCENT: "50",
});
delete process.env.VERCEL_ENV;

// If validation runs first, nothing below ever reaches this seam. A model that
// throws on use is therefore the assertion: any touch is a failure.
const touched: string[] = [];
const forbid = (model: string) =>
  new Proxy(
    {},
    {
      get(_t, method: string) {
        return () => {
          touched.push(`${model}.${method}`);
          throw new Error(`the database was reached: ${model}.${method}`);
        };
      },
    },
  );
Object.assign(globalThis, {
  prisma: new Proxy({} as Record<string, unknown>, {
    get: (_t, model: string) => forbid(model),
  }),
});

const checkout = await import("../app/api/checkout/route");

const post = (body: unknown, raw = false) =>
  new Request("https://nowww.invalid/api/checkout", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: raw ? (body as string) : JSON.stringify(body),
  });

test("checkout refuses a body that is not a JSON object", async () => {
  for (const body of [null, [1, 2], "a string", 42, true]) {
    const res = await checkout.POST(post(body));
    assert.equal(res.status, 400, `body ${JSON.stringify(body)} was not refused`);
    const json = (await res.json()) as { error: string };
    assert.match(json.error, /JSON object/);
  }
});

test("checkout refuses a body that is not JSON at all", async () => {
  const res = await checkout.POST(post("{not json", true));
  assert.equal(res.status, 400);
  assert.match(((await res.json()) as { error: string }).error, /valid JSON/);
});

test("checkout refuses a field it does not read, rather than ignoring it", async () => {
  // The mass-assignment case: a caller who believes they set an amount.
  const res = await checkout.POST(post({ bookingId: "abc123", totalCents: 1 }));
  assert.equal(res.status, 400);
  assert.match(((await res.json()) as { error: string }).error, /Unexpected field: totalCents/);
});

test("checkout refuses an identifier that carries a path or a statement", async () => {
  for (const bookingId of ["../../etc/passwd", "abc; drop table bookings", "x".repeat(200), ""]) {
    const res = await checkout.POST(post({ bookingId }));
    assert.equal(res.status, 400, `bookingId ${JSON.stringify(bookingId)} was accepted`);
  }
});

test("checkout refuses a prototype-polluting key", async () => {
  const res = await checkout.POST(post(JSON.parse('{"bookingId":"abc123","__proto__":{"role":"ADMIN"}}')));
  assert.equal(res.status, 400);
  assert.match(((await res.json()) as { error: string }).error, /not allowed/);
});

test("none of those refusals touched the database", () => {
  // The point of ordering validation first. If this fails, a malformed request
  // is spending a query — and on the checkout route, potentially a provider
  // session — before anyone has checked it is well formed.
  assert.deepEqual(touched, [], `the database was reached: ${touched.join(", ")}`);
});

test("a well-formed body gets past validation and is judged on its merits", async () => {
  // Not 400: it fails later, on authentication, which proves validation let it
  // through rather than that everything returns 400.
  const res = await checkout.POST(post({ bookingId: "abc123" }));
  assert.notEqual(res.status, 400);
  assert.equal(res.status, 401);
});

test("checkout still tells a caller which providers are available", async () => {
  // The reply shape was preserved deliberately when validation was adopted: a
  // caller who asks for a provider that is not running needs to know what is.
  const res = await checkout.POST(post({ bookingId: "abc123", provider: "unknown" }));
  assert.equal(res.status, 400);
  const json = (await res.json()) as { error: string; available?: unknown };
  assert.match(json.error, /Unsupported payment provider/);
  assert.ok(Array.isArray(json.available), "the available provider list was dropped");
});

test("checkout still accepts a provider in any case, as it did before", async () => {
  // Case-insensitivity was existing behaviour and is preserved; this would
  // break a client that sends "Stripe".
  const res = await checkout.POST(post({ bookingId: "abc123", provider: "DEMO" }));
  assert.notEqual(res.status, 400);
});

/**
 * The transport quote route used to answer with whatever an exception said.
 * A null body reached `body.pickup` inside prepareTransport and the caller —
 * anonymous, before any booking exists — was told "Cannot read properties of
 * null (reading 'pickup')". A routing or database failure would have answered
 * with its own internals in the same way.
 */
Object.assign(globalThis, {
  prisma: {
    user: {
      findUnique: async () => ({
        id: "rider", email: "rider@test.invalid", name: "Rider",
        phone: "+27821112222", role: "USER",
      }),
    },
    driver: { findMany: async () => [] },
  },
});

const quote = await import("../app/api/transport/quote/route");

const quoteReq = (body: unknown) =>
  new Request("https://nowww.invalid/api/transport/quote", {
    method: "POST",
    headers: { "content-type": "application/json", "x-nowww-user-id": "rider" },
    body: JSON.stringify(body),
  });

test("a quote failure never hands the caller an internal error message", async () => {
  for (const body of [null, [1], "x", 7]) {
    const res = await quote.POST(quoteReq(body));
    assert.equal(res.status, 400);
    const { error } = (await res.json()) as { error: string };
    assert.ok(!/Cannot read|undefined|null \(reading|prisma|TypeError/i.test(error), `leaked internals: ${error}`);
  }
});

test("but a message written for a person is still shown to them", async () => {
  // The distinction the fix turns on: domain guards throw ValidationError and
  // keep their wording; everything else gets a generic reply and a log line.
  const res = await quote.POST(quoteReq({ pickup: null, dropoff: null, service: "RIDE" }));
  assert.equal(res.status, 400);
  const { error } = (await res.json()) as { error: string };
  assert.match(error, /address suggestions/);
});

test("the quote route refuses a field it does not read", async () => {
  const res = await quote.POST(quoteReq({ pickup: {}, dropoff: {}, service: "RIDE", totalCents: 1 }));
  assert.equal(res.status, 400);
  assert.match(((await res.json()) as { error: string }).error, /Unexpected field: totalCents/);
});

/**
 * Chat and device registration: both were already carefully validated, and
 * both turned a null body into a 500. That is the whole of what changed here,
 * plus refusing a field the route does not read.
 */
const chat = await import("../app/api/chat/route");

test("a null body to chat is a 400 that says what is wrong, not a 500", async () => {
  // Measured before the change: 500, "Cannot read properties of null
  // (reading 'bookingId')" in the log and a bare reference to the caller.
  const res = await chat.POST(
    new Request("https://nowww.invalid/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json", "x-nowww-user-id": "rider" },
      body: "null",
    }),
  );
  assert.equal(res.status, 400);
  assert.match(((await res.json()) as { error: string }).error, /JSON object/);
});

test("chat still accepts exactly what both clients send", async () => {
  // The web button and the Expo app both post { bookingId, kind }. If this
  // starts failing, the field guard has broken a shipped client.
  const res = await chat.POST(
    new Request("https://nowww.invalid/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json", "x-nowww-user-id": "rider" },
      body: JSON.stringify({ bookingId: "abc123", kind: "CUSTOMER_DRIVER" }),
    }),
  );
  // Not a validation refusal: it gets as far as looking for the booking.
  assert.notEqual(res.status, 400);
});
