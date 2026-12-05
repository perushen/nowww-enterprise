import assert from "node:assert/strict";
import test from "node:test";
import { createHmac } from "node:crypto";

/**
 * Messages arriving from WhatsApp, and who the platform decides is sending them.
 *
 * Anyone can find the webhook URL. The signature is the only thing separating
 * a customer from somebody posting invented orders, and a matched phone number
 * is a hint rather than a sign-in.
 */
Object.assign(process.env, {
  NODE_ENV: "test",
  WHATSAPP_APP_SECRET: "app-secret-for-tests",
  WHATSAPP_VERIFY_TOKEN: "verify-token-for-tests",
});

const {
  validWhatsAppSignature, verificationChallenge, readInboundMessages,
} = await import("../lib/messaging/whatsapp-inbound");

test("a shared app only routes the configured WABA and phone-number ID", () => {
  const payload = (account: string, number: string) => ({
    object: "whatsapp_business_account",
    entry: [{ id: account, changes: [{ field: "messages", value: {
      metadata: { phone_number_id: number },
      messages: [{ from: "27821234567", id: "wamid.routed", timestamp: "1700000000", type: "text", text: { body: "bread" } }],
    } }] }],
  });
  const routing = { phoneNumberId: "100200300", businessAccountId: "waba-1" };
  assert.equal(readInboundMessages(payload("waba-1", "100200300"), routing).length, 1);
  assert.deepEqual(readInboundMessages(payload("waba-2", "100200300"), routing), []);
  assert.deepEqual(readInboundMessages(payload("waba-1", "other-number"), routing), []);
  assert.deepEqual(readInboundMessages(JSON.parse(inbound("bread")), routing), [], "missing routing metadata must fail closed");
});

test("malformed signed payload shapes are ignored without throwing", () => {
  for (const payload of [
    { object: "whatsapp_business_account", entry: {} },
    { object: "whatsapp_business_account", entry: [null, "x", { changes: 3 }, { changes: [null, { value: { messages: {} } }, { value: { messages: [null, []] } }] }] },
  ]) assert.deepEqual(readInboundMessages(payload), []);
});

const sign = (body: string, secret = "app-secret-for-tests") =>
  "sha256=" + createHmac("sha256", secret).update(body, "utf8").digest("hex");

const inbound = (text: string, from = "27821234567", id = "wamid.1") => JSON.stringify({
  object: "whatsapp_business_account",
  entry: [{ changes: [{ value: { messages: [{ from, id, timestamp: "1700000000", type: "text", text: { body: text } }] } }] }],
});

test("a correctly signed body is accepted", () => {
  const body = inbound("hello");
  assert.equal(validWhatsAppSignature(body, sign(body)), true);
});

test("a body signed with the wrong secret, or not at all, is refused", () => {
  const body = inbound("hello");
  assert.equal(validWhatsAppSignature(body, sign(body, "someone-elses-secret")), false);
  assert.equal(validWhatsAppSignature(body, null), false);
  assert.equal(validWhatsAppSignature(body, "sha256=" + "0".repeat(64)), false);
  assert.equal(validWhatsAppSignature(body, "garbage"), false);
});

test("one altered byte invalidates the signature", () => {
  // Meta signs the bytes it sent, which is why the raw body is hashed rather
  // than a re-serialised parse -- key order alone would break it.
  const body = inbound("send me R500");
  const header = sign(body);
  assert.equal(validWhatsAppSignature(body.replace("R500", "R900"), header), false);
});

test("the registration handshake answers only a matching token", () => {
  const params = new URLSearchParams({
    "hub.mode": "subscribe", "hub.verify_token": "verify-token-for-tests", "hub.challenge": "12345",
  });
  assert.equal(verificationChallenge(params), "12345");

  for (const wrong of ([
    { "hub.mode": "subscribe", "hub.verify_token": "wrong", "hub.challenge": "12345" },
    { "hub.mode": "unsubscribe", "hub.verify_token": "verify-token-for-tests", "hub.challenge": "12345" },
    { "hub.mode": "subscribe", "hub.verify_token": "verify-token-for-tests" },
  ] as Record<string, string>[])) {
    assert.equal(verificationChallenge(new URLSearchParams(wrong)), null, JSON.stringify(wrong));
  }
});

test("typed text and tapped buttons are both read", () => {
  const typed = readInboundMessages(JSON.parse(inbound("where is my order")));
  assert.equal(typed.length, 1);
  assert.equal(typed[0].text, "where is my order");
  assert.equal(typed[0].from, "27821234567");
  assert.equal(typed[0].fromButton, false);

  const tapped = readInboundMessages({
    object: "whatsapp_business_account",
    entry: [{ changes: [{ value: { messages: [{
      from: "27821234567", id: "wamid.2", timestamp: "1700000000",
      type: "interactive", interactive: { button_reply: { title: "Yes, order it" } },
    }] } }] }],
  });
  assert.equal(tapped[0].text, "Yes, order it");
  assert.equal(tapped[0].fromButton, true, "a tap is a stronger confirmation than typed text");
});

test("status receipts are not mistaken for messages", () => {
  // A read receipt is not something to answer. Treating one as a message would
  // have Noah reply to himself, repeatedly.
  const statuses = readInboundMessages({
    object: "whatsapp_business_account",
    entry: [{ changes: [{ value: { statuses: [{ id: "wamid.1", status: "read" }] } }] }],
  });
  assert.deepEqual(statuses, []);
});

test("a message with nothing readable in it is dropped, not answered with silence", () => {
  // A sticker, a reaction or blank text. Passing an empty string on would look
  // to Noah like somebody sending nothing and invite a reply to it.
  for (const message of [
    { from: "27821234567", id: "w.1", type: "sticker", sticker: { id: "media" } },
    { from: "27821234567", id: "w.4", type: "reaction", reaction: { message_id: "wamid.0", emoji: "👍" } },
    { from: "27821234567", id: "w.5", type: "constructor" },
    { from: "27821234567", id: "w.2", type: "text", text: { body: "   " } },
    { from: "", id: "w.3", type: "text", text: { body: "hi" } },
    { from: "27821234567", id: "", type: "text", text: { body: "hi" } },
  ]) {
    const out = readInboundMessages({
      object: "whatsapp_business_account",
      entry: [{ changes: [{ value: { messages: [message] } }] }],
    });
    assert.deepEqual(out, [], JSON.stringify(message));
  }
});

test("a payload that is not from WhatsApp yields nothing", () => {
  for (const payload of [null, {}, { object: "page" }, { object: "whatsapp_business_account" }, "nonsense"]) {
    assert.deepEqual(readInboundMessages(payload), []);
  }
});

test("text is bounded, so one message cannot become an unbounded prompt", () => {
  const long = "a".repeat(9000);
  const out = readInboundMessages(JSON.parse(inbound(long)));
  assert.equal(out[0].text.length, 2000);
});

test("a shared location pin is read, because it is the fastest answer to 'where are you?'", () => {
  const pin = (location: Record<string, unknown>) => readInboundMessages({
    object: "whatsapp_business_account",
    entry: [{ changes: [{ value: { messages: [{ from: "27821234567", id: "wamid.loc", timestamp: "1", type: "location", location }] } }] }],
  });
  const [m] = pin({ latitude: -29.829, longitude: 31.012, name: "Home", address: "12 Test Road, Morningside" });
  assert.deepEqual(m.location, { lat: -29.829, lng: 31.012, name: "Home", address: "12 Test Road, Morningside" });
  assert.equal(m.text, "");
  assert.equal(pin({ latitude: 0, longitude: 0 }).length, 0, "a zero pin (a failed fix) was taken as a place");
  assert.equal(pin({ latitude: 200, longitude: 31 }).length, 0, "an impossible latitude was accepted");
  assert.equal(pin({ latitude: "x", longitude: 31 }).length, 0);
  for (const missing of [null, undefined, "", "  ", false, true, [], [30], {}]) {
    assert.equal(pin({ latitude: missing, longitude: 31 }).length, 0);
    assert.equal(pin({ latitude: -30, longitude: missing }).length, 0);
  }
  assert.equal(pin({ latitude: "0", longitude: "31.012" })[0].location?.lat, 0);
  assert.equal(pin({ latitude: -30.2, longitude: 0 })[0].location?.lng, 0);
});

test("a voice note, photo, video or document is kept and marked, so the sender is not met with silence", () => {
  // Voice notes are how many people here use WhatsApp, and somebody in trouble
  // may send one. Dropping it left them talking to nobody.
  for (const [type, kind] of [["audio", "voice note"], ["image", "photo"], ["video", "video"], ["document", "document"]]) {
    const out = readInboundMessages({
      object: "whatsapp_business_account",
      entry: [{ changes: [{ value: { messages: [{ from: "27821234567", id: `w.${type}`, timestamp: "1", type, [type]: { id: "MEDIA_ID" } }] } }] }],
    });
    assert.equal(out.length, 1, type);
    assert.equal(out[0].unreadable, kind, type);
    assert.equal(out[0].text, "", `${type}: something was invented as its text`);
  }
});
