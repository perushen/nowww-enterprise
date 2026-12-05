import assert from "node:assert/strict";
import test from "node:test";
import { authCallbackDestination } from "../lib/auth/callback";
import { authMessage, callbackErrorMessage } from "../lib/auth/messages";

const success = { data: { session: { access_token: "isolated-test" }, user: { email_confirmed_at: "2026-09-13" } }, error: null };
function client(result: unknown = success) {
  const calls: unknown[] = [];
  const auth = {
    exchangeCodeForSession: async (code: string) => { calls.push({ code }); return result; },
    verifyOtp: async (input: unknown) => { calls.push(input); return result; },
  };
  return { auth: auth as never, calls };
}
test("PKCE and email-token callbacks verify before continuing to the requested page", async () => {
  const pkce = client();
  assert.equal(await authCallbackDestination(new URLSearchParams({code:"test-code",next:"/orders"}),pkce.auth),"/auth/complete?next=%2Forders");
  assert.deepEqual(pkce.calls,[{code:"test-code"}]);
  const email = client();
  assert.equal(await authCallbackDestination(new URLSearchParams({token_hash:"test-hash",type:"email",next:"/ride?resume=1"}),email.auth),"/auth/complete?next=%2Fride%3Fresume%3D1");
  assert.deepEqual(email.calls,[{token_hash:"test-hash",type:"email"}]);
});
test("malformed, unsupported and provider-error callbacks never authenticate", async () => {
  for (const query of ["", "token_hash=x&type=recovery", "token_hash=x&type=sms", "code=x&token_hash=y&type=email", "error=access_denied&code=x"]) {
    const stub = client();
    assert.match(await authCallbackDestination(new URLSearchParams(query),stub.auth),/^\/auth\/sign-in\?error=/);
    assert.equal(stub.calls.length,0);
  }
});
test("callbacks reject unverified identities and missing sessions and restrict redirects", async () => {
  // No session at all: nothing was established, and there is nothing to say
  // beyond that it failed.
  assert.match(
    await authCallbackDestination(new URLSearchParams("code=x"),
      client({ data: { session: null, user: { email_confirmed_at: "date" } }, error: null }).auth),
    /error=auth/);

  /**
   * A session, but no verified email. Still refused -- that check is what
   * stops an unverified address landing on somebody else's account -- but
   * reported as its own cause, because it is the one an operator would
   * otherwise misdiagnose. X routinely returns no email, so this failure means
   * a provider scope, not a wrong client secret.
   */
  assert.match(
    await authCallbackDestination(new URLSearchParams("code=x"),
      client({ data: { session: {}, user: {} }, error: null }).auth),
    /error=email/);
  assert.ok(callbackErrorMessage("email"), "the email refusal has no message");
  assert.match(String(callbackErrorMessage("email")), /verified email/);
  assert.equal(await authCallbackDestination(new URLSearchParams({code:"x",next:"https://evil.invalid"}),client().auth),"/auth/complete?next=%2F");
});
test("expired links and missing PKCE browser state have actionable errors", async () => {
  for(const [code,reason] of [["otp_expired","expired"],["bad_code_verifier","browser"],["flow_state_not_found","browser"]]) {
    const result=await authCallbackDestination(new URLSearchParams("code=x&next=%2Forders"),client({data:{},error:{code}}).auth);
    assert.equal(result,`/auth/sign-in?error=${reason}&next=%2Forders`);
    assert.ok(callbackErrorMessage(reason));
  }
});
test("send failures explain limits and delivery problems without exposing provider details", () => {
  assert.match(authMessage({code:"over_email_send_rate_limit"}),/sending limit/);
  assert.match(authMessage({status:429}),/Wait/);
  assert.match(authMessage({code:"email_address_not_authorized"}),/not yet available/);
  assert.match(authMessage({message:"Error sending SMTP secret details"}),/couldn't send/);
  assert.doesNotMatch(authMessage({message:"sensitive diagnostic"}),/sensitive/);
});

/**
 * The two token types a magic link actually arrives as.
 *
 * `signInWithOtp` is called with `shouldCreateUser: true`, so Supabase sends a
 * Magic Link email to an existing account (`type=magiclink`) and a Confirm
 * Signup email to a new one (`type=signup`). Both must verify, and only
 * `type=email` was covered -- so a template switched to the token_hash flow
 * would have been resting on an untested branch, and a regression in either
 * type would have locked out exactly one half of the user base.
 *
 * The token_hash flow matters because PKCE cannot survive being opened in a
 * different browser: the code verifier lives in the storage of the browser that
 * requested the link, and on a phone the link is usually opened inside a mail
 * app's own webview. token_hash is verified entirely server-side, so it works
 * wherever the link is opened.
 */
test("both magic-link token types verify, because a link arrives as either", async () => {
  for (const type of ["magiclink", "signup"]) {
    const stub = client();
    assert.equal(
      await authCallbackDestination(new URLSearchParams({ token_hash: "hash", type, next: "/orders" }), stub.auth),
      "/auth/complete?next=%2Forders",
      `type=${type} did not verify`,
    );
    assert.deepEqual(stub.calls, [{ token_hash: "hash", type }]);
  }
});

test("a token_hash link cannot fail the way a PKCE one does", async () => {
  // The whole reason to move the templates: there is no browser state to be
  // missing, so the failure that sends people back to sign-in cannot arise.
  const stub = client({ data: {}, error: { code: "flow_state_not_found" } });
  const result = await authCallbackDestination(new URLSearchParams("token_hash=h&type=magiclink"), stub.auth);
  // If the provider somehow still reports it, it is still reported honestly
  // rather than as a generic failure.
  assert.match(result, /error=browser/);
});

test("with no page asked for, the callback says so, so a merchant or a General can be sent to their own console", async () => {
  assert.equal(await authCallbackDestination(new URLSearchParams({ code: "x" }), client().auth), "/auth/complete");
  // A page that was asked for still wins, and a hostile one is still refused.
  assert.equal(await authCallbackDestination(new URLSearchParams({ code: "x", next: "/orders" }), client().auth), "/auth/complete?next=%2Forders");
});
