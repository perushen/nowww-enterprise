import assert from "node:assert/strict";
import test from "node:test";

/** Noah's first words, by the clock in Johannesburg (UTC+2 all year). */
const { noahWelcome, HELP_NOW } = await import("../lib/noah-welcome");
const { detectSafety } = await import("../lib/safety");

const at = (sast: string) => new Date(`2026-09-23T${sast}:00+02:00`);

test("the greeting follows the local hour, not the day part's name", () => {
  assert.equal(noahWelcome(at("07:30")).greeting, "Good morning.");
  // Lunch starts at 11; "Good afternoon" at 11:30 would be wrong.
  assert.equal(noahWelcome(at("11:30")).greeting, "Good morning.");
  assert.equal(noahWelcome(at("12:30")).greeting, "Good afternoon.");
  assert.equal(noahWelcome(at("15:00")).greeting, "Good afternoon.");
  assert.equal(noahWelcome(at("19:00")).greeting, "Good evening.");
  assert.equal(noahWelcome(at("23:30")).greeting, "It’s getting late.");
  assert.equal(noahWelcome(at("02:00")).greeting, "It’s getting late.");
});

test("every greeting leads into action with a question, and offers three starters", () => {
  for (const time of ["06:00", "12:00", "15:00", "19:00", "23:00"]) {
    const w = noahWelcome(at(time));
    assert.match(w.question, /\?$/, time);
    assert.equal(w.starters.length, 3, time);
    assert.equal(new Set(w.starters).size, 3, time);
  }
});

test("late at night, help is one tap away, and that tap reaches the emergency numbers", () => {
  const late = noahWelcome(at("23:30"));
  assert.ok(late.starters.includes(HELP_NOW));
  assert.match(late.question, /help right now/);
  // The starter is only safe if Noah's safety check recognises it.
  assert.ok(detectSafety(HELP_NOW), `"${HELP_NOW}" no longer reaches the safety answer`);
  // And it is not offered in the middle of the day, where it would alarm.
  assert.ok(!noahWelcome(at("12:30")).starters.includes(HELP_NOW));
});

test("nothing claims what NOWWW cannot know", () => {
  for (let h = 0; h < 24; h++) {
    const w = noahWelcome(at(String(h).padStart(2, "0") + ":15"));
    const said = [w.greeting, w.question, ...w.starters].join(" ");
    assert.doesNotMatch(said, /weather|rain|sunny|trending|popular|your usual|last time/i, `${h}:15 — ${said}`);
  }
});

test("Noah's screen uses it, reads the clock after hydration, and sends help at once", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../components/agent/agent-order.tsx", import.meta.url), "utf8");
  assert.match(page, /useSyncExternalStore\(noSubscription, minuteKey, serverKey\)/);
  assert.match(page, /text === HELP_NOW \? send\(text\) : setInput\(text\)/);
});
