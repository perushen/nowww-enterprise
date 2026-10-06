import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

/**
 * Delivering a one-time code over WhatsApp.
 *
 * Two things are being protected. A code and a phone number must not end up in
 * a log or an error -- the first is a credential and the second is personal
 * information under POPIA. And a code that was not delivered must never be
 * reported as delivered, because the failure mode is a person staring at a
 * form that will never accept anything.
 */

type Call = { url: string; body: Record<string, unknown> };
let calls: Call[] = [];
let reply: { status: number; payload: unknown } = { status: 200, payload: { messages: [{ id: "wamid.x" }] } };

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith("https://graph.facebook.com")) {
    calls.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify(reply.payload), {
      status: reply.status, headers: { "content-type": "application/json" },
    });
  }
  return realFetch(input, init);
}) as typeof fetch;

function configured() {
  Object.assign(process.env, {
    WHATSAPP_PHONE_NUMBER_ID: "111222333",
    WHATSAPP_ACCESS_TOKEN: "EAA-test-token",
  });
}
function unconfigured() {
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  delete process.env.WHATSAPP_ACCESS_TOKEN;
}

const { whatsappNumber, sendWhatsAppTemplate, sendWhatsAppReply, WHATSAPP_REPLY_LIMIT } = await import("../lib/messaging/whatsapp");
const { deliverOtp, otpDeliveryConfigured } = await import("../lib/messaging/otp-delivery");

const NUMBER = "+27821234567";
const CODE = "482913";

test("an excessive reply retains its final website link and ordering disclaimer", async () => {
  configured(); calls = []; reply = { status: 200, payload: {} };
  const tail = "Review on https://nowww.example/merchants/shop. Nothing was ordered.";
  const verdict = await sendWhatsAppReply({ phone: NUMBER, text: "Details ".repeat(3000) + "\n\n" + tail });
  assert.equal(verdict.ok, true);
  assert.equal(calls.length, 3);
  const last = calls.at(-1)!.body.text as { body: string };
  assert.match(last.body, /More detail omitted/); assert.ok(last.body.endsWith(tail));
  assert.ok(last.body.length <= WHATSAPP_REPLY_LIMIT);
});

test("a supported-version pin is configurable, and malformed routing cannot send", async () => {
  configured(); calls = []; reply = { status: 200, payload: {} };
  process.env.WHATSAPP_API_VERSION = "v21.0";
  try {
    assert.equal((await sendWhatsAppReply({ phone: NUMBER, text: "Hello" })).ok, true);
    assert.match(calls[0].url, /\/v21\.0\//);
    for (const version of ["v21.0/other", "https://other.example", "../v21.0"]) {
      process.env.WHATSAPP_API_VERSION = version; calls = [];
      assert.equal((await sendWhatsAppReply({ phone: NUMBER, text: "Hello" })).ok, false);
      assert.equal(calls.length, 0);
    }
  } finally { delete process.env.WHATSAPP_API_VERSION; }
});

test("a South African number is normalised however it was typed", () => {
  for (const typed of ["+27821234567", "0821234567", "082 123 4567", "27821234567", "(082) 123-4567"]) {
    assert.equal(whatsappNumber(typed), "27821234567", typed);
  }
});

test("a number that cannot be read is refused rather than guessed at", () => {
  // A wrong destination for a one-time code is somebody else's code.
  for (const bad of ["", "12345", "not a number", "0821234", "+27 82 123 456789012345"]) {
    assert.equal(whatsappNumber(bad), null, bad);
  }
});

test("with no channel configured, nothing is sent and nothing is claimed", async () => {
  unconfigured();
  calls = [];
  assert.equal(otpDeliveryConfigured(), false);
  const result = await deliverOtp({ phone: NUMBER, code: CODE, purpose: "signIn" });
  assert.equal(result.delivered, false);
  assert.equal(result.retryable, false, "a missing channel is not fixed by trying again");
  assert.equal(calls.length, 0, "it reached for the network with nothing to reach with");
});

test("a sign-in code goes out as an approved template, with the code in the copy button", async () => {
  configured();
  calls = [];
  reply = { status: 200, payload: { messages: [{ id: "wamid.x" }] } };

  const result = await deliverOtp({ phone: NUMBER, code: CODE, purpose: "signIn" });
  assert.equal(result.delivered, true);
  assert.equal(result.channel, "whatsapp");
  assert.equal(calls.length, 1);

  const body = calls[0].body as {
    to: string; type: string;
    template: { name: string; components: Array<{ type: string; sub_type?: string; parameters: Array<{ text: string }> }> };
  };
  assert.equal(body.to, "27821234567", "the plus is not sent; Meta rejects it");
  assert.equal(body.type, "template", "free text would fail outside the 24-hour window");
  const button = body.template.components.find((c) => c.type === "button");
  assert.equal(button?.parameters[0].text, CODE, "the copy button makes it one tap");
});

test("a failure a person must fix is not reported as retryable", async () => {
  configured();
  // Meta's code for a template that is missing or does not match what was
  // approved. Retrying sends the same rejected message again.
  reply = { status: 400, payload: { error: { code: 132000, message: `Template mismatch for ${NUMBER}` } } };
  const result = await deliverOtp({ phone: NUMBER, code: CODE, purpose: "signIn" });
  assert.equal(result.delivered, false);
  assert.equal(result.retryable, false);
  assert.match(String(result.reason), /template/i);
});

test("a rate limit and an outage are retryable, because they pass", async () => {
  configured();
  for (const payload of [
    { status: 429, payload: { error: { code: 130429 } } },
    { status: 503, payload: { error: { code: 1 } } },
  ]) {
    reply = payload;
    const result = await deliverOtp({ phone: NUMBER, code: CODE, purpose: "signIn" });
    assert.equal(result.delivered, false);
    assert.equal(result.retryable, true, JSON.stringify(payload));
  }
});

test("a number that is not on WhatsApp is not retried forever", async () => {
  configured();
  reply = { status: 400, payload: { error: { code: 131026 } } };
  const verdict = await sendWhatsAppTemplate({ phone: NUMBER, template: "t", variables: [CODE] });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.unreachable, true);
  assert.equal(verdict.retryable, false);
});

test("neither the code nor the number ever appears in a result", async () => {
  configured();
  // Meta echoes the destination number in its error text. It is read for the
  // code and discarded, so an operator reading a log never sees either.
  for (const payload of [
    { status: 400, payload: { error: { code: 132000, message: `Template failed for ${NUMBER} with ${CODE}` } } },
    { status: 401, payload: { error: { code: 190, message: `token bad for ${NUMBER}` } } },
    { status: 500, payload: { error: { message: `server error ${CODE}` } } },
  ]) {
    reply = payload;
    const result = await deliverOtp({ phone: NUMBER, code: CODE, purpose: "signIn" });
    const text = JSON.stringify(result);
    assert.equal(text.includes(CODE), false, `the code leaked: ${text}`);
    assert.equal(text.includes("821234567"), false, `the number leaked: ${text}`);
    assert.equal(text.includes("27821234567"), false, `the number leaked: ${text}`);
  }
});

test("the transport writes nothing to a log, because everything it holds is sensitive", () => {
  const source = readFileSync(new URL("../lib/messaging/whatsapp.ts", import.meta.url).pathname, "utf8");
  assert.equal(/console\.(log|info|warn|error|debug)/.test(source), false,
    "a log call was added to a file that holds phone numbers and one-time codes");
  const delivery = readFileSync(new URL("../lib/messaging/otp-delivery.ts", import.meta.url).pathname, "utf8");
  assert.equal(/console\./.test(delivery), false, "a log call was added to the delivery layer");
});

/**
 * Noah's replies. Free text is allowed only as an answer inside the window a
 * customer's own message opens, which is the one thing this send is used for.
 */
test("a reply goes out as plain text to the number that wrote in, without a link preview", async () => {
  configured();
  calls = [];
  reply = { status: 200, payload: { messages: [{ id: "wamid.r" }] } };
  const result = await sendWhatsAppReply({ phone: "27821234567", text: "  Hi, I'm Noah.  " });
  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.type, "text");
  assert.equal(calls[0].body.to, "27821234567");
  assert.deepEqual(calls[0].body.text, { body: "Hi, I'm Noah.", preview_url: false });
});

test("a reply longer than Meta accepts is cut, not refused", async () => {
  configured();
  calls = [];
  reply = { status: 200, payload: {} };
  // One unbroken line, the worst case: it can only be cut mid-line.
  await sendWhatsAppReply({ phone: NUMBER, text: "x".repeat(WHATSAPP_REPLY_LIMIT + 500) });
  assert.equal((calls[0].body.text as { body: string }).body.length, WHATSAPP_REPLY_LIMIT);
});

test("a long answer arrives whole, in order, as several messages split between paragraphs", async () => {
  configured();
  calls = [];
  reply = { status: 200, payload: {} };
  // What a long meal plan looks like: many short lines, and the pay link and
  // the not-an-order line last -- the part a cut used to take off.
  const store = (n: number) => [`Store ${n}`, ...Array.from({ length: 40 }, (_, i) => `• 1 × Item ${n}.${i} — R 19,99 (price not confirmed)`)].join("\n");
  const text = [store(1), store(2), store(3), "Review and pay: https://nowww.example/merchants/v1\nNothing is ordered until you review it and pay on NOWWW."].join("\n\n");
  assert.ok(text.length > WHATSAPP_REPLY_LIMIT);
  const result = await sendWhatsAppReply({ phone: NUMBER, text });
  assert.equal(result.ok, true);
  const bodies = calls.map((c) => (c.body.text as { body: string }).body);
  assert.ok(bodies.length > 1, "a long answer was sent as one message");
  for (const body of bodies) assert.ok(body.length <= WHATSAPP_REPLY_LIMIT, `a part of ${body.length} characters would be refused`);
  assert.match(bodies.at(-1)!, /Review and pay: .*\nNothing is ordered/, "the pay link was cut off the end");
  assert.equal(bodies.join("\n\n"), text, "a split lost or reordered part of the answer");
  assert.ok(bodies.slice(0, -1).every((b) => /^Store \d/.test(b) || b.startsWith("•")), "a part began mid-line");
});

test("a failed part stops the rest, so a second half never arrives on its own", async () => {
  configured();
  calls = [];
  reply = { status: 500, payload: {} };
  const text = ["a".repeat(3000), "b".repeat(3000)].join("\n\n");
  const result = await sendWhatsAppReply({ phone: NUMBER, text });
  assert.equal(result.ok, false);
  assert.equal(calls.length, 1);
});

test("nothing is sent when there is nothing to say, or nowhere to say it", async () => {
  configured();
  calls = [];
  assert.equal((await sendWhatsAppReply({ phone: NUMBER, text: "   " })).ok, false);
  assert.equal((await sendWhatsAppReply({ phone: "12", text: "hello" })).unreachable, true);
  unconfigured();
  assert.equal((await sendWhatsAppReply({ phone: NUMBER, text: "hello" })).ok, false);
  assert.equal(calls.length, 0, "a reply was sent with nothing to say, no number or no configuration");
});

test("a reply outside the customer's window is unreachable, and its failure names nobody", async () => {
  configured();
  // 131047: more than 24 hours since the customer last wrote. Retrying cannot help.
  reply = { status: 400, payload: { error: { code: 131047, message: `Re-engagement message to ${NUMBER}` } } };
  const result = await sendWhatsAppReply({ phone: NUMBER, text: "Your order is ready" });
  assert.equal(result.unreachable, true);
  assert.equal(result.retryable, false);
  assert.equal(JSON.stringify(result).includes("821234567"), false, "the number leaked into the verdict");
});
