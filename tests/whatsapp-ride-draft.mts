import test from "node:test";
import assert from "node:assert/strict";
import { nextWhatsAppRideTurn, nextWhatsAppRideLocation } from "../lib/messaging/whatsapp-ride-draft";

const SITE = "https://nowww.co.za";
test("English route produces review-only WhatsApp deep link", () => {
  const r = nextWhatsAppRideTurn("Noah, get me a ride from Umkomaas to Scottburgh", null, SITE);
  assert.ok(r);
  assert.deepEqual(r.draft, { pickup: "Umkomaas", destination: "Scottburgh" });
  assert.match(r.reply, /no ride or payment has been requested/i);
  const href = r.reply.match(/https:\/\/nowww\.co\.za\/ride\?\S+/)?.[0];
  assert.ok(href);
  const url = new URL(href);
  assert.equal(url.searchParams.get("source"), "whatsapp");
  assert.equal(url.searchParams.get("pickup"), "Umkomaas");
  assert.equal(url.searchParams.get("destination"), "Scottburgh");
  assert.equal(url.searchParams.has("confirmed"), false);
  assert.equal(url.searchParams.has("payment"), false);
});
test("isiZulu destination request asks only for pickup, remembers follow-up", () => {
  const first = nextWhatsAppRideTurn("Ngicela itekisi eya eScottburgh", null, SITE);
  assert.deepEqual(first?.draft, { pickup: "", destination: "eScottburgh", language: "zu" });
  assert.match(first?.reply ?? "", /Ngikulande kuphi/);
  const second = nextWhatsAppRideTurn("Craigieburn", first?.draft, SITE);
  assert.deepEqual(second?.draft, { pickup: "Craigieburn", destination: "eScottburgh", language: "zu" });
  assert.match(second?.reply ?? "", /Angikahloli imali/);
});
test("isiZulu full route retains locatives", () => {
  const reply = nextWhatsAppRideTurn("Ngifuna itekisi esuka eDurban iya eUmkomaas", null, SITE);
  assert.deepEqual(reply?.draft, { pickup: "eDurban", destination: "eUmkomaas", language: "zu" });
});
test("missing destination requires only destination", () => {
  const first = nextWhatsAppRideTurn("Book a taxi from King Shaka Airport", null, SITE);
  assert.deepEqual(first?.draft, { pickup: "King Shaka Airport", destination: "" });
  assert.match(first?.reply ?? "", /Where would you like to go/);
  assert.equal(nextWhatsAppRideTurn("Umhlanga", first?.draft, SITE)?.draft?.destination, "Umhlanga");
});
test("Afrikaans direct route is read-only", () => {
  const reply = nextWhatsAppRideTurn("Neem my van Durban na Umkomaas", null, SITE);
  assert.deepEqual(reply?.draft, { pickup: "Durban", destination: "Umkomaas", language: "af" });
  assert.match(reply?.reply ?? "", /Geen werklike tarief/);
});
test("confirmation and price probes never create or claim a booking", () => {
  const prior = { pickup: "Umkomaas", destination: "Scottburgh" };
  for (const text of ["book it", "confirm", "cheapest one", "how much", "pay"]) {
    const reply = nextWhatsAppRideTurn(text, prior, SITE);
    assert.deepEqual(reply?.draft, prior);
    assert.match(reply?.reply ?? "", /can't confirm a fare or book/i);
    assert.doesNotMatch(reply?.reply ?? "", /^Done/);
  }
});
test("cancel ride clears the draft without suggesting a previous booking", () => {
  const reply = nextWhatsAppRideTurn("cancel ride", { pickup: "Durban", destination: "" }, SITE);
  assert.equal(reply?.draft, null);
  assert.match(reply?.reply ?? "", /No ride was booked or charged/);
});
test("unrelated shopping, greetings and bare agreement remain unhandled", () => {
  for (const text of ["bread and milk please", "hi", "sure, a ride to the airport", "yes", "I don't want a ride"]) {
    assert.equal(nextWhatsAppRideTurn(text, null, SITE), null, text);
  }
});
test("follow-up does not turn commands or URLs into locations", () => {
  const prior = { pickup: "", destination: "Scottburgh" };
  for (const text of ["book it", "cheapest one", "https://untrusted.invalid", "pay please", "order bread", "Where's the driver?"]) {
    assert.equal(nextWhatsAppRideTurn(text, prior, SITE), null, text);
  }
});
test("punctuation in address survives URL encoding", () => {
  const response = nextWhatsAppRideTurn("12 O'Connor Road, Umkomaas", { pickup: "", destination: "eScottburgh" }, SITE);
  assert.equal(response?.draft?.pickup, "12 O'Connor Road, Umkomaas");
  assert.match(response?.reply ?? "", /pickup=12\+O%27Connor/);
});
test("new unrelated intent interrupts location collection safely", () => {
  const pending = { pickup: "", destination: "Scottburgh" };
  for (const message of ["I need groceries", "Ngicela ukudla", "I want bread", "Need a refund"]) {
    assert.equal(nextWhatsAppRideTurn(message, pending, SITE), null, message);
  }
});
test("isiZulu follow-up retains language and does not imply dispatch", () => {
  const first = nextWhatsAppRideTurn("Ngicela itekisi", null, SITE);
  assert.equal(first?.draft?.language, "zu");
  assert.match(first?.reply ?? "", /Uyaphi/);
  const second = nextWhatsAppRideTurn("eScottburgh", first?.draft, SITE);
  assert.equal(second?.draft?.language, "zu");
  assert.match(second?.reply ?? "", /Ngikulande kuphi/);
  const third = nextWhatsAppRideTurn("eCraigieburn", second?.draft, SITE);
  assert.match(third?.reply ?? "", /Alukho uhambo olubhukhiwe/);
});
test("Afrikaans planning retains the language across follow-ups", () => {
  const first = nextWhatsAppRideTurn("Neem my van Durban", null, SITE);
  assert.deepEqual(first?.draft, { pickup: "Durban", destination: "", language: "af" });
  assert.match(first?.reply ?? "", /Waarheen wil jy gaan/);
  const second = nextWhatsAppRideTurn("Scottburgh", first?.draft, SITE);
  assert.match(second?.reply ?? "", /Geen rit is bespreek/);
});
test("WhatsApp location pin contributes only an address, never raw coordinates", () => {
  const prior = { pickup: "", destination: "Scottburgh" };
  const reply = nextWhatsAppRideLocation({ address: "12 Main Road, Umkomaas", name: "Current location" }, prior, SITE);
  assert.equal(reply?.draft?.pickup, "12 Main Road, Umkomaas");
  assert.match(reply?.reply ?? "", /verify both locations/);
  assert.doesNotMatch(reply?.reply ?? "", /-30\.206|30\.78/);
});
test("coordinate-only pins do not fabricate a pickup location", () => {
  const prior = { pickup: "", destination: "Scottburgh", language: "zu" as const };
  const reply = nextWhatsAppRideLocation({ address: null, name: "My location" }, prior, SITE);
  assert.deepEqual(reply?.draft, prior);
  assert.match(reply?.reply ?? "", /Ngikulande kuphi/);
});
test("pins do not overwrite an existing pickup or create an unrequested ride", () => {
  assert.equal(nextWhatsAppRideLocation({ address: "12 Main Road" }, null, SITE), null);
  const prior = { pickup: "Craigieburn", destination: "" };
  assert.deepEqual(nextWhatsAppRideLocation({ address: "12 Main Road" }, prior, SITE)?.draft, prior);
});

test("overlong or ambiguous locations are never stored", () => {
  const prior = { pickup: "", destination: "Scottburgh" };
  assert.equal(nextWhatsAppRideTurn("x".repeat(161), prior, SITE), null);
  assert.equal(nextWhatsAppRideTurn("to", prior, SITE), null);
  assert.equal(nextWhatsAppRideTurn("abc?confirmed=true", prior, SITE), null);
});
