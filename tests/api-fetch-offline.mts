import assert from "node:assert/strict";
import test from "node:test";

/**
 * A dropped connection, as the web app's shared fetch reports it.
 *
 * The browser's own words -- "Failed to fetch", "Load failed" -- reached the
 * screen through every `error.message`. The mobile app had the same defect and
 * the same fix; this keeps the two saying the same thing.
 */
const { apiFetch, connectionLostMessage } = await import("../lib/store");

const realFetch = globalThis.fetch;
function offline(error: unknown) {
  globalThis.fetch = (async () => { throw error; }) as typeof fetch;
}

test("a lost read says so plainly, never in the browser's words", async () => {
  offline(new TypeError("Failed to fetch"));
  try {
    await assert.rejects(apiFetch("/api/vendors/catalog"), (e: Error) => {
      assert.equal(e.message, "No connection. Check your signal and try again.");
      assert.doesNotMatch(e.message, /fetch|load failed|networkerror/i);
      return true;
    });
  } finally { globalThis.fetch = realFetch; }
});

test("a lost write says to check, because it may have gone through", async () => {
  offline(new TypeError("Load failed"));
  try {
    await assert.rejects(apiFetch("/api/agent/confirm", { method: "POST", body: "{}" }),
      (e: Error) => /cannot tell whether that went through/.test(e.message));
  } finally { globalThis.fetch = realFetch; }
});

test("a deliberate cancel is still a cancel", async () => {
  offline(new DOMException("aborted", "AbortError"));
  try {
    await assert.rejects(apiFetch("/api/x"), (e: Error) => e.name === "AbortError");
  } finally { globalThis.fetch = realFetch; }
});

test("an answer, even an error answer, is passed through untouched", async () => {
  globalThis.fetch = (async () => new Response(JSON.stringify({ error: "Merchants only" }), { status: 403 })) as typeof fetch;
  try {
    const res = await apiFetch("/api/vendors/products");
    assert.equal(res.status, 403);
  } finally { globalThis.fetch = realFetch; }
});

test("the two wordings match the mobile app's", async () => {
  const { readFileSync } = await import("node:fs");
  const mobile = readFileSync(new URL("../mobile/src/request.ts", import.meta.url), "utf8");
  assert.ok(mobile.includes(connectionLostMessage("GET")));
  assert.ok(mobile.includes(connectionLostMessage("POST")));
});
