import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { momentFor, dayPartFor } from "../lib/context";

/**
 * §8 of the product directive: Noah greets using the local time.
 *
 * The greeting existed and the home page used it. Noah's own welcome did not
 * — fixed copy and three fixed starters, so the surface named after paying
 * attention was the one that offered "Send a parcel" at eleven at night.
 *
 * Both surfaces now read one hook. These assert the clock behind it, and that
 * neither surface has quietly gone back to fixed copy.
 */

/**
 * Times are South African, because the platform is.
 *
 * 14 October deliberately: momentFor replaces the time-of-day greeting with an
 * occasion line when a public holiday is within three days, so a date near one
 * makes every part of the day greet identically. The first version of this
 * test used 22 September, two days before Heritage Day, and failed the code
 * for doing the right thing.
 */
const at = (hour: number) => new Date(Date.UTC(2026, 9, 14, hour - 2, 0, 0));

test("the day part follows the clock", () => {
  assert.equal(dayPartFor(7), "morning");
  assert.equal(dayPartFor(13), "lunch");
  assert.equal(dayPartFor(16), "afternoon");
  assert.equal(dayPartFor(19), "evening");
  assert.equal(dayPartFor(23), "late");
});

test("each part greets differently and offers different things", () => {
  const parts = [7, 13, 16, 19, 23].map((h) => momentFor(at(h)));
  const greetings = new Set(parts.map((p) => p.greeting));
  assert.equal(greetings.size, parts.length, `greetings repeat across the day: ${[...greetings]}`);
  for (const p of parts) {
    assert.ok(p.intents.length >= 3, `${p.dayPart} offers only ${p.intents.length} things`);
  }
});

test("late at night does not suggest the same things as breakfast", () => {
  // The specific failure this replaces: one fixed list, all day.
  const morning = momentFor(at(7)).intents;
  const late = momentFor(at(23)).intents;
  assert.notDeepEqual(morning, late);
});

test("a public holiday takes precedence over the time of day", () => {
  // Heritage Day, 24 September. Two days before, the occasion is the more
  // useful thing to say than "Good afternoon", and it is what someone has
  // opened the app about.
  const before = momentFor(new Date(Date.UTC(2026, 8, 22, 14, 0, 0)));
  assert.equal(before.occasion?.name, "Heritage Day");
  assert.match(before.greeting, /Heritage Day/);
  assert.notEqual(before.greeting, momentFor(at(16)).greeting);
});

test("both surfaces read the shared hook rather than their own clock", () => {
  // Two copies of a clock drift, and the greeting is the first thing read.
  for (const file of ["components/home/intent-home.tsx", "components/agent/agent-order.tsx"]) {
    const src = readFileSync(file, "utf8");
    assert.match(src, /useMoment\(\)/, `${file} no longer uses the shared moment hook`);
    assert.doesNotMatch(src, /useSyncExternalStore/, `${file} has grown its own clock again`);
  }
});

test("Noah's welcome shows the greeting and time-appropriate starters", () => {
  const src = readFileSync("components/agent/agent-order.tsx", "utf8");
  assert.match(src, /moment \? moment\.greeting/, "Noah's welcome heading is no longer the greeting");
  assert.match(src, /moment\.intents\.slice/, "Noah's starters are no longer drawn from the moment");
});
