import assert from "node:assert/strict";
import test from "node:test";
import { privilegedMfa } from "../lib/auth/privileged-mfa";
import type { Identity } from "../lib/auth/identity";

const identity: Identity = { userId: "operator", role: "ADMIN", email: "operator@example.invalid", name: "Operator", phone: "", mode: "supabase", supabaseId: "auth-operator" };
const token = (claims: object) => "header." + Buffer.from(JSON.stringify(claims)).toString("base64url") + ".signature";
const request = (claims: object) => new Request("https://nowww.invalid/api/admin/products/evidence", { headers: { authorization: "Bearer " + token(claims) } });
const claims = { sub: "auth-operator", aal: "aal2", exp: Math.floor(Date.now() / 1000) + 60 };

test("decoded AAL2 is never trusted when the auth service rejects that exact token", async () => {
  Object.assign(globalThis, { supabaseAuth: { fromToken: async () => null } });
  assert.equal(await privilegedMfa(request(claims), identity), false);
});
test("MFA requires a confirmed, matching subject, current expiry and AAL2", async () => {
  let confirmed = true;
  Object.assign(globalThis, { supabaseAuth: { fromToken: async (raw: string) => {
    assert.equal(raw.split(".").length, 3);
    return { id: "auth-operator", email: identity.email, emailConfirmed: confirmed };
  } } });
  assert.equal(await privilegedMfa(request(claims), identity), true);
  for (const invalid of [{ ...claims, sub: "other" }, { ...claims, aal: "aal1" }, { ...claims, exp: 0 }]) assert.equal(await privilegedMfa(request(invalid), identity), false);
  confirmed = false;
  assert.equal(await privilegedMfa(request(claims), identity), false);
  assert.equal(await privilegedMfa(request(claims), { ...identity, supabaseId: "other" }), false);
  assert.equal(await privilegedMfa(request(claims), { ...identity, mode: "whatsapp" }), false);
});
