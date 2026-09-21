import assert from "node:assert/strict";
import test from "node:test";

/**
 * The two role systems, and the gap between them.
 *
 * This platform decides who is an operator from ADMIN_EMAILS. The bucket decides
 * from public.profiles.role, because onboarding_docs_read_operator calls
 * public.is_admin() and that is what it reads. Nothing keeps them in step, so a
 * person the platform lets into the approvals queue can be refused every
 * document in it -- and that failure looks exactly like an empty queue.
 *
 * This is the probe that makes it visible beforehand. Isolated: no database, no
 * Supabase, no network.
 */
Object.assign(process.env, {
  NODE_ENV: "test",
  ENTERPRISE_DEMO: "true",
  ADMIN_REQUIRE_AUTH: "true",
  NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.invalid",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-for-tests",
});
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

let profileRole: string | null;
let profileError: string | null;
let profileThrows: boolean;

function reset() {
  profileRole = "ADMIN";
  profileError = null;
  profileThrows = false;
}
reset();

const users: Row[] = [
  { id: "op", email: "ops@nowww.invalid", name: "Operator", phone: "+27820000001", role: "ADMIN", supabaseId: "sb-op" },
  { id: "nosy", email: "nosy@test.invalid", name: "Nosy", phone: "+27820000002", role: "USER", supabaseId: "sb-nosy" },
];

Object.assign(globalThis, {
  prisma: {
    user: {
      findUnique: async ({ where }: { where: Row }) =>
        users.find((u) => u.id === where.id || u.email === where.email) ?? null,
      findFirst: async ({ where }: { where: Row }) => users.find((u) => u.supabaseId === where.supabaseId) ?? null,
    },
  },
  /**
   * The auth service. Supabase is configured in this suite -- the probe checks
   * that before anything else -- so the demo-header path is closed and identity
   * has to come through here. The harness maps the test's own header onto a
   * subject so that "who is asking" is still the thing being varied.
   */
  supabaseAuth: {
    fromCookies: async () => null,
    fromToken: async (token: string) => {
      const user = users.find((u) => u.id === token.split(".")[0]);
      if (!user) return null;
      return { id: String(user.supabaseId), email: String(user.email), emailConfirmed: true };
    },
  },
  // The one read the probe makes, at its seam. A refusal and an unreachable
  // database are different answers because they are different problems.
  nowwwOperatorProfile: async () => {
    if (profileThrows) return { ok: false, kind: "unreachable" };
    if (profileError) return { ok: false, kind: "refused" };
    return { ok: true, role: profileRole };
  },
});

const readiness = await import("../lib/auth/operator-readiness");
const route = await import("../app/api/admin/document-access/route");

/** A bearer token shaped enough to pass the local structural check. */
const ask = (who: string | null) =>
  new Request("https://nowww.invalid/api/admin/document-access", {
    headers: who ? { authorization: `Bearer ${who}.payload.signature` } : {},
  });

test("an operator whose auth role agrees is ready, and is offered no remedy", async () => {
  reset();
  const verdict = await readiness.operatorReadiness(ask("op"), "ops@nowww.invalid");
  assert.equal(verdict.ready, true);
  assert.equal(verdict.profileRole, "ADMIN");
  assert.equal(verdict.sql, null);
  assert.equal(verdict.reason, null);
});

test("a role mismatch is reported with the one statement that fixes it", async () => {
  reset();
  profileRole = "USER";
  const verdict = await readiness.operatorReadiness(ask("op"), "ops@nowww.invalid");
  assert.equal(verdict.ready, false);
  assert.equal(verdict.profileRole, "USER");
  assert.match(String(verdict.reason), /needs ADMIN/);
  assert.match(String(verdict.sql), /update public\.profiles set role = 'ADMIN' where email = 'ops@nowww\.invalid';/);
});

test("an apostrophe in an address cannot break out of the statement", async () => {
  reset();
  profileRole = "USER";
  const verdict = await readiness.operatorReadiness(ask("op"), "o'brien@nowww.invalid");
  // Doubled, which is how a literal quote is written in SQL. The string is shown
  // to the operator to run themselves, so it has to be correct as well as safe.
  assert.match(String(verdict.sql), /'o''brien@nowww\.invalid'/);
});

test("no profile row at all says so, rather than naming a role it does not have", async () => {
  reset();
  profileRole = null;
  const verdict = await readiness.operatorReadiness(ask("op"), "ops@nowww.invalid");
  assert.equal(verdict.ready, false);
  assert.equal(verdict.profileRole, null);
  assert.match(String(verdict.reason), /no row in public\.profiles/);
  assert.equal(verdict.sql, null, "there is nothing to update yet");
});

test("a refused read points at the policies rather than at the role", async () => {
  reset();
  profileError = "permission denied for table profiles";
  const verdict = await readiness.operatorReadiness(ask("op"), "ops@nowww.invalid");
  assert.equal(verdict.ready, false);
  assert.match(String(verdict.reason), /APPLY_IN_DASHBOARD\.sql/);
});

test("an unreachable auth database is not reported as a role problem", async () => {
  reset();
  profileThrows = true;
  const verdict = await readiness.operatorReadiness(ask("op"), "ops@nowww.invalid");
  assert.equal(verdict.ready, false);
  assert.match(String(verdict.reason), /could not be reached/);
  assert.equal(verdict.sql, null);
});

test("the route is behind the admin guard", async () => {
  reset();
  for (const who of [null, "nosy"]) {
    const res = await route.GET(ask(who));
    assert.ok(res.status === 401 || res.status === 403, `${who}: ${res.status}`);
  }
});

test("the route answers about the caller and nothing else", async () => {
  reset();
  profileRole = "VENDOR";
  const res = await route.GET(ask("op"));
  assert.equal(res.status, 200);
  const body = (await res.json()) as { ready: boolean; operator: string; profileRole: string; sql: string };
  assert.equal(body.ready, false);
  assert.equal(body.operator, "ops@nowww.invalid");
  assert.equal(body.profileRole, "VENDOR");
  assert.match(body.sql, /ops@nowww\.invalid/);
  // Nothing about any applicant.
  assert.equal(JSON.stringify(body).includes("driver"), false);
});

test("a deployment with no auth service is not reported as ready", async () => {
  reset();
  // Documents live in Supabase Storage. Saying "ready" here would be a lie in
  // the reassuring direction: there would be nothing to read.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  try {
    const verdict = await readiness.operatorReadiness(ask("op"), "ops@nowww.invalid");
    assert.equal(verdict.ready, false);
    assert.match(String(verdict.reason), /no auth service/i);
    assert.equal(verdict.sql, null);
  } finally {
    process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  }
});

test("the probe reads only the caller's own role and nothing about applicants", async () => {
  reset();
  // The seam records what it was asked for. There is deliberately no filter and
  // no applicant id: profiles_select_own narrows the read to the caller's row,
  // and a probe that took an id would be a probe somebody could aim.
  const source = (await import("node:fs"))
    .readFileSync(new URL("../lib/auth/operator-readiness.ts", import.meta.url), "utf8")
    // The prose above the code says "applicant" on purpose; the code must not.
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  assert.ok(!/\.eq\(/.test(source), "the probe should not filter; the policy does");
  assert.ok(!/userId|applicant|driverId|vendorId/.test(source), "the probe takes no applicant");
});
