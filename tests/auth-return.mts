import assert from "node:assert/strict";
import test from "node:test";
import { emailReturn, emailRedirectTo } from "../lib/auth/return";
import { authRequestOrigin, sameOriginAuthRequest } from "../lib/auth/http";
import { readAuthAvailability } from "../lib/auth/settings";

test("email hashes support both new and existing users without browser state", () => {
  for (const type of ["email", "signup", "magiclink"]) {
    assert.deepEqual(emailReturn(`?token_hash=isolated&type=${type}&next=%2Forders`, ""), { kind: "hash", tokenHash: "isolated", type, next: "/orders" });
  }
});
test("default email-template fragments retain credentials in memory and restrict their destination", () => {
  const fragment = "#access_token=test-access&refresh_token=test-refresh&type=magiclink&token_type=bearer";
  assert.deepEqual(emailReturn("?next=%2Fcheckout", fragment), { kind: "session", accessToken: "test-access", refreshToken: "test-refresh", next: "/checkout" });
  assert.equal((emailReturn("?next=https%3A%2F%2Fevil.invalid", fragment) as {next:string}).next, "/");
});
test("recovery, mixed, incomplete and malformed credentials never enter email confirmation", () => {
  for (const [search, hash] of [
    ["", ""], ["?token_hash=h&type=recovery", ""], ["?code=c&token_hash=h&type=email", ""],
    ["?token_hash=h&type=email", "#access_token=a"],
    ["", "#access_token=a&refresh_token=r&token_type=bearer&type=recovery"],
    ["", "#access_token=a&token_type=bearer&type=magiclink"],
    ["", "#access_token=a&refresh_token=r&type=signup"],
  ]) assert.equal(emailReturn(search, hash).kind, "error");
  assert.deepEqual(emailReturn("", "#error=access_denied&error_code=otp_expired"), { kind: "error", reason: "expired" });
});
test("email redirect stays on the initiating host and carries a safe return target", () => {
  const url = new URL(emailRedirectTo("https://www.nowww.example", "/orders?active=1"));
  assert.equal(url.origin, "https://www.nowww.example"); assert.equal(url.pathname, "/api/auth/callback");
  assert.equal(url.searchParams.get("next"), "/orders?active=1"); assert.equal(url.searchParams.get("via"), "email");
  assert.equal(new URL(emailRedirectTo(url.origin, "//evil.invalid")).searchParams.get("next"), "/");
  assert.equal(new URL(emailRedirectTo(url.origin, null)).searchParams.has("next"), false);
});
test("auth writes refuse cross-site requests and non-JSON form submissions", () => {
  const req = (headers: Record<string,string>) => new Request("https://nowww.example/api/auth/email", { method: "POST", headers });
  assert.equal(sameOriginAuthRequest(req({origin:"https://nowww.example","content-type":"application/json"})), true);
  const invalidHeaders: Record<string, string>[] = [
    {origin:"https://evil.invalid","content-type":"application/json"},
    {origin:"https://www.nowww.example","content-type":"application/json"},
    {"content-type":"application/json"},
    {origin:"https://nowww.example","content-type":"application/x-www-form-urlencoded"},
    {origin:"https://nowww.example","content-type":"application/json","sec-fetch-site":"cross-site"},
  ];
  for (const headers of invalidHeaders) assert.equal(sameOriginAuthRequest(req(headers)), false);
});
test("signup and email availability reflect disabled features, rather than assuming they work", () => {
  assert.equal(readAuthAvailability({ external: { email: false }, disable_signup: true }).emailEnabled, false);
  assert.equal(readAuthAvailability({ external: { email: true }, disable_signup: true }).signUpEnabled, false);
  assert.equal(readAuthAvailability({ external: { email: true }, disable_signup: false }).signUpEnabled, true);
  assert.equal(readAuthAvailability({ external: [] }).status, "unavailable");
});

test("auth returns use the requested HTTP host, without trusting forwarded hosts", () => {
  const request = new Request("https://internal.example/api/auth/email", { headers: { host: "www.nowww.example", origin: "https://www.nowww.example", "content-type": "application/json", "x-forwarded-host": "evil.invalid" } });
  assert.equal(authRequestOrigin(request), "https://www.nowww.example");
  assert.equal(sameOriginAuthRequest(request), true);
  const hostile = new Request(request.url, {headers: {host: "www.nowww.example", origin: "https://evil.invalid", "content-type": "application/json"}});
  assert.equal(sameOriginAuthRequest(hostile), false);
});
