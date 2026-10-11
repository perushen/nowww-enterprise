import assert from "node:assert/strict";
import test from "node:test";
import { subjectFromToken } from "../lib/supabase/verify";
import { PILOT_STAGING_PROJECT_REF } from "../lib/staging-isolation";
import { StorageError, supabaseForCaller } from "../lib/storage/onboarding-bucket";

const ref = PILOT_STAGING_PROJECT_REF;
const preview = {
  VERCEL_ENV: "preview", NEXT_PUBLIC_NOWWW_DEPLOYMENT_ENV: "preview",
  NOWWW_STAGING_SUPABASE_PROJECT_REF: ref,
  NEXT_PUBLIC_SUPABASE_URL: `https://${ref}.supabase.co`,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-public-anon-key",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: undefined,
};
const user = { id: "synthetic-staging-subject", email: "synthetic@example.invalid", email_confirmed_at: "2026-10-11T00:00:00.000Z" };
const authGlobal = globalThis as typeof globalThis & {
  supabaseAuth?: { fromToken?: (token: string) => Promise<{ id: string; email: string | null; emailConfirmed: boolean } | null> };
};

async function isolated(env: Record<string, string | undefined>, run: (calls: { url: string; init?: RequestInit }[]) => Promise<void>, response = () => Response.json(user)) {
  const saved = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  const originalSeam = authGlobal.supabaseAuth;
  const calls: { url: string; init?: RequestInit }[] = [];
  try {
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    delete authGlobal.supabaseAuth;
    // No provider calls: capture and answer the actual SDK request locally.
    globalThis.fetch = async (input, init) => {
      calls.push({ url: input instanceof Request ? input.url : String(input), init });
      return response();
    };
    await run(calls);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalSeam === undefined) delete authGlobal.supabaseAuth; else authGlobal.supabaseAuth = originalSeam;
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
}

test("preview bearer verification refuses foreign authentication before any fetch", async () => {
  await isolated({ ...preview, NEXT_PUBLIC_SUPABASE_URL: "https://foreign-project.supabase.co" }, async calls => {
    assert.equal(await subjectFromToken("synthetic.bearer.token"), null);
    assert.deepEqual(calls, []);
  });
});
test("preview bearer verification refuses missing or foreign staging identity without any fetch", async () => {
  for (const identity of [undefined, "foreign-project"]) {
    await isolated({ ...preview, NOWWW_STAGING_SUPABASE_PROJECT_REF: identity }, async calls => {
      assert.equal(await subjectFromToken("synthetic.bearer.token"), null);
      assert.deepEqual(calls, []);
    });
  }
});
test("preview bearer verification reaches only staging and retains a bounded auth request", async () => {
  await isolated(preview, async calls => {
    assert.deepEqual(await subjectFromToken("synthetic.bearer.token"), { id: user.id, email: user.email, emailConfirmed: true });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `https://${ref}.supabase.co/auth/v1/user`);
    assert.ok(calls[0].init?.signal instanceof AbortSignal);
    assert.equal(new Headers(calls[0].init?.headers).get("authorization"), "Bearer synthetic.bearer.token");
  });
});
test("bearer verification supports the selected public publishable credential", async () => {
  await isolated({ ...preview, NEXT_PUBLIC_SUPABASE_ANON_KEY: undefined, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_synthetic_preview" }, async calls => {
    assert.equal((await subjectFromToken("synthetic.bearer.token"))?.id, user.id);
    assert.equal(calls.length, 1);
    assert.equal(new Headers(calls[0].init?.headers).get("apikey"), "sb_publishable_synthetic_preview");
  });
});
test("production bearer verification preserves its configured project rather than enforcing staging", async () => {
  await isolated({ ...preview, VERCEL_ENV: "production", NEXT_PUBLIC_NOWWW_DEPLOYMENT_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: "https://synthetic-production.supabase.co", NOWWW_STAGING_SUPABASE_PROJECT_REF: undefined }, async calls => {
    assert.equal((await subjectFromToken("synthetic.bearer.token"))?.id, user.id);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://synthetic-production.supabase.co/auth/v1/user");
  });
});
test("provider refusal does not become an authenticated subject", async () => {
  await isolated(preview, async calls => {
    assert.equal(await subjectFromToken("synthetic.bearer.token"), null);
    assert.equal(calls.length, 1);
  }, () => Response.json({ code: "bad_jwt", msg: "synthetic refusal" }, { status: 401 }));
});
test("the existing bearer verification seam remains usable without a provider", async () => {
  await isolated({ ...preview, NEXT_PUBLIC_SUPABASE_URL: undefined }, async calls => {
    authGlobal.supabaseAuth = { fromToken: async token => token === "synthetic-seam-token" ? { id: "synthetic-seam", email: null, emailConfirmed: false } : null };
    assert.deepEqual(await subjectFromToken("synthetic-seam-token"), { id: "synthetic-seam", email: null, emailConfirmed: false });
    assert.deepEqual(calls, []);
  });
});
test("exported storage caller refuses foreign preview auth before bearer or cookie access", async () => {
  await isolated({ ...preview, NEXT_PUBLIC_SUPABASE_URL: "https://foreign-project.supabase.co" }, async calls => {
    const credentialVariants: HeadersInit[] = [{ Authorization: "Bearer synthetic.bearer.token" }, {}];
    for (const headers of credentialVariants) {
      await assert.rejects(supabaseForCaller(new Request("https://synthetic-preview.invalid/", { headers })), error => error instanceof StorageError && error.status === 503);
    }
    assert.deepEqual(calls, []);
  });
});
test("exported storage caller rejects a missing independent staging identity without fetch", async () => {
  await isolated({ ...preview, NOWWW_STAGING_SUPABASE_PROJECT_REF: undefined }, async calls => {
    await assert.rejects(supabaseForCaller(new Request("https://synthetic-preview.invalid/", { headers: { Authorization: "Bearer synthetic.bearer.token" } })), error => error instanceof StorageError && error.status === 503);
    assert.deepEqual(calls, []);
  });
});
test("native storage uses only staging origin and preserves caller authorisation with bounded requests", async () => {
  await isolated(preview, async calls => {
    const client = await supabaseForCaller(new Request("https://synthetic-preview.invalid/", { headers: { Authorization: "Bearer synthetic.bearer.token" } }));
    await client.storage.from("onboarding-docs").createSignedUrl("synthetic-applicant/document.jpg", 30);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `https://${ref}.supabase.co/storage/v1/object/sign/onboarding-docs/synthetic-applicant/document.jpg`);
    assert.equal(new Headers(calls[0].init?.headers).get("authorization"), "Bearer synthetic.bearer.token");
    assert.ok(calls[0].init?.signal instanceof AbortSignal);
  }, () => Response.json({ signedURL: "/synthetic-signed-path" }));
});
