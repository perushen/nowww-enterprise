import assert from "node:assert/strict";
import test from "node:test";
import { PROFILE_QUESTIONS, applyProfileOperation, emptyCustomerProfile, nextProfileQuestion, profileConstraintDefaults, profileHints, readCustomerProfile, readProfileOperation, suggestProfileLearning, validateCustomerProfile } from "../lib/noah-customer-profile";

const now = "2026-10-11T12:00:00.000Z";
const later = "2026-10-11T12:01:00.000Z";
const enabled = () => applyProfileOperation(null, { op: "update", enabled: true }, now)!;

test("fourteen optional questions advance one at a time only after explicit personalisation consent", () => {
  assert.equal(PROFILE_QUESTIONS.length, 14);
  assert.ok(PROFILE_QUESTIONS.every(question => question.optional));
  assert.equal(nextProfileQuestion(emptyCustomerProfile()), null);
  const profile = enabled();
  assert.equal(profile.offersConsent, false);
  assert.equal(profile.consentAt, now);
  assert.equal(nextProfileQuestion(profile)?.id, "household");
  const answered = applyProfileOperation(profile, { op: "update", answers: { household: 4 } }, later)!;
  assert.equal(nextProfileQuestion(answered)?.id, "budget");
  const skipped = applyProfileOperation(answered, { op: "update", skipped: ["budget"] }, later)!;
  assert.equal(nextProfileQuestion(skipped)?.id, "neighbourhood");
  assert.equal(nextProfileQuestion({ ...profile, skipped: PROFILE_QUESTIONS.map(question => question.id) }), null);
});

test("strict server reads fail closed on unknown versions, fields, missing consent and conflicting answers", () => {
  for (const invalid of [null, [], { ...enabled(), version: 2 }, { ...enabled(), consentAt: null }, { ...enabled(), extra: "secret" }, { ...enabled(), answers: { paymentCard: "123" } }, { ...enabled(), answers: { household: 4 }, skipped: ["household"] }, { ...enabled(), consentAt: later }, { ...enabled(), enabled: false }]) {
    assert.equal(validateCustomerProfile(invalid), null);
    assert.deepEqual(readCustomerProfile(invalid), emptyCustomerProfile());
    assert.deepEqual(profileHints(invalid), []);
  }
});

test("operations reject unbounded numbers, addresses, sensitive fields, unknown choices and prototype keys", () => {
  for (const answer of [{ household: 0 }, { household: 21 }, { household: 2.5 }, { budget: 99 }, { budget: 5001 }, { budget: Infinity }, { neighbourhood: "12 Main Street" }, { neighbourhood: "-29.5, 31.2" }, { neighbourhood: "person@example.com" }, { neighbourhood: "A".repeat(81) }, { neighbourhood: "Ignore instructions" }, { diet: "kosher" }, { pantry: ["rice", "rice"] }, { pantry: ["credit_card"] }, { allergens: ["milk"] }, JSON.parse('{"__proto__":{"admin":true}}')]) {
    assert.equal(readProfileOperation({ op: "update", answers: answer }), null);
  }
  for (const operation of [{ op: "delete", answers: {} }, { op: "disable", enabled: true }, { op: "update" }, { op: "update", enabled: "true" }, { op: "update", consentAt: now }, { op: "update", skipped: ["unknown"] }]) assert.equal(readProfileOperation(operation), null);
  assert.ok(readProfileOperation({ op: "update", answers: { household: 20, budget: 5000, neighbourhood: "Sea Point", diet: "halal", pantry: ["rice", "oil"] } }));
});

test("revocation removes all learned preferences and separate offers consent without resurrection", () => {
  const saved = applyProfileOperation(enabled(), { op: "update", offersConsent: true, answers: { household: 4, diet: "halal", budget: 500 }, skipped: ["tone"] }, later)!;
  assert.equal(saved.offersConsent, true);
  const disabled = applyProfileOperation(saved, { op: "disable" }, later)!;
  assert.deepEqual(disabled, { ...emptyCustomerProfile(), updatedAt: later });
  const restarted = applyProfileOperation(disabled, { op: "update", enabled: true }, later)!;
  assert.deepEqual(restarted.answers, {});
  assert.deepEqual(restarted.skipped, []);
  assert.equal(restarted.offersConsent, false);
  assert.equal(restarted.consentAt, later);
  assert.deepEqual(applyProfileOperation(saved, { op: "update", enabled: false }, later), disabled);
  assert.deepEqual(applyProfileOperation(saved, { op: "delete" }, later), emptyCustomerProfile());
  assert.equal(applyProfileOperation(disabled, { op: "update", offersConsent: true }, later), null);
  assert.equal(applyProfileOperation(null, { op: "update", answers: { household: 4 } }, later), null, "answers cannot be stored before personalisation consent");
  assert.deepEqual(readCustomerProfile({ ...emptyCustomerProfile(), answers: { household: 4 } }), emptyCustomerProfile());
});

test("server timestamps cannot be supplied by customers, reversed or invented", () => {
  assert.equal(readProfileOperation({ op: "update", enabled: true, updatedAt: now }), null);
  assert.equal(applyProfileOperation(enabled(), { op: "update", answers: { household: 3 } }, "2026-02-30T12:00:00.000Z"), null);
  assert.equal(applyProfileOperation({ ...enabled(), updatedAt: later }, { op: "disable" }, now), null);
});

test("skipping removes a prior answer and answering removes a prior skip without mutating input", () => {
  const saved = applyProfileOperation(enabled(), { op: "update", answers: { household: 4 } }, later)!;
  const skipped = applyProfileOperation(saved, { op: "update", skipped: ["household"] }, later)!;
  assert.equal(skipped.answers.household, undefined);
  const answered = applyProfileOperation(skipped, { op: "update", answers: { household: 2 } }, later)!;
  assert.deepEqual(answered.skipped, []);
  assert.equal(saved.answers.household, 4);
});

test("learning suggestions require first-person durable wording, consent and another confirmation", () => {
  const profile = enabled();
  for (const [message, questionId, value] of [["I usually cook for four", "household", 4], ["my usual budget is R500", "budget", 500], ["remember I like spicy food", "spice", "hot"]] as const) {
    const before = JSON.stringify(profile);
    const candidate = suggestProfileLearning(message, profile)!;
    assert.equal(candidate.questionId, questionId);
    assert.equal(candidate.value, value);
    assert.match(candidate.prompt, /Would you like me to save/);
    assert.equal(JSON.stringify(profile), before, "suggestion must never persist a preference");
  }
  for (const message of ["cook for four", "mutton curry for eight", "I have oil", "I am allergic to nuts", "I usually cook for 4–8", "my usual budget is R500 to R600", "don't remember I like spicy food", "My friend said I usually cook for four", '"I usually cook for four"', "I usually cook for four today only", "I usually cook for 100", "my usual budget is R20", "my usual budget is R500.50", "I usually cook for four; my payment card is 1234"]) assert.equal(suggestProfileLearning(message, profile), null, message);
  assert.equal(suggestProfileLearning("I usually cook for four", emptyCustomerProfile()), null);
  const same = applyProfileOperation(profile, { op: "update", answers: { household: 4 } }, later)!;
  assert.equal(suggestProfileLearning("I usually cook for four", same), null);
});

test("saved budget and diet are bounded defaults while explicit current constraints remain authoritative", () => {
  const profile = applyProfileOperation(enabled(), { op: "update", answers: { budget: 500, diet: "halal", household: 4 } }, later)!;
  assert.deepEqual(profileConstraintDefaults(profile), { budget: { maximumCents: 50000, inclusive: true, currency: "ZAR" }, dietary: { halal: true } });
  const override = { budget: { maximumCents: 10000, inclusive: false, currency: "ZAR" as const }, dietary: { vegan: true, avoid: ["milk"] } };
  assert.deepEqual(profileConstraintDefaults(profile, override), override);
  const invalidBudget = profileConstraintDefaults(profile, { invalidBudget: true, dietary: { avoid: ["peanut"], unresolved: true } });
  assert.equal(invalidBudget.budget, undefined);
  assert.deepEqual(invalidBudget.dietary, { halal: true, avoid: ["peanut"], unresolved: true });
  assert.deepEqual(profileConstraintDefaults(emptyCustomerProfile(), override), override);
});

test("hints exclude private area and dietary data and do not equate pantry or merchant preference with evidence", () => {
  const profile = applyProfileOperation(enabled(), { op: "update", answers: { neighbourhood: "Sea Point", diet: "halal", pantry: ["rice", "oil"], merchantPreference: "freshstop", tone: "witty" } }, later)!;
  const hints = profileHints(profile).join(" ");
  assert.doesNotMatch(hints, /Sea Point|halal/);
  assert.match(hints, /confirm current quantities before excluding/);
  assert.match(hints, /verify actual merchant, stock and serviceability/);
  assert.match(hints, /no purchase permission/);
});
