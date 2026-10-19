import assert from "node:assert/strict";
import test from "node:test";
import { evaluateMerchantOperatingPolicy, isMerchantOperatingHoliday, parseMerchantOperatingMutation, parseMerchantOperatingPolicy, validMerchantOperatingDate, type MerchantOperatingPolicy } from "../lib/merchant-operating-policy";

// Synthetic mathematical schedules only, never an agreed merchant policy.
function policy(): MerchantOperatingPolicy {
  return { version: 1, timeZone: "Africa/Johannesburg", weekly: Object.fromEntries(Array.from({ length: 7 }, (_, day) => [String(day), [{ open: "08:00", close: "18:00" }]])), overrides: {}, maxActiveOrders: 2, maxOrderCents: 5000 };
}
const at = (value: string, overrides: Record<string, unknown> = {}) => evaluateMerchantOperatingPolicy({ acceptingOrders: true, policy: policy(), activeOrders: 0, now: new Date(value), ...overrides });
test("canonical policy requires all seven explicit days, validated local times and integer minor-unit limits", () => {
  assert.deepEqual(parseMerchantOperatingPolicy(policy()), policy());
  const closed = policy(); closed.weekly["0"] = [];
  assert.deepEqual(parseMerchantOperatingPolicy(closed).weekly["0"], []);
  const unordered = policy(); unordered.weekly["1"] = [{ open: "13:00", close: "18:00" }, { open: "08:00", close: "12:00" }];
  assert.equal(parseMerchantOperatingPolicy(unordered).weekly["1"][0].open, "08:00");
});
test("missing, nonobject, unknown-field, unsupported-version and wrong-zone policies are invalid", () => {
  for (const value of [null, [], "{}", {}, { ...policy(), version: 2 }, { ...policy(), timeZone: "UTC" }, { ...policy(), approvalStatus: "APPROVED" }, { ...policy(), weekly: { "1": [] } }, { ...policy(), weekly: { ...policy().weekly, "7": [] } }]) assert.throws(() => parseMerchantOperatingPolicy(value));
});
test("fractional, string, negative, zero and unsafe capacity and cent limits are refused", () => {
  for (const key of ["maxActiveOrders", "maxOrderCents"]) for (const value of [0, -1, 1.5, "5", NaN, Infinity, 2_147_483_648]) assert.throws(() => parseMerchantOperatingPolicy({ ...policy(), [key]: value }));
});
test("overlapping, overnight, reversed, malformed and too many intervals are refused", () => {
  for (const intervals of [[{ open: "08:00", close: "08:00" }], [{ open: "22:00", close: "02:00" }], [{ open: "24:00", close: "24:00" }], [{ open: "8:00", close: "18:00" }], [{ open: "08:00", close: "24:01" }], [{ open: "08:00", close: "12:00" }, { open: "11:59", close: "14:00" }], Array.from({ length: 9 }, () => ({ open: "08:00", close: "09:00" })), [{ open: "08:00", close: "12:00", extra: true }]]) assert.throws(() => parseMerchantOperatingPolicy({ ...policy(), weekly: { ...policy().weekly, "1": intervals } }));
});
test("adjacent intervals and an explicit split overnight are accepted", () => {
  const p = policy(); p.weekly["1"] = [{ open: "08:00", close: "12:00" }, { open: "12:00", close: "24:00" }]; p.weekly["2"] = [{ open: "00:00", close: "02:00" }];
  assert.doesNotThrow(() => parseMerchantOperatingPolicy(p));
});
test("date override validation refuses normalized noncalendar dates and accepts leap days", () => {
  for (const date of ["2026-02-29", "2026-04-31", "2026-13-01", "2026-1-01", "0000-01-01", "not-date"]) {
    assert.equal(validMerchantOperatingDate(date), false);
    assert.throws(() => parseMerchantOperatingPolicy({ ...policy(), overrides: { [date]: [] } }));
  }
  assert.equal(validMerchantOperatingDate("2028-02-29"), true);
  assert.doesNotThrow(() => parseMerchantOperatingPolicy({ ...policy(), overrides: { "2028-02-29": [] } }));
});
test("SAST midnight uses the actual local day independently of host UTC", () => {
  const p = policy(); p.weekly["1"] = []; p.weekly["2"] = [{ open: "00:00", close: "01:00" }];
  assert.equal(at("2026-10-19T21:59:59Z", { policy: p }).status, "CLOSED");
  const midnight = at("2026-10-19T22:00:00Z", { policy: p });
  assert.equal(midnight.localDate, "2026-10-20"); assert.equal(midnight.localTime, "00:00"); assert.equal(midnight.status, "OPEN");
});
test("opening is inclusive and the closing cutoff is exclusive", () => {
  assert.equal(at("2026-10-19T05:59:59Z").status, "CLOSED");
  assert.equal(at("2026-10-19T06:00:00Z").status, "OPEN");
  assert.equal(at("2026-10-19T15:59:59Z").status, "OPEN");
  assert.equal(at("2026-10-19T16:00:00Z").status, "CLOSED");
});
test("24:00 closes at the next local midnight and never carries into a closed following day", () => {
  const p = policy(); p.weekly["1"] = [{ open: "22:00", close: "24:00" }]; p.weekly["2"] = [];
  assert.equal(at("2026-10-19T21:59:59Z", { policy: p }).status, "OPEN");
  assert.equal(at("2026-10-19T22:00:00Z", { policy: p }).status, "CLOSED");
});
test("public holidays, Sunday observation, Good Friday and Family Day need reviewed date overrides", () => {
  for (const date of ["2026-01-01", "2026-08-09", "2026-08-10", "2026-04-03", "2026-04-06", "2026-12-25"]) assert.equal(isMerchantOperatingHoliday(date), true, date);
  assert.equal(isMerchantOperatingHoliday("2026-10-19"), false);
  assert.equal(at("2026-12-25T10:00:00Z").status, "CLOSED");
  const p = policy(); p.overrides["2026-12-25"] = [{ open: "10:00", close: "14:00" }];
  assert.equal(at("2026-12-25T10:00:00Z", { policy: p }).status, "OPEN");
  p.overrides["2026-12-25"] = [];
  assert.equal(at("2026-12-25T10:00:00Z", { policy: p }).status, "CLOSED");
});
test("dated overrides replace regular hours and explicit closure remains closed", () => {
  const p = policy(); p.overrides["2026-10-19"] = [{ open: "12:00", close: "13:00" }];
  assert.equal(at("2026-10-19T07:00:00Z", { policy: p }).status, "CLOSED");
  assert.equal(at("2026-10-19T10:00:00Z", { policy: p }).status, "OPEN");
});
test("legacy missing policy is unknown, staged required mode blocks, and malformed configured policy always blocks", () => {
  const compatible = at("2026-10-19T10:00:00Z", { policy: null }); assert.equal(compatible.status, "UNKNOWN"); assert.equal(compatible.canAcceptNewOrders, true); assert.equal(compatible.policyValid, false);
  assert.equal(at("2026-10-19T10:00:00Z", { policy: null, policyRequired: true }).status, "POLICY_REQUIRED");
  for (const value of [{}, "bad", [], false]) { const result = at("2026-10-19T10:00:00Z", { policy: value }); assert.equal(result.status, "INVALID_POLICY"); assert.equal(result.canAcceptNewOrders, false); }
});
test("pause blocks new commitments even without a policy and does not change the supplied obligation count", () => {
  const result = at("2026-10-19T10:00:00Z", { policy: null, acceptingOrders: false, activeOrders: 7 });
  assert.equal(result.status, "PAUSED"); assert.equal(result.canAcceptNewOrders, false); assert.equal(result.activeOrders, 7);
});
test("capacity and full-order totals enforce exact integer boundaries", () => {
  assert.equal(at("2026-10-19T10:00:00Z", { activeOrders: 1, totalCents: 5000 }).status, "OPEN");
  assert.equal(at("2026-10-19T10:00:00Z", { activeOrders: 2 }).status, "AT_CAPACITY");
  assert.equal(at("2026-10-19T10:00:00Z", { totalCents: 5001 }).status, "OVER_ORDER_LIMIT");
  for (const value of [-1, 0.5, NaN, Infinity]) assert.equal(at("2026-10-19T10:00:00Z", { activeOrders: value }).canAcceptNewOrders, false);
  for (const value of [-1, 1.5, NaN, Infinity]) assert.equal(at("2026-10-19T10:00:00Z", { totalCents: value }).canAcceptNewOrders, false);
});
test("merchants can only reasonedly toggle their own operating switch with a revision", () => {
  const change = { expectedRevision: 0, reason: "Closing while we prepare existing orders", acceptingOrders: false };
  assert.deepEqual(parseMerchantOperatingMutation(change, false), change);
  for (const extra of [{ vendorId: "other" }, { policy: policy() }, { approvalStatus: "APPROVED" }, { ownerUserId: "other" }]) assert.throws(() => parseMerchantOperatingMutation({ ...change, ...extra }, false));
});
test("admin policy approval and removal require a target, exact version, reason and at least one setting", () => {
  const base = { vendorId: "fixture_store", expectedRevision: 2, reason: "Reviewed with the merchant before pilot" };
  assert.deepEqual(parseMerchantOperatingMutation({ ...base, policy: null }, true), { ...base, policy: null });
  assert.deepEqual(parseMerchantOperatingMutation({ ...base, policy: policy() }, true).policy, policy());
  for (const change of [{ ...base }, { ...base, acceptingOrders: "true" }, { ...base, vendorId: "../other", acceptingOrders: false }, { ...base, expectedRevision: -1, acceptingOrders: false }, { ...base, expectedRevision: 1.5, acceptingOrders: false }, { ...base, reason: "short", acceptingOrders: false }, { ...base, reason: "a".repeat(1001), acceptingOrders: false }]) assert.throws(() => parseMerchantOperatingMutation(change, true));
});
test("reason character bounds agree with PostgreSQL for non-BMP text", () => {
  const base = { expectedRevision: 0, acceptingOrders: false };
  assert.throws(() => parseMerchantOperatingMutation({ ...base, reason: "😀".repeat(5) }, false));
  assert.equal(parseMerchantOperatingMutation({ ...base, reason: "😀".repeat(10) }, false).reason, "😀".repeat(10));
});
