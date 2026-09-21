import assert from "node:assert/strict";
import test from "node:test";

/**
 * Entering a friend's referral code.
 *
 * A null body used to reach `body.code` outside the route's try block and become
 * a 500 with a TypeError in the log. Measured before the fix. This is a credit
 * path, so a malformed request must be refused cleanly and before anything is
 * recorded.
 */
Object.assign(process.env, {
  NODE_ENV: "test",
  ENTERPRISE_DEMO: "true",
  NOWWW_REWARDS_ENABLED: "true",
});
delete process.env.VERCEL_ENV;

/**
 * Any database touch beyond resolving who is asking is itself the failure.
 *
 * resolveIdentity reads the User row, so that one call is allowed; everything
 * else throws, which makes a recorded referral impossible to miss.
 */
const touched: string[] = [];
const identity = { id: "referee", email: "referee@test.invalid", name: "Referee", phone: "+27821112222", role: "USER" };
Object.assign(globalThis, {
  prisma: new Proxy({} as Record<string, unknown>, {
    get: (_t, model: string) => {
      if (model === "user") return { findUnique: async () => identity };
      return new Proxy({}, {
        get: (_m, method: string) => () => {
          touched.push(`${model}.${method}`);
          throw new Error("the database was reached");
        },
      });
    },
  }),
});

const referral = await import("../app/api/rewards/referral/route");

const post = (body: unknown, raw = false) =>
  new Request("https://nowww.invalid/api/rewards/referral", {
    method: "POST",
    headers: { "content-type": "application/json", "x-nowww-user-id": "referee" },
    body: raw ? (body as string) : JSON.stringify(body),
  });

test("a null body is a 400 that says what is wrong, not a 500", async () => {
  const res = await referral.POST(post(null));
  assert.equal(res.status, 400);
  assert.match(((await res.json()) as { error: string }).error, /JSON object/);
});

test("so are the other shapes JSON.parse is happy to return", async () => {
  for (const body of [[1, 2], "a string", 42, true]) {
    const res = await referral.POST(post(body));
    assert.equal(res.status, 400, `body ${JSON.stringify(body)} was not refused`);
  }
  const notJson = await referral.POST(post("{nope", true));
  assert.equal(notJson.status, 400);
});

test("a field this route does not read is refused, not ignored", async () => {
  // The mass-assignment case on a credit path: a caller who believes they set
  // their own credit amount.
  const res = await referral.POST(post({ code: "FRIEND10", amountCents: 5000 }));
  assert.equal(res.status, 400);
  assert.match(((await res.json()) as { error: string }).error, /Unexpected field: amountCents/);
});

test("a missing or unusable code is refused", async () => {
  for (const body of [{}, { code: "" }, { code: 42 }, { code: "   " }, { code: "x".repeat(65) }]) {
    const res = await referral.POST(post(body));
    assert.equal(res.status, 400, `body ${JSON.stringify(body)} was accepted`);
  }
});

test("none of those refusals recorded anything", () => {
  assert.deepEqual(touched, [], `the database was reached: ${touched.join(", ")}`);
});

test("an unauthenticated caller is refused before the body is even read", async () => {
  const res = await referral.POST(
    new Request("https://nowww.invalid/api/rewards/referral", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "null",
    }),
  );
  assert.equal(res.status, 401);
});
