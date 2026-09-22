import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { OAUTH_PROVIDERS, oauthErrorMessage, providerLabel } from "../lib/auth/oauth";

/**
 * Signing in with Google, Apple and X.
 *
 * X was absent entirely: the handler's parameter was typed `"google" | "apple"`
 * and the page hardcoded two buttons, so there was nothing to fix so much as
 * nothing to call. The other two collapsed every failure into one sentence.
 */

test("all three providers are offered, X included", () => {
  assert.deepEqual(OAUTH_PROVIDERS.map((p) => p.id), ["google", "apple", "twitter"]);
  assert.deepEqual(OAUTH_PROVIDERS.map((p) => p.label), ["Google", "Apple", "X"]);
});

test("X is sent to Supabase as twitter, which is still its API name", () => {
  // Sending "x" fails with an error that reads as though the provider were
  // merely disabled, which would send somebody to the dashboard to turn on
  // something already on.
  const x = OAUTH_PROVIDERS.find((p) => p.label === "X");
  assert.equal(x?.id, "twitter");
  assert.equal(providerLabel("twitter"), "X");
});

test("the page renders from the list, so a provider cannot be half-added", () => {
  // The buttons were hardcoded, which is how X came to be missing from a page
  // whose handler could have opened it.
  const page = readFileSync(new URL("../app/auth/sign-in/page.tsx", import.meta.url).pathname, "utf8");
  assert.ok(page.includes("OAUTH_PROVIDERS.map"), "the page hardcodes its provider buttons again");
  for (const label of ["Continue with Google", "Continue with Apple"]) {
    assert.equal(page.includes(label), false, `${label} is hardcoded rather than rendered from the list`);
  }
});

test("a provider nobody switched on says so, and points somewhere that works", () => {
  const message = oauthErrorMessage("twitter", {
    code: "validation_failed",
    message: "Unsupported provider: provider is not enabled",
  });
  assert.match(message, /X sign-in is not available yet/);
  assert.match(message, /email/, "a customer given a dead end needs the way out named");
});

test("a blocked pop-up is not reported as the provider being broken", () => {
  const message = oauthErrorMessage("google", { message: "Popup window blocked by browser" });
  assert.match(message, /blocked the Google window/);
  assert.match(message, /pop-ups/);
});

test("a rate limit says to wait rather than to give up", () => {
  assert.match(oauthErrorMessage("apple", { status: 429 }), /Wait a moment/);
});

test("every message names its provider, so one failure does not read as all of them", () => {
  // A customer who cannot use Apple can usually use Google, and will not think
  // to try if the message sounds like sign-in itself is down.
  for (const provider of OAUTH_PROVIDERS) {
    for (const error of [
      { code: "validation_failed", message: "provider is not enabled" },
      { message: "popup blocked" },
      { status: 429 },
      new Error("something else entirely"),
      null,
    ]) {
      const message = oauthErrorMessage(provider.id, error);
      assert.ok(message.includes(provider.label),
        `${provider.label} is not named in: ${message}`);
      assert.doesNotMatch(message, /supabase|oauth|token|client_secret/i,
        `provider internals leaked: ${message}`);
    }
  }
});
