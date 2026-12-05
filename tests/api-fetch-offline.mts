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

test("the tracking page keeps the order on screen when a poll cannot connect", async () => {
  // Measured in Chromium on 23 September: with the network cut, one failed
  // 10-second poll replaced the whole order -- the handover code included --
  // with "This request is unavailable. Sign in with the account that placed
  // it". The page is open at the door, which is where signal drops. A failed
  // connection must mark the view stale, never clear it; only a refusal from
  // the server may say the order is unavailable.
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../app/track/[id]/page.tsx", import.meta.url), "utf8");
  const connect = /res\s*=\s*await\s+(?:apiFetch|\([^\n]*reachFetch[^\n]*apiFetch\))\(`\/api\/bookings\/\$\{id\}`[^;]*\);\s*\}\s*catch\s*\{([\s\S]*?)\n\s*\}/.exec(page);
  assert.ok(connect, "the booking poll no longer separates a failed connection from a refusal");
  assert.match(connect[1], /setOffline\(true\)/);
  assert.doesNotMatch(connect[1], /setBooking\(null\)/, "a dropped connection clears the order again");
});

test("registration reports a lost connection plainly and sends no identity", async () => {
  // Registration is reached before there is an account, so reachFetch -- not
  // apiFetch -- carries it: a demo session left in the browser must not ride
  // along on somebody else's sign-up.
  const { reachFetch, useSession } = await import("../lib/store");
  useSession.setState({ userId: "someone-else", email: "else@test.invalid" });
  let sent: Headers | undefined;
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    sent = new Headers(init?.headers);
    return new Response("{}");
  }) as typeof fetch;
  try {
    await reachFetch("/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    assert.equal(sent?.get("x-nowww-user-id"), null);
    assert.equal(sent?.get("x-nowww-email"), null);
    await apiFetch("/api/profile");
    assert.equal(sent?.get("x-nowww-user-id"), "someone-else", "apiFetch stopped carrying the demo identity");
  } finally { globalThis.fetch = realFetch; useSession.setState({ userId: "", email: "" }); }

  offline(new TypeError("Failed to fetch"));
  try {
    await assert.rejects(reachFetch("/api/auth/register", { method: "POST", body: "{}" }),
      (e: Error) => e.message === connectionLostMessage("POST"));
  } finally { globalThis.fetch = realFetch; }
});

test("the onboarding flows never show the browser's own words", async () => {
  // Every pilot merchant and driver starts here, usually on a phone.
  const { readFileSync } = await import("node:fs");
  for (const role of ["customer", "driver", "merchant"]) {
    const source = readFileSync(new URL(`../components/onboarding/${role}-onboarding.tsx`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /[^A-Za-z.]fetch\(/, `${role} onboarding calls fetch directly`);
    assert.match(source, /reachFetch\("\/api\/auth\/register"/, `${role} onboarding no longer registers through reachFetch`);
  }
});

test("customer-facing screens go through the shared fetch", async () => {
  // Each of these was moved on purpose and proven offline in a browser; a raw
  // fetch put back would show "Failed to fetch" again and still look fine
  // online. Admin screens are not listed yet -- see the handover.
  const { readFileSync } = await import("node:fs");
  for (const path of [
    "app/track/[id]/page.tsx", "app/orders/page.tsx", "app/chat/page.tsx",
    "app/checkout/success/page.tsx", "app/support/page.tsx",
    "app/rewards/page.tsx", "app/profile/page.tsx",
    "components/pay/credit-panel.tsx", "components/chat/chat-open-button.tsx",
    "components/chat/chat-thread.tsx", "components/map/live-map.tsx",
    "components/onboarding/customer-onboarding.tsx",
    "components/onboarding/driver-onboarding.tsx",
    "components/onboarding/merchant-onboarding.tsx",
  ]) {
    const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /(^|[^A-Za-z.])fetch\(/m, `${path} calls fetch directly`);
  }
});

test("no operator screen calls fetch directly", async () => {
  // The operator approves applicants and sends payouts from these screens. On
  // a lost connection "Failed to fetch" after pressing Send reads like a
  // failure, and the natural response is to press it again; the shared wording
  // says we cannot tell and to check first. Walks the folders, so a new admin
  // screen is covered without being listed.
  const { readdirSync, readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const root = new URL("..", import.meta.url).pathname;
  const walk = (dir: string): string[] => readdirSync(join(root, dir), { withFileTypes: true })
    .flatMap((e) => e.isDirectory() ? walk(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []);
  const files = [...walk("app/admin"), ...walk("components/admin")];
  assert.ok(files.length >= 15, `only ${files.length} admin files found; the walk is broken`);
  for (const path of files) {
    assert.doesNotMatch(readFileSync(join(root, path), "utf8"), /(^|[^A-Za-z.])fetch\(/m, `${path} calls fetch directly`);
  }
});

test("the live map keeps the General's pin when a poll cannot connect", async () => {
  // Measured in Chromium with a stand-in map style on 23 September: one
  // failed location poll removed the driver's pin and said location updates
  // were unavailable -- at the door, where signal drops. A lost connection
  // must dim the pin and date it; only a refusal from the server clears it.
  const { readFileSync } = await import("node:fs");
  const map = readFileSync(new URL("../components/map/live-map.tsx", import.meta.url), "utf8");
  const poll = /response\s*=\s*await\s*apiFetch\(`\/api\/drivers\/live[^;]*;\s*\}\s*catch\s*\{([^\n]*)\}/.exec(map);
  assert.ok(poll, "the location poll no longer separates a lost connection from a refusal");
  assert.match(poll[1], /apply\(\{kind:"offline"\}\);\s*return;/);
  const lost = /if\s*\(!snapshot\s*\|\|\s*snapshot\.kind\s*===\s*"offline"\)\s*\{([\s\S]*?)\n\s*\}/.exec(map);
  assert.ok(lost, "the shared tracking snapshot no longer has a distinct offline branch");
  assert.doesNotMatch(lost[1], /\.remove\(\)|drivers\.current\.clear\(\)/, "a lost connection removes the pin again");
  assert.match(lost[1], /style\.opacity\s*=\s*"0\.45"/);
  assert.match(lost[1], /No connection/);
});
