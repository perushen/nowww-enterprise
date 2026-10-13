import assert from "node:assert/strict";
import test from "node:test";
import { mobilePublicConfig } from "../lib/mobile-public-config";

const url = "https://pilotfixture.supabase.co";
const key = (role = "anon", extra = {}) => `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from(JSON.stringify({ role, iss: "supabase", exp: Math.floor(Date.now() / 1000) + 3600, ref: "pilotfixture", ...extra })).toString("base64url")}.synthetic-signature`;

test("mobile bootstrap returns the existing public project and anon credential only", () => {
  const anon = key();
  assert.deepEqual(mobilePublicConfig({ url, key: anon }), { supabaseUrl: url, supabaseAnonKey: anon });
});

test("mobile bootstrap never exposes service-role, signed-in user or opaque server credentials", () => {
  for (const credential of [key("service_role"), key("authenticated"), "sb_secret_synthetic", "not-a-client-key"]) {
    assert.equal(mobilePublicConfig({ url, key: credential }), null);
  }
});

test("mobile bootstrap rejects expired and cross-project public JWTs", () => {
  assert.equal(mobilePublicConfig({ url, key: key("anon", { exp: 1 }) }), null);
  assert.equal(mobilePublicConfig({ url, key: key("anon", { ref: "otherproject" }) }), null);
});

test("mobile bootstrap accepts publishable keys and refuses credential-bearing origins", () => {
  const publishable = "sb_publishable_synthetic_public_client_fixture_only";
  assert.deepEqual(mobilePublicConfig({ url, key: publishable }), { supabaseUrl: url, supabaseAnonKey: publishable });
  assert.equal(mobilePublicConfig({ url, key: "sb_publishable_" }), null);
  for (const origin of ["http://pilotfixture.supabase.co", "https://user:password@pilotfixture.supabase.co", `${url}?token=private`, `${url}/auth/v1`]) {
    assert.equal(mobilePublicConfig({ url: origin, key: key() }), null);
  }
});
