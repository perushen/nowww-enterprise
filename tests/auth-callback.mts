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
  for(const data of [{session:null,user:{email_confirmed_at:"date"}},{session:{},user:{}}]) {
    assert.match(await authCallbackDestination(new URLSearchParams("code=x"),client({data,error:null}).auth),/error=auth/);
  }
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
