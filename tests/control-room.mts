import assert from "node:assert/strict";
import test from "node:test";

/**
 * Control Room's rules. Each test is one way a safety service goes wrong:
 * telling someone help is coming when it is not, letting the wrong person ask,
 * sending a case to someone who cannot answer it, charging more than was
 * agreed, or showing a responder more of a stranger's location than they need.
 */

const cr = await import("../lib/control-room");

const DURBAN = { lat: -29.8587, lng: 31.0218 };
const UMHLANGA = { lat: -29.7256, lng: 31.0848 }; // about 16 km north
const org = (over: Record<string, unknown> = {}) => ({
  id: "o1", name: "Org One", services: ["SECURITY", "AMBULANCE"],
  centreLat: DURBAN.lat, centreLng: DURBAN.lng, radiusKm: 10,
  fees: { SECURITY: 45000, AMBULANCE: 90000 }, approvalStatus: "APPROVED", ...over,
});

test("only a responder can say a case is accepted, on the way or arrived", () => {
  for (const to of ["ACCEPTED", "EN_ROUTE", "ARRIVED"]) {
    assert.equal(cr.canTransition("SUBMITTED", to, "CUSTOMER"), false, `a customer moved a case to ${to}`);
    assert.equal(cr.canTransition("SUBMITTED", to, "SYSTEM"), false, `the system moved a case to ${to}`);
  }
  assert.equal(cr.canTransition("SUBMITTED", "ACCEPTED", "RESPONDER"), true);
  assert.equal(cr.canTransition("ACCEPTED", "EN_ROUTE", "RESPONDER"), true);
  assert.equal(cr.canTransition("EN_ROUTE", "ARRIVED", "RESPONDER"), true);
});

test("a finished case stays finished, and a customer can only cancel", () => {
  for (const from of ["CLOSED", "CANCELLED"]) {
    for (const to of cr.CASE_STATUSES) {
      for (const actor of ["CUSTOMER", "RESPONDER", "OPERATOR", "SYSTEM"] as const) {
        assert.equal(cr.canTransition(from, to, actor), false, `${actor} reopened ${from} as ${to}`);
      }
    }
  }
  assert.equal(cr.canTransition("SUBMITTED", "CANCELLED", "CUSTOMER"), true);
  assert.equal(cr.canTransition("ARRIVED", "CANCELLED", "CUSTOMER"), false, "cancelled after the responder arrived");
  assert.equal(cr.canTransition("SUBMITTED", "ACCEPTED", "OPERATOR"), false, "an operator claimed a responder accepted");
  assert.equal(cr.canTransition("NONSENSE", "CLOSED", "OPERATOR"), false);
});

test("nobody may ask until they are signed in, verified and have accepted the terms, and every refusal gives the official numbers", () => {
  const verified = { idVerifiedAt: new Date(), safetyTermsAcceptedAt: new Date() };
  const cases = [
    [{ enabled: false, user: verified }, "switched_off"],
    [{ enabled: true, user: null }, "signed_out"],
    [{ enabled: true, user: { idVerifiedAt: null, safetyTermsAcceptedAt: new Date() } }, "not_verified"],
    [{ enabled: true, user: { idVerifiedAt: new Date(), safetyTermsAcceptedAt: null } }, "terms_not_accepted"],
  ] as const;
  for (const [input, reason] of cases) {
    const result = cr.eligibility(input);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.reason, reason);
      assert.match(result.message, /10111/, `${reason}: no official number on a refusal`);
      assert.match(result.message, /10177/, `${reason}: no ambulance number on a refusal`);
    }
  }
  assert.equal(cr.eligibility({ enabled: true, user: verified }).ok, true);
});

test("accepting an earlier wording of the terms is not accepting the current one", () => {
  const effective = new Date("2026-10-01T00:00:00Z");
  const before = { idVerifiedAt: new Date(), safetyTermsAcceptedAt: new Date("2026-09-30T12:00:00Z") };
  const after = { idVerifiedAt: new Date(), safetyTermsAcceptedAt: new Date("2026-10-01T08:00:00Z") };
  const stale = cr.eligibility({ enabled: true, user: before, termsEffectiveAt: effective });
  assert.equal(stale.ok, false);
  assert.equal(!stale.ok && stale.reason, "terms_not_accepted");
  assert.equal(cr.eligibility({ enabled: true, user: after, termsEffectiveAt: effective }).ok, true);
});

test("a case goes only to approved organisations that provide the service, cover the place and have set a fee", () => {
  const orgs = [
    org({ id: "yes" }),
    org({ id: "pending", approvalStatus: "SUBMITTED" }),
    org({ id: "suspended", approvalStatus: "SUSPENDED" }),
    org({ id: "wrong-service", services: ["TOWING"], fees: { TOWING: 1000 } }),
    org({ id: "too-far", centreLat: UMHLANGA.lat, centreLng: UMHLANGA.lng, radiusKm: 5 }),
    org({ id: "no-fee", fees: { AMBULANCE: 90000 } }),
    org({ id: "bad-fee", fees: { SECURITY: 12.5 } }),
  ];
  assert.deepEqual(cr.organisationsCovering(orgs, "SECURITY", DURBAN).map((o) => o.id), ["yes"]);
});

test("the customer agrees to the most any covering responder charges, and the quote is honest about the range", () => {
  const covering = [org({ fees: { SECURITY: 45000 } }), org({ id: "o2", fees: { SECURITY: 30000 } })];
  assert.deepEqual(cr.quote(covering, "SECURITY"), { maxFeeCents: 45000, minFeeCents: 30000, responders: 2 });
  assert.equal(cr.quote([], "SECURITY"), null, "a price was invented with nobody to answer");
});

test("nothing says help is coming until a responder accepts, and a long wait says so", () => {
  const submittedAt = new Date("2026-09-24T10:00:00Z");
  const early = cr.caseView({ status: "SUBMITTED", submittedAt }, submittedAt.getTime() + 30_000, 90);
  assert.equal(early.state, "SUBMITTED");
  assert.doesNotMatch(early.line, /on the way|coming|accepted/i, "a waiting case promised help");

  const late = cr.caseView({ status: "SUBMITTED", submittedAt }, submittedAt.getTime() + 91_000, 90);
  assert.equal(late.state, "UNANSWERED");
  assert.equal(late.officialFirst, true, "an unanswered case did not lead with the official numbers");
  assert.match(late.line, /10111/);

  const accepted = cr.caseView({ status: "ACCEPTED", submittedAt, org: { name: "Org One" } });
  assert.match(accepted.line, /^Org One has accepted/);
  assert.equal(cr.caseView({ status: "EN_ROUTE", submittedAt, org: { name: "Org One" } }).line, "Org One is on the way.");
  assert.equal(cr.caseView({ status: "garbled", submittedAt }).officialFirst, true);
});

test("a queue shows roughly where, never the pin or the street", () => {
  const view = cr.queueView({
    id: "c1", reference: "CR-ABC123", service: "SECURITY", urgency: "IMMEDIATE",
    lat: UMHLANGA.lat, lng: UMHLANGA.lng, place: "12 Lighthouse Road, Umhlanga, Durban",
    submittedAt: new Date(), safeToTalk: false, description: "Someone at the gate",
  }, { centreLat: DURBAN.lat, centreLng: DURBAN.lng });
  const text = JSON.stringify(view);
  assert.equal("lat" in view || "lng" in view, false, "the queue carried coordinates");
  assert.equal(text.includes(String(UMHLANGA.lat)), false, "the queue carried the exact latitude");
  assert.equal(view.area, "Umhlanga, Durban");
  assert.equal(text.includes("Lighthouse"), false, "the queue carried the street");
  assert.equal(view.distanceKm % 0.5, 0, "the distance was precise enough to locate");
  assert.equal(cr.areaOnly("Morningside, Durban, KwaZulu-Natal, South Africa"), "Morningside, Durban");
  assert.equal(cr.areaOnly("Lighthouse Road, Umhlanga, Durban"), "Umhlanga, Durban", "a street without a number leaked");
  assert.equal(cr.areaOnly("KwaZulu-Natal, South Africa"), null);
  assert.ok(view.distanceKm > 10 && view.distanceKm < 20);
});

test("references are short, readable aloud and never confusable", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 500; i++) {
    const ref = cr.newReference();
    assert.match(ref, /^CR-[346789ABCDEFGHJKMNPQRTUVWXY]{6}$/);
    seen.add(ref);
  }
  assert.ok(seen.size > 490, "references repeat far too often");
});

test("services and urgencies are a closed list", () => {
  assert.equal(cr.isService("AMBULANCE"), true);
  assert.equal(cr.isService("toString"), false, "an inherited property passed as a service");
  assert.equal(cr.isService("PIZZA"), false);
  assert.equal(cr.isUrgency("IMMEDIATE"), true);
  assert.equal(cr.isUrgency("constructor"), false);
});
