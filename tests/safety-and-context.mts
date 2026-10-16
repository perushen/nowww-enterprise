import assert from "node:assert/strict";
import test from "node:test";

// Pure functions: no database, no network, no model.
const { detectSafety, safetyResponse, SAFETY_DISCLAIMER } = await import("../lib/safety");
const { dayPartFor, easterSunday, publicHolidays, momentFor, upcomingOccasion, localParts } = await import("../lib/context");

test("a person in danger is recognised", () => {
  for (const message of [
    "I need help, someone's following me",
    "I don't feel safe",
    "there's an intruder in my house",
    "my dad is not breathing",
    "call an ambulance",
    "I've been hijacked",
    "I want to kill myself",
  ]) {
    assert.ok(detectSafety(message), message + " must reach the safety options");
  }
});

test("urgency is graded, so medical and violent emergencies lead with calls", () => {
  assert.equal(detectSafety("my friend is having a seizure"), "emergency");
  assert.equal(detectSafety("someone is following me home"), "unsafe");
});

test("everyday language is not mistaken for a crisis", () => {
  for (const message of [
    "I'm starving",
    "dinner tonight",
    "I need an emergency plumber",
    "firelighters and charcoal for the braai",
    "killing time before my flight",
    "is this safe to eat after a day",
    "the team was on fire tonight",
    "a ride to the airport tomorrow at 6am",
  ]) {
    assert.equal(detectSafety(message), null, message + " should stay a normal request");
  }
});

test("the safety response never claims help has been sent", () => {
  for (const level of ["emergency", "unsafe"] as const) {
    const response = safetyResponse(level);
    assert.equal(response.notice, SAFETY_DISCLAIMER);
    assert.match(response.notice, /cannot send/i);
    assert.doesNotMatch(response.reply, /dispatched|on (the|their) way|sent (help|police|an ambulance)/i);
    const numbers = response.actions.flatMap((a) => (a.kind === "call" ? [a.number] : []));
    for (const number of numbers) assert.ok(["10111", "10177", "112"].includes(number), number + " is not a real SA emergency number");
    assert.ok(numbers.includes("10111"), "the police line is always offered");
  }
});

test("the day is divided the way people eat and move", () => {
  assert.equal(dayPartFor(7), "morning");
  assert.equal(dayPartFor(12), "lunch");
  assert.equal(dayPartFor(15), "afternoon");
  assert.equal(dayPartFor(19), "evening");
  assert.equal(dayPartFor(23), "late");
  assert.equal(dayPartFor(3), "late");
});

test("Easter is computed correctly", () => {
  assert.deepEqual(easterSunday(2026), { month: 4, day: 5 });
  assert.deepEqual(easterSunday(2027), { month: 3, day: 28 });
});

test("public holidays follow the Act, including Sunday observed on Monday", () => {
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const names = (year: number) => Object.fromEntries(publicHolidays(year).map((h) => [h.name, iso(h.at)]));
  const y2026 = names(2026);
  assert.equal(y2026["Good Friday"], "2026-04-03");
  assert.equal(y2026["Family Day"], "2026-04-06");
  assert.equal(y2026["Heritage Day"], "2026-09-24");
  // 9 August 2026 is a Sunday, so Women's Day is observed on Monday the 10th.
  assert.equal(y2026["National Women's Day"], "2026-08-10");
  assert.equal(publicHolidays(2026).length, 12);
});

test("the home screen reads the clock in Johannesburg, not the server's zone", () => {
  // 21:30 UTC is 23:30 in South Africa.
  assert.equal(localParts(new Date("2026-09-15T21:30:00Z")).hour, 23);
  assert.equal(momentFor(new Date("2026-09-15T21:30:00Z")).dayPart, "late");
});

test("a nearby holiday changes the greeting and leads the suggestions", () => {
  const eve = momentFor(new Date("2026-09-23T16:00:00Z")); // 18:00 SAST, day before Heritage Day
  assert.equal(eve.occasion?.name, "Heritage Day");
  assert.equal(eve.greeting, "Heritage Day is tomorrow.");
  assert.equal(eve.intents[0], "Braai for Heritage Day");
});

test("an ordinary day offers four to six intents and nothing invented", () => {
  const plain = momentFor(new Date("2026-09-15T05:30:00Z")); // 07:30 SAST
  assert.equal(plain.dayPart, "morning");
  assert.ok(plain.intents.length >= 4 && plain.intents.length <= 6);
  assert.equal(upcomingOccasion(new Date("2026-09-15T05:30:00Z")), undefined);
  for (const intent of plain.intents) assert.doesNotMatch(intent, /trending|popular|rain|springbok/i);
});

test("Noah answers a person in danger before any request, so it works offline", async () => {
  // Measured in Chromium with the agent route cut off: "someone is following
  // me" got "I couldn't reach the marketplace just then" and no number. The
  // server's check only answers -- it records nothing -- so the page runs the
  // same check on the same string first and never waits on the network.
  const { readFileSync } = await import("node:fs");
  const hook = readFileSync(new URL("../components/agent/use-noah.ts", import.meta.url), "utf8");
  const check = hook.indexOf("detectSafety(rawMessage)");
  const request = hook.indexOf('apiFetch("/api/agent/order"');
  assert.ok(check > 0 && request > 0, "the check or the request is gone");
  assert.ok(check < request, "the safety check runs after the request again");
  assert.match(hook.slice(check, request), /safetyResponse\(danger\)[\s\S]*return;/, "a safety message still goes on to the network");
  assert.ok(check < hook.indexOf("const value = redactNoahPrompt(rawValue)"), "local safety must inspect raw words before privacy redaction");
  assert.match(hook, /const message = redactNoahPrompt\(rawMessage\)/, "only the privacy-safe version of that request may leave the browser");
  assert.match(hook.slice(0, request), /const requestBody = \{\s*message,/, "the bounded body must contain the redacted message");
  assert.match(hook.slice(request, request + 400), /body: JSON\.stringify\(requestBody\)/, "the outgoing request must use that privacy-safe bounded body");

  // And the server still checks too, for the app and anything else that calls it.
  const route = readFileSync(new URL("../app/api/agent/order/route.ts", import.meta.url), "utf8");
  const serverCheck = route.indexOf("detectSafety(message)");
  const answer = route.indexOf("answerFromCatalogue(");
  assert.ok(serverCheck > 0 && answer > 0, "the server's check or its answer is gone");
  assert.ok(serverCheck < answer, "the server's check no longer runs first");
});

test("the app answers a person in danger with numbers to call, with or without signal", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  // The app cannot import from outside mobile/, so it carries a copy of the
  // check; a copy that drifts would answer different sentences differently.
  assert.equal(read("../mobile/src/safety-check.ts"), read("../lib/safety.ts"),
    "mobile/src/safety-check.ts has drifted from lib/safety.ts -- copy it again");

  const api = read("../mobile/src/api.ts");
  const ask = api.slice(api.indexOf("export async function askNoah"));
  assert.ok(ask.indexOf("detectSafety(message)") > 0, "askNoah no longer checks for danger");
  assert.ok(ask.indexOf("detectSafety(message)") < ask.indexOf('publicFetch("/api/agent/order"'),
    "askNoah asks the server before checking for danger");

  // The screen used to render only the reply text: "call for help first",
  // and no number to call. Both screens that answer show Noah's answer
  // through one component, which renders the numbers.
  const answer = read("../mobile/src/NoahAnswer.tsx");
  assert.match(answer, /proposal\.safety\.actions\.map/);
  assert.match(answer, /Linking\.openURL\(`tel:\$\{action\.number\}`\)/);
  for (const screen of ["../mobile/app/index.tsx", "../mobile/app/noah.tsx"]) {
    assert.match(read(screen), /<NoahAnswer\b/, `${screen} shows Noah's answer some other way`);
  }
});
