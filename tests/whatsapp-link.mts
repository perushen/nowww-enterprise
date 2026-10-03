import assert from "node:assert/strict";
import test from "node:test";

/**
 * The parts of linking WhatsApp to an account that need no database: reading
 * a code however it was typed, and a link that lapses.
 */

const { linkCodeIn, linkedUserId, linkDays } = await import("../lib/messaging/whatsapp-link");
const { whatsappIntroduction } = await import("../lib/messaging/whatsapp-noah");

test("a link code is read however it was typed, and nothing else is mistaken for one", () => {
  for (const typed of ["LINK 7K3M9Q", "link 7k3m9q", "  Link:7K3M9Q ", "LINK-7K3M9Q", "link7k3m9q"]) {
    assert.equal(linkCodeIn(typed), "7K3M9Q", typed);
  }
  for (const other of ["link me to the airport", "LINK 7K3M9", "LINK 7K3M9QX", "I clicked the link 7K3M9Q", "7K3M9Q"]) {
    assert.equal(linkCodeIn(other), null, other);
  }
});

test("a link lapses after the configured days, so a number that changes hands stops acting for the account", () => {
  const day = 86_400_000;
  const now = Date.now();
  assert.equal(linkDays(), 90);
  assert.equal(linkedUserId({ userId: "u1", linkedAt: new Date(now - 89 * day) }, now), "u1");
  assert.equal(linkedUserId({ userId: "u1", linkedAt: new Date(now - 91 * day) }, now), null);
  assert.equal(linkedUserId({ userId: null, linkedAt: new Date(now) }, now), null);
  assert.equal(linkedUserId(null, now), null);
});

test("Noah mentions SOS only when Control Room is on", () => {
  assert.match(whatsappIntroduction("https://x.example", { controlRoom: true }), /reply SOS/);
  assert.doesNotMatch(whatsappIntroduction("https://x.example"), /SOS/);
});
