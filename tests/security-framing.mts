import assert from "node:assert/strict";
import test from "node:test";
import config from "../next.config";

test("every NOWWW page rejects hostile framing while auth retains privacy headers", async () => {
  const resolved = (config as unknown as { default?: typeof config }).default ?? config;
  const rules = await resolved.headers!();
  const global = rules.find(rule => rule.source === "/:path*");
  assert.ok(global, "merchant and admin actions must be protected, not only sign-in");
  const headers = Object.fromEntries(global.headers.map(header => [header.key.toLowerCase(), header.value]));
  assert.equal(headers["x-frame-options"], "DENY");
  assert.equal(headers["content-security-policy"], "frame-ancestors 'none'");
  const auth = rules.find(rule => rule.source === "/auth/:path*");
  assert.ok(auth);
  assert.equal(auth.headers.find(header => header.key === "Cache-Control")?.value, "no-store");
  assert.equal(auth.headers.find(header => header.key === "Referrer-Policy")?.value, "no-referrer");
});
