import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

/**
 * The masked line. What must never happen: either side learning the other's
 * number, a number turning up in a log or an error, or a call being claimed
 * as placed when it was not.
 */

type Call = { url: string; auth: string; body: URLSearchParams };
let calls: Call[] = [];
let reply: { status: number; body: string } = { status: 201, body: "{}" };

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith("https://api.twilio.com/")) {
    calls.push({ url, auth: String((init?.headers as Record<string, string>)?.Authorization ?? ""), body: new URLSearchParams(String(init?.body ?? "")) });
    return new Response(reply.body, { status: reply.status });
  }
  return realFetch(input, init);
}) as typeof fetch;

const configure = () => Object.assign(process.env, {
  TWILIO_ACCOUNT_SID: "AC0000000000test", TWILIO_AUTH_TOKEN: "secret-token", NOWWW_VOICE_NUMBER: "+27 10 000 0000",
});
const unconfigure = () => { delete process.env.TWILIO_ACCOUNT_SID; delete process.env.TWILIO_AUTH_TOKEN; delete process.env.NOWWW_VOICE_NUMBER; };

const { placeMaskedCall, e164, maskedCallingConfigured } = await import("../lib/voice/masked-call");

const CUSTOMER = "+27821234567";
const RESPONDER = "0831112222";

test("the caller's phone rings from NOWWW, and NOWWW's number is what the other side sees", async () => {
  configure();
  calls = []; reply = { status: 201, body: "{}" };
  const verdict = await placeMaskedCall({ caller: CUSTOMER, callee: RESPONDER, announce: "Connecting you." });
  assert.equal(verdict.ok, true);
  assert.equal(calls.length, 1);
  const { body, url, auth } = calls[0];
  assert.match(url, /\/Accounts\/AC0000000000test\/Calls\.json$/);
  assert.equal(auth, `Basic ${Buffer.from("AC0000000000test:secret-token").toString("base64")}`);
  assert.equal(body.get("To"), "+27821234567", "the person who pressed Call is not the one rung first");
  assert.equal(body.get("From"), "+27100000000");
  assert.match(body.get("Twiml")!, /<Dial callerId="\+27100000000" timeout="30"><Number>\+27831112222<\/Number><\/Dial>/,
    "the other side would see a personal number rather than NOWWW's");
});

test("nothing a caller could read carries either number", async () => {
  configure();
  for (const status of [201, 400, 401, 429, 500]) {
    reply = { status, body: JSON.stringify({ message: `Unable to dial ${CUSTOMER} or +27831112222` }) };
    const text = JSON.stringify(await placeMaskedCall({ caller: CUSTOMER, callee: RESPONDER, announce: "x" }));
    assert.equal(/8212345|8311122/.test(text), false, `HTTP ${status}: a number leaked into the verdict: ${text}`);
  }
});

test("a busy or broken provider is retryable, a refused credential is not, and neither is claimed as placed", async () => {
  configure();
  for (const [status, retryable] of [[429, true], [503, true], [401, false], [400, false]] as const) {
    reply = { status, body: "" };
    const verdict = await placeMaskedCall({ caller: CUSTOMER, callee: RESPONDER, announce: "x" });
    assert.equal(verdict.ok, false, `HTTP ${status} was reported as placed`);
    assert.equal(verdict.retryable, retryable, `HTTP ${status}`);
  }
});

test("without configuration or with an unreadable number, nothing is dialled", async () => {
  unconfigure();
  calls = [];
  assert.equal(maskedCallingConfigured(), false);
  assert.equal((await placeMaskedCall({ caller: CUSTOMER, callee: RESPONDER, announce: "x" })).ok, false);
  configure();
  assert.equal((await placeMaskedCall({ caller: "12", callee: RESPONDER, announce: "x" })).ok, false);
  assert.equal(calls.length, 0, "a call was attempted without configuration or with a bad number");
});

test("what is said to the caller cannot inject instructions into the call", async () => {
  configure();
  calls = []; reply = { status: 201, body: "{}" };
  await placeMaskedCall({ caller: CUSTOMER, callee: RESPONDER, announce: `Org <Dial>+27999999999</Dial> & "co"` });
  const twiml = calls[0].body.get("Twiml")!;
  assert.equal(twiml.match(/<Dial/g)?.length, 1, "an organisation name added a second dial");
  assert.match(twiml, /&lt;Dial&gt;/);
});

test("numbers are read the way South Africans write them, and never guessed", () => {
  assert.equal(e164("082 123 4567"), "+27821234567");
  assert.equal(e164("+27 82 123 4567"), "+27821234567");
  assert.equal(e164("27821234567"), "+27821234567");
  assert.equal(e164("+44 20 7946 0958"), "+442079460958");
  assert.equal(e164("12345"), null);
  assert.equal(e164("821234567"), null, "a number without its leading 0 was guessed at");
});

test("the calling code writes nothing to a log", () => {
  const source = readFileSync(new URL("../lib/voice/masked-call.ts", import.meta.url).pathname, "utf8");
  assert.equal(/console\./.test(source), false, "a log call was added to a file that holds phone numbers");
});
