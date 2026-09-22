import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { GENERAL_GLOSS, GENERAL_GLOSS_SENTENCE } from "../lib/brand";

/**
 * §13 of the product directive: if "General" is kept, explain it on first
 * exposure.
 *
 * It is this platform's word for an independent driver and delivery partner
 * and it appears sixty-three times across the interface. A customer meets it
 * as "General assigned" on their own order, with nothing anywhere telling them
 * whether somebody is bringing their food or something has gone wrong.
 */
const files = execFileSync("git", ["ls-files", "app/**/*.tsx", "components/**/*.tsx", "lib/*.ts"],
  { encoding: "utf8" }).split("\n").filter(Boolean);

test("the explanation exists and says what the directive asked", () => {
  assert.match(GENERAL_GLOSS, /independent driver and delivery partner/);
  assert.match(GENERAL_GLOSS_SENTENCE, /^A General is /);
});

test("a customer meets the explanation where they meet the word", () => {
  // The tracking timeline: "General assigned" is first exposure for most
  // people, because most people never visit /join.
  const track = readFileSync("app/track/[id]/page.tsx", "utf8");
  assert.match(track, /GENERAL_GLOSS_SENTENCE/,
    "the tracking page shows 'General assigned' without explaining it");
});

test("somebody deciding whether to become one is told what it is", () => {
  const join = readFileSync("app/join/page.tsx", "utf8");
  assert.match(join, /independent driver and delivery partner/,
    "the join page offers the role without defining it");
});

test("the explanation is written once, not three times", () => {
  // Three slightly different explanations is how a product ends up meaning
  // three slightly different things.
  const copies = files.filter((f) => {
    if (f === "lib/brand.ts") return false;
    return /independent driver and delivery partner/.test(readFileSync(f, "utf8"));
  });
  // The join card carries the sentence inline because it reads as prose there;
  // anything beyond that should import the constant.
  assert.ok(copies.length <= 1,
    `the gloss is spelled out in ${copies.length} places: ${copies.join(", ")} — import GENERAL_GLOSS instead`);
});
