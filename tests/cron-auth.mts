import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

/**
 * The scheduled workers' credential check, and what a refusal is allowed to say.
 *
 * A bare 401 could not distinguish four different failures, and on 22 September
 * that cost an evening: the founder was on a phone, the scheduler said "401",
 * and the causes turned out to include a missing space, autocorrect, a variable
 * on the wrong Vercel project and a deployment older than the change. The
 * refusal now names the reason and a keyed fingerprint of each side.
 *
 * Isolated: no database, no network. The push worker is never reached.
 */
Object.assign(process.env, { NODE_ENV: "test" });
Object.assign(globalThis, {
  prisma: new Proxy({}, { get: () => { throw new Error("the worker must not run on a refused request"); } }),
});

const SECRET = "s3cretValueForTests0123456789abcdefGHIJ";
const KEY = "postgresql://tests@127.0.0.1:1/unused";

const { cronAuth, fingerprint } = await import("../lib/cron-auth");
const push = await import("../app/api/cron/push/route");

function withEnv<T>(env: Record<string, string | undefined>, fn: () => T): T {
  const was: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(env)) {
    was[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(was)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

const request = (authorization?: string) =>
  new Request("https://nowww.invalid/api/cron/push", {
    headers: authorization === undefined ? {} : { authorization },
  });

const configured = { CRON_SECRET: SECRET, DATABASE_URL: KEY };

test("the right header is accepted, exactly as before", () => {
  withEnv(configured, () => {
    assert.deepEqual(cronAuth(request(`Bearer ${SECRET}`)), { ok: true });
  });
});

test("each failure names its own reason", () => {
  withEnv(configured, () => {
    const reason = (h?: string) => {
      const a = cronAuth(request(h));
      assert.equal(a.ok, false);
      return a.ok ? null : a.diagnostic.reason;
    };
    assert.equal(reason(undefined), "no_header");
    assert.equal(reason(`bearer ${SECRET}`), "not_bearer");
    assert.equal(reason(`Bearer${SECRET}`), "not_bearer", "the missing space, as typed on 22 September");
    assert.equal(reason("Bearer something-else"), "token_mismatch");
  });
  withEnv({ CRON_SECRET: undefined, DATABASE_URL: KEY }, () => {
    const a = cronAuth(request(`Bearer ${SECRET}`));
    assert.equal(a.ok ? null : a.diagnostic.reason, "no_secret_configured");
  });
});

test("a different secret shows as different fingerprints; a stray space is called out", () => {
  withEnv(configured, () => {
    const wrong = cronAuth(request("Bearer an-old-secret"));
    assert.equal(wrong.ok, false);
    if (wrong.ok) return;
    assert.ok(wrong.diagnostic.expected?.fingerprint);
    assert.notEqual(wrong.diagnostic.received?.fingerprint, wrong.diagnostic.expected?.fingerprint);

    const spaced = cronAuth(request(`Bearer  ${SECRET}`));
    assert.equal(spaced.ok, false);
    if (spaced.ok) return;
    assert.equal(spaced.diagnostic.received?.extraWhitespace, true);
  });
});

test("the fingerprint is keyed: it cannot be recomputed from the secret alone", () => {
  const a = withEnv({ DATABASE_URL: KEY }, () => fingerprint(SECRET));
  const b = withEnv({ DATABASE_URL: `${KEY}-other` }, () => fingerprint(SECRET));
  assert.match(a ?? "", /^[0-9a-f]{8}$/);
  assert.notEqual(a, b, "a plain hash would be the same under any key, and testable offline");
  assert.equal(withEnv({ DATABASE_URL: undefined }, () => fingerprint(SECRET)), null);
});

test("a refused request says why, and never says the secret", async () => {
  // Each response is produced inside withEnv, whose restore is synchronous: an
  // async callback would have its environment put back at the first await, and
  // every request after the first would be answered by an unconfigured
  // deployment -- passing, and testing nothing.
  const expected = ["no_header", "not_bearer", "token_mismatch"];
  for (const [i, header] of [undefined, `Bearer${SECRET}`, "Bearer wrong"].entries()) {
    // GET checks the header before its first await, so the check runs in env.
    const res = await withEnv(configured, () => push.GET(request(header)));
    assert.equal(res.status, 401);
    {
      const text = await res.text();
      assert.ok(!text.includes(SECRET), "the secret must never appear in a refusal");
      assert.ok(!text.includes(SECRET.slice(0, 8)), "nor any recognisable part of it");
      const body = JSON.parse(text) as { cronAuth: { reason: string; hint: string } };
      assert.equal(body.cronAuth.reason, expected[i]);
      assert.ok(body.cronAuth.hint.length > 20);
    }
  }
});

test("both workers use the shared check rather than their own", () => {
  for (const path of ["../app/api/cron/push/route.ts", "../app/api/cron/recovery/route.ts"]) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    assert.match(source, /cronAuth\(req\)/, `${path} does not use lib/cron-auth.ts`);
    assert.doesNotMatch(source, /timingSafeEqual|process\.env\.CRON_SECRET/, `${path} checks the secret by hand again`);
  }
});
