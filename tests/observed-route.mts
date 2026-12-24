import assert from "node:assert/strict";
import test from "node:test";

/**
 * The wrapper has one job on the worst day: when a handler throws, the caller
 * must get something they can quote and nothing they should not see, and the
 * reason must be written down exactly once.
 */

const { observed } = await import("../lib/observed-route.js");

async function capture(run: () => Promise<Response>): Promise<{ response: Response; lines: string[] }> {
  const lines: string[] = [];
  const origLog = console.log;
  const origError = console.error;
  console.log = (...a: unknown[]) => void lines.push(String(a[0]));
  console.error = (...a: unknown[]) => void lines.push(String(a[0]));
  try {
    const response = await run();
    return { response, lines };
  } finally {
    console.log = origLog;
    console.error = origError;
  }
}

test("a successful response is tagged and timed", async () => {
  const handler = observed("/api/thing", async () => new Response("{}", { status: 200 }));
  const { response, lines } = await capture(() => Promise.resolve(handler(new Request("https://x/api/thing"), {})));
  assert.match(response.headers.get("x-request-id") ?? "", /^[0-9a-f-]{36}$/);
  const line = JSON.parse(lines[0]!) as Record<string, unknown>;
  assert.equal(line.event, "request");
  assert.equal(line.status, 200);
  assert.equal(line.route, "/api/thing");
  assert.equal(typeof line.ms, "number");
});

test("a thrown handler becomes a 500 that quotes a reference, not the reason", async () => {
  const handler = observed("/api/boom", async () => {
    throw new Error("connect ECONNREFUSED 10.0.0.4:5432 while charging 0821112222");
  });
  const { response, lines } = await capture(() => Promise.resolve(handler(new Request("https://x/api/boom"), {})));

  assert.equal(response.status, 500);
  const body = (await response.json()) as { error: string; reference: string };
  assert.ok(body.reference, "no reference was returned to the caller");
  assert.equal(body.reference, response.headers.get("x-request-id"));

  // The caller learns nothing about the internals.
  assert.ok(!body.error.includes("ECONNREFUSED"));
  assert.ok(!body.error.includes("10.0.0.4"));
  assert.ok(!body.error.includes("0821112222"));

  // The operator learns the reason, but still not the customer's number.
  const line = lines.find((l) => l.includes("request_failed"));
  assert.ok(line, "the failure was not logged");
  assert.ok(line.includes("ECONNREFUSED"), "the reason was lost, which defeats the point");
  assert.ok(!line.includes("0821112222"), "a phone number reached the log through an error message");
  assert.ok(line.includes(body.reference), "the log line cannot be found from the reference");
});

test("a failure is logged once, not once per layer", async () => {
  const handler = observed("/api/boom", async () => {
    throw new Error("nope");
  });
  const { lines } = await capture(() => Promise.resolve(handler(new Request("https://x/api/boom"), {})));
  assert.equal(lines.length, 1, `expected one line, got ${lines.length}`);
});

test("a 4xx is a warning and a 5xx is an error, so a console filter is useful", async () => {
  const notFound = observed("/api/x", async () => new Response("{}", { status: 404 }));
  const broken = observed("/api/x", async () => new Response("{}", { status: 503 }));
  const a = await capture(() => Promise.resolve(notFound(new Request("https://x/api/x"), {})));
  const b = await capture(() => Promise.resolve(broken(new Request("https://x/api/x"), {})));
  assert.equal((JSON.parse(a.lines[0]!) as { level: string }).level, "warn");
  assert.equal((JSON.parse(b.lines[0]!) as { level: string }).level, "error");
});

test("an upstream request id is carried through so one trace spans both hops", async () => {
  const handler = observed("/api/x", async () => new Response("{}", { status: 200 }));
  const req = new Request("https://x/api/x", { headers: { "x-request-id": "upstream1234" } });
  const { response } = await capture(() => Promise.resolve(handler(req, {})));
  assert.equal(response.headers.get("x-request-id"), "upstream1234");
});

test("a forged request id is not carried through", async () => {
  const handler = observed("/api/x", async () => new Response("{}", { status: 200 }));
  const req = new Request("https://x/api/x", { headers: { "x-request-id": "aaaaaaaa injected=yes" } });
  const { response } = await capture(() => Promise.resolve(handler(req, {})));
  assert.notEqual(response.headers.get("x-request-id"), "aaaaaaaa injected=yes");
});

test("the route context is passed through untouched", async () => {
  const handler = observed("/api/x/[id]", async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
    const { id } = await ctx.params;
    return new Response(JSON.stringify({ id }), { status: 200 });
  });
  // Match Next's route validator: the second argument must not allow undefined.
  const contextRequired: undefined extends Parameters<typeof handler>[1] ? false : true = true;
  assert.equal(contextRequired, true);
  const { response } = await capture(() =>
    Promise.resolve(handler(new Request("https://x/api/x/7"), { params: Promise.resolve({ id: "7" }) })),
  );
  assert.deepEqual(await response.json(), { id: "7" });
});

test("a handler logs under the same id the caller is told to quote", async () => {
  // Before the id was passed in, a handler wanting its own log line had to read
  // it back off `req.headers` — and Next's request headers are read-only, so
  // the wrapper could never put it there. Three handlers were logging
  // `requestId: "unknown"`, which is the one value that cannot be searched for.
  const { logEvent } = await import("../lib/observability.js");
  const handler = observed("/api/thing", async (_req, _ctx, requestId) => {
    logEvent("error", "handler_said_so", { requestId, route: "/api/thing", reason: "a reason" });
    return new Response(JSON.stringify({ error: "generic" }), { status: 400 });
  });
  const { response, lines } = await capture(() =>
    Promise.resolve(handler(new Request("https://x/api/thing", { method: "POST" }), {})),
  );

  const reference = response.headers.get("x-request-id") ?? "";
  assert.match(reference, /^[0-9a-f-]{36}$/);

  const own = lines.map((l) => JSON.parse(l)).find((l) => l.event === "handler_said_so");
  assert.ok(own, "the handler's own line was not written");
  assert.equal(own.requestId, reference, "the log and the reference name different requests");
  assert.notEqual(own.requestId, "unknown");

  // And the wrapper's line agrees, so one search finds both.
  const wrapper = lines.map((l) => JSON.parse(l)).find((l) => l.event === "request");
  assert.equal(wrapper.requestId, reference);
});

test("a handler that ignores the extra argument still compiles and runs", async () => {
  // The parameter is additive: nineteen existing handlers take (req) or
  // (req, ctx) and must keep working untouched.
  const handler = observed("/api/thing", async (req: Request) => new Response(req.method, { status: 200 }));
  const { response } = await capture(() =>
    Promise.resolve(handler(new Request("https://x/api/thing", { method: "POST" }))),
  );
  assert.equal(await response.text(), "POST");
});

test("a static request-id handler permits an omitted context", async () => {
  const handler = observed("/api/thing", async (_req: Request, _ctx: unknown, requestId: string) =>
    new Response(requestId, { status: 200 }),
  );
  const { response } = await capture(() => handler(new Request("https://x/api/thing")));
  assert.equal(await response.text(), response.headers.get("x-request-id"));
});
