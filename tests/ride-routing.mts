import assert from "node:assert/strict";
import test from "node:test";

// Isolated: fetch is stubbed, so no request reaches Mapbox.
//
// /api/ride/directions was open to the internet and uncounted while every call
// that reached Mapbox was billed to us — a free routing proxy on our account,
// with no caller anywhere in the app. These assert it cannot be that again, and
// that our access token never rides out in an error.
Object.assign(process.env, {
  NODE_ENV: "test",
  ENTERPRISE_DEMO: "true",
  NEXT_PUBLIC_MAPBOX_TOKEN: "pk.test-token-do-not-return",
});
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

const ACTOR = "usr-r41xz8";

const users: Record<string, Row> = {
  [ACTOR]: { id: ACTOR, email: "rider-r41@test.invalid", name: "Rider", phone: "+27829930002", role: "USER" },
};

Object.assign(globalThis, {
  prisma: { user: { findUnique: async ({ where }: { where: Row }) => users[String(where.id ?? "")] ?? null } },
});

/** Every outbound call, so "nothing was billed" is checked rather than assumed. */
let calls: string[] = [];
let providerFails = false;
const realFetch = globalThis.fetch;

globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = String(input);
  calls.push(url);
  if (providerFails) throw new TypeError("fetch failed: " + url);
  return new Response(
    JSON.stringify({
      routes: [{ distance: 12340, duration: 1500, geometry: { type: "LineString", coordinates: [[31, -29], [31.1, -29.8]] } }],
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}) as typeof fetch;

test.after(() => {
  globalThis.fetch = realFetch;
});

const { resetRateLimits, POLICIES } = await import("../lib/rate-limit");
const directions = await import("../app/api/ride/directions/route");
const estimate = await import("../app/api/ride/estimate/route");

const points = {
  pickup: { lat: -29.7255, lng: 31.048 },
  dropoff: { lat: -29.8587, lng: 31.0218 },
};

const req = (path: string, actor?: string) =>
  new Request("https://nowww.invalid" + path, {
    method: "POST",
    headers: { "content-type": "application/json", ...(actor ? { "x-nowww-user-id": actor } : {}) },
    body: JSON.stringify(points),
  });

function reset() {
  resetRateLimits();
  calls = [];
  providerFails = false;
}

test("an anonymous caller cannot spend the routing budget", async () => {
  reset();
  const res = await directions.POST(req("/api/ride/directions"));
  assert.equal(res.status, 401);
  assert.deepEqual(calls, [], "nothing may reach Mapbox before sign-in");
});

test("a signed-in caller still gets a route", async () => {
  reset();
  const res = await directions.POST(req("/api/ride/directions", ACTOR));
  assert.equal(res.status, 200);
  const payload = await res.json();
  assert.equal(payload.source, "mapbox");
  assert.equal(payload.bookable, false, "a preview never fixes a price");
  assert.equal(payload.distanceKm, 12.34);
  assert.equal(calls.length, 1);
});

test("the routing allowance is shared with real fare requests", async () => {
  reset();
  let refused: Response | null = null;
  for (let i = 0; i < POLICIES.routing.limit + 2; i++) {
    const res = await directions.POST(req("/api/ride/directions", ACTOR));
    if (res.status === 429) { refused = res; break; }
  }
  assert.ok(refused, "the allowance should have been exhausted");
  assert.ok(Number(refused!.headers.get("Retry-After")) > 0);
  assert.equal(calls.length, POLICIES.routing.limit, "no billed call past the limit");
});

test("a routing failure never returns or logs our access token", async () => {
  reset();
  providerFails = true;

  // Node puts the failing URL into the error message, and that URL carries the
  // token, so the log is captured here too rather than trusted.
  const logged: string[] = [];
  const realError = console.error;
  console.error = (...args: unknown[]) => { logged.push(args.map(String).join(" ")); };

  let res: Response;
  try {
    res = await directions.POST(req("/api/ride/directions", ACTOR));
  } finally {
    console.error = realError;
  }

  assert.equal(res.status, 502);
  const body = JSON.stringify(await res.json());
  assert.equal(body.includes("pk.test-token-do-not-return"), false, "the request URL carries the token");
  assert.equal(/access_token=pk|api\.mapbox\.com/.test(body), false);

  assert.equal(logged.length, 1, "the failure is still recorded for operators");
  assert.equal(logged[0].includes("pk.test-token-do-not-return"), false, "never write a token to the log");
  assert.match(logged[0], /access_token=\[redacted\]/);
});

test("planning estimates stay open but are counted", async () => {
  reset();
  // No provider is involved here, so this stays usable without an account.
  const first = await estimate.POST(req("/api/ride/estimate"));
  assert.equal(first.status, 200);
  const payload = await first.json();
  assert.equal(payload.bookable, false);
  assert.match(payload.notice, /transport\/quote/);
  assert.deepEqual(calls, [], "an estimate is computed locally");

  let refused = false;
  for (let i = 0; i < POLICIES.publicRead.limit + 2; i++) {
    if ((await estimate.POST(req("/api/ride/estimate"))).status === 429) { refused = true; break; }
  }
  assert.ok(refused, "the tariff table should not be scrapable without limit");
});
