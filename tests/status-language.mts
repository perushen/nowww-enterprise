import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { merchantLabel } from "../components/ui/status-badge";

/**
 * §10 of the product directive: precise states in plain language.
 *
 * `merchantStatus` is a free String rather than an enum and was rendered raw
 * on the merchant page, so a shop owner read "AWAITING_PAYMENT" about their
 * own order. These assert that every state a person can reach has words, and
 * that none of the enums has outgrown its label.
 */
const schema = readFileSync(new URL("../prisma/schema.prisma", import.meta.url), "utf8");
const badge = readFileSync(new URL("../components/ui/status-badge.tsx", import.meta.url), "utf8");

// The label map puts several entries on a line, so anchoring to line start
// found only the first of each -- which failed the code for labels it has.
const labelBlock = badge.match(/const labels[^=]*=\s*\{([\s\S]*?)\n\};/)?.[1] ?? "";
const mapped = new Set([...labelBlock.matchAll(/\b([A-Z_]{2,}):\s*"/g)].map((m) => m[1]));

function enumValues(name: string): string[] {
  const body = schema.match(new RegExp(`enum ${name} \\{([^}]*)\\}`))?.[1] ?? "";
  return body.split(/\s+/).filter(Boolean);
}

for (const name of ["BookingStatus", "PaymentStatus"]) {
  test(`every ${name} has words`, () => {
    const missing = enumValues(name).filter((v) => !mapped.has(v));
    assert.deepEqual(missing, [], `${name} values with no label: ${missing}`);
  });
}

test("every merchant state a person reaches has words", () => {
  // Written by lib/agent-commerce.ts and the vendor ack route.
  for (const state of ["AWAITING_PAYMENT", "PENDING", "PREPARING", "READY"]) {
    const label = merchantLabel(state);
    assert.ok(label, `${state} has no label`);
    assert.doesNotMatch(label!, /_|^[A-Z]{2,}$/, `${state} renders as an enum: ${label}`);
  }
});

test("a state that needs nothing from the merchant shows no merchant badge", () => {
  // NOT_REQUIRED is the schema default: a ride has no shop step, and showing
  // one would invent a stage that does not exist.
  assert.equal(merchantLabel("NOT_REQUIRED"), null);
  assert.equal(merchantLabel(undefined), null);
  assert.equal(merchantLabel(""), null);
});

test("an unmapped merchant state shows nothing rather than an enum", () => {
  assert.equal(merchantLabel("SOME_FUTURE_STATE"), null);
});

test("the badge never prints SCREAMING_SNAKE_CASE", () => {
  // The fallback used to be the raw status.
  assert.doesNotMatch(badge, /labels\[status\] \|\| status/,
    "the badge prints the raw enum when a label is missing");
  assert.match(badge, /humanise\(status\)/, "the badge no longer humanises unknown states");
});
