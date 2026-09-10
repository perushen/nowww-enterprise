import assert from "node:assert/strict";
import test from "node:test";

// Isolated: the provider is stubbed, so nothing leaves this machine.
//
// This endpoint was open to the internet, unlimited, and billed per call to a
// configured provider account — so anyone could drain it — and it forwarded a
// caller's location to a third-party AI with no consent gate. These assert it
// cannot do either again, and that the stub is genuinely reached rather than the
// real provider.
Object.assign(process.env, {
  NODE_ENV: "test",
  ENTERPRISE_DEMO: "true",
  GOOGLE_CLOUD_PROJECT: "nowww-pilot-test",
  GOOGLE_APPLICATION_CREDENTIALS_JSON: JSON.stringify({
    client_email: "vertex@nowww-pilot-test.iam.gserviceaccount.com",
    private_key: "not-a-real-key",
  }),
});
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

/** Distinctive on purpose: the prompt legitimately contains the word customer. */
const ACTOR = "usr-k93fq2";

const users: Record<string, Row> = {
  "usr-k93fq2": { id: "usr-k93fq2", email: "hidden-c93@test.invalid", name: "Customer", phone: "+27829930001", role: "USER" },
};

Object.assign(globalThis, {
  prisma: { user: { findUnique: async ({ where }: { where: Row }) => users[String(where.id ?? "")] ?? null } },
});

// The provider, stubbed through the seam in lib/ai/vertex.ts. Without this the
// suite makes real outbound calls to a third party during npm test.
let sentPrompts: string[] = [];
let providerFails = true;
Object.assign(globalThis, {
  vertexClient: {
    models: {
      generateContent: async ({ contents, config }: { contents: string; config?: { systemInstruction?: string } }) => {
        sentPrompts.push([config?.systemInstruction ?? "", contents].join(" "));
        if (providerFails) {
          throw new Error(
            "Permission denied on resource project nowww-pilot-test. Enable aiplatform.googleapis.com and grant roles/aiplatform.user.",
          );
        }
        return { text: JSON.stringify({ summary: "ok", recommendations: [], tips: [] }) };
      },
    },
  },
});

const { resetRateLimits } = await import("../lib/rate-limit");
const recommend = await import("../app/api/ai/recommend/route");

const body = { userLocation: "Umhlanga Ridge", city: "Durban", preferences: ["dinner"] };

const req = (actor?: string) =>
  new Request("https://nowww.invalid/api/ai/recommend", {
    method: "POST",
    headers: { "content-type": "application/json", ...(actor ? { "x-nowww-user-id": actor } : {}) },
    body: JSON.stringify(body),
  });

function withExternalAi(enabled: boolean, run: () => Promise<void>) {
  const previous = process.env.NOWWW_ALLOW_EXTERNAL_AI;
  if (enabled) process.env.NOWWW_ALLOW_EXTERNAL_AI = "true";
  else delete process.env.NOWWW_ALLOW_EXTERNAL_AI;
  return run().finally(() => {
    if (previous === undefined) delete process.env.NOWWW_ALLOW_EXTERNAL_AI;
    else process.env.NOWWW_ALLOW_EXTERNAL_AI = previous;
  });
}

test("an anonymous caller cannot spend the provider budget", async () => {
  resetRateLimits();
  sentPrompts = [];
  const res = await recommend.POST(req());
  assert.equal(res.status, 401);
  assert.deepEqual(sentPrompts, [], "nothing reaches the provider");
});

test("with the transfer off, nothing is sent at all", async () => {
  await withExternalAi(false, async () => {
    resetRateLimits();
    sentPrompts = [];
    await recommend.POST(req(ACTOR));
    assert.deepEqual(sentPrompts, [], "the gate must sit before the provider call");
  });
});

test("only what the caller typed is sent, never their account or orders", async () => {
  await withExternalAi(true, async () => {
    resetRateLimits();
    sentPrompts = [];
    providerFails = false;
    try {
      const res = await recommend.POST(req(ACTOR));
      assert.equal(res.status, 200);
      assert.equal(
        (await res.json()).externalProvider,
        "google-vertex-ai",
        "the caller is told their words left the platform",
      );

      const sent = sentPrompts.join(" ");
      assert.match(sent, /Umhlanga Ridge/, "the typed location is what was asked about");
      for (const leak of [ACTOR, "hidden-c93@test.invalid", "+27829930001"]) {
        assert.equal(sent.includes(leak), false, leak + " must never be sent to a third party");
      }
    } finally {
      providerFails = true;
    }
  });
});

test("the transfer is off unless someone has turned it on", async () => {
  await withExternalAi(false, async () => {
    resetRateLimits();
    const res = await recommend.POST(req(ACTOR));
    assert.equal(res.status, 503);
    const payload = await res.json();
    assert.match(payload.reason, /explicit decision/i);
    // Noah still works without it, and the response says where to go.
    assert.equal(payload.alternative, "/api/agent/order");
  });
});

test("nothing is read from the request while the transfer is off", async () => {
  await withExternalAi(false, async () => {
    resetRateLimits();
    // Deliberately unparseable. If the body were read before the gate, this
    // would be a 400, which would mean the gate sits after the parsing.
    const malformed = new Request("https://nowww.invalid/api/ai/recommend", {
      method: "POST",
      headers: { "content-type": "application/json", "x-nowww-user-id": ACTOR },
      body: "{ not json",
    });
    assert.equal((await recommend.POST(malformed)).status, 503);
  });
});

test("the caller is rate limited before anything is sent", async () => {
  await withExternalAi(true, async () => {
    resetRateLimits();
    let refused: Response | null = null;
    // The provider client is never constructed here: the limit is reached
    // first, and an unreachable provider would surface as 502 not 429.
    for (let i = 0; i < 12; i++) {
      const res = await recommend.POST(req(ACTOR));
      if (res.status === 429) { refused = res; break; }
    }
    assert.ok(refused, "the allowance should have been exhausted");
    assert.ok(Number(refused!.headers.get("Retry-After")) > 0);
  });
});

test("a provider failure does not leak its message to the caller", async () => {
  await withExternalAi(true, async () => {
    resetRateLimits();
    // The stub is set to fail the way the real provider does. The response must
    // be generic: a provider error can disclose account and key state.
    const res = await recommend.POST(req(ACTOR));
    assert.equal(res.status, 502);
    const payload = await res.json();
    assert.equal(payload.error, "Suggestions are unavailable right now");
    assert.equal(
      /nowww-pilot-test|aiplatform|gserviceaccount|roles\/|permission denied/i.test(JSON.stringify(payload)),
      false,
      "a provider error names the project and the missing grant",
    );
  });
});

test("with no project configured nothing is attempted, and no hint is given", async () => {
  await withExternalAi(true, async () => {
    resetRateLimits();
    sentPrompts = [];
    const project = process.env.GOOGLE_CLOUD_PROJECT;
    delete process.env.GOOGLE_CLOUD_PROJECT;
    try {
      const res = await recommend.POST(req(ACTOR));
      assert.equal(res.status, 503);
      assert.deepEqual(sentPrompts, [], "no project means no call");
      const payload = JSON.stringify(await res.json());
      assert.equal(/GOOGLE_CLOUD_PROJECT|gserviceaccount|ADC/.test(payload), false);
    } finally {
      process.env.GOOGLE_CLOUD_PROJECT = project;
    }
  });
});
