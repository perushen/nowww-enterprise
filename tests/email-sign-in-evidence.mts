import { test } from "node:test";
import assert from "node:assert/strict";
import { wasEmailRoundTrip, succeeded } from "../lib/auth/callback";

/**
 * The point of this evidence is to tell a deployment where email works from
 * one where it silently does not. That distinction is only worth anything if
 * an OAuth sign-in cannot be mistaken for an email one -- otherwise a single
 * Google sign-in marks email as proven forever, and the first thing anybody
 * checks during a failed onboarding reads green.
 */

const q = (s: string) => new URLSearchParams(s);

test("a token_hash from an email template counts", () => {
  for (const type of ["email", "signup", "magiclink"]) {
    assert.equal(wasEmailRoundTrip(q(`token_hash=abc&type=${type}`)), true, type);
  }
});

test("a magic link under PKCE counts, via the marker the sign-in page adds", () => {
  // No token_hash: Supabase returns `code` here, exactly as OAuth does.
  assert.equal(wasEmailRoundTrip(q("code=xyz&via=email")), true);
});

test("an OAuth code is NOT counted as email", () => {
  // This is the whole reason the marker exists. A Google, Apple or X sign-in
  // arrives as a bare `code` and proves nothing whatsoever about email.
  assert.equal(wasEmailRoundTrip(q("code=xyz")), false);
  assert.equal(wasEmailRoundTrip(q("code=xyz&next=%2Faccount")), false);
});

test("a recovery or invite token is not a sign-in we are measuring", () => {
  assert.equal(wasEmailRoundTrip(q("token_hash=abc&type=recovery")), false);
  assert.equal(wasEmailRoundTrip(q("token_hash=abc")), false);
});

test("nothing at all is not evidence", () => {
  assert.equal(wasEmailRoundTrip(q("")), false);
  assert.equal(wasEmailRoundTrip(q("error=access_denied")), false);
});

test("only a completed session counts as success", () => {
  assert.equal(succeeded("/auth/complete?next=%2F"), true);
  // Every failure path returns to sign-in, and a failed attempt proves the
  // opposite of what is being recorded.
  assert.equal(succeeded("/auth/sign-in?error=expired&next=%2F"), false);
  assert.equal(succeeded("/auth/sign-in?error=browser&next=%2F"), false);
  assert.equal(succeeded("/auth/sign-in?error=email&next=%2F"), false);
});

test("the receipt module never logs an address, a token or a user", async () => {
  // POPIA, and the module's own promise. Asserted rather than intended.
  const src = await (await import("node:fs/promises")).readFile(
    new URL("../lib/auth/sign-in-receipt.ts", import.meta.url), "utf8");
  assert.equal(/console\./.test(src), false, "the receipt module must not log");
  for (const leak of ["email:", "userId", "token_hash", "address"]) {
    assert.equal(src.includes(`${leak} `), false, `must not carry ${leak}`);
  }
});
