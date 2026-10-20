import assert from "node:assert/strict";
import test from "node:test";
import { SERVICE_INTAKE_SCOPES, ServiceIntakeValidationError, evaluateServiceIntake, normalizedServiceIntakeScopes, parseServiceIntakeMutation, parseServiceIntakeSnapshot } from "../lib/service-intake-policy";
const checkedAt = "2026-10-20T08:00:00.000Z";
const controls = () => SERVICE_INTAKE_SCOPES.map(scope => ({ scope, accepting: true, revision: 0, reviewStatus: "UNREVIEWED", latestDecision: null }));
const snapshot = () => ({ checkedAt, controls: controls() });
const mutation = () => ({ scope: "RIDE", accepting: false, expectedRevision: 0, reason: "Pause while staffing is checked" });
function reviewed() {
  const value: Record<string, unknown> = { scope: "RIDE", accepting: false, revision: 1, reviewStatus: "REVIEWED", latestDecision: { id: "decision-ride", actorId: "operator", reason: "Pause while staffing is checked", revision: 1, previousAccepting: true, accepting: false, at: checkedAt } };
  return { checkedAt, controls: controls().map(row => row.scope === "RIDE" ? value : row) };
}
test("normalization uses one global-first lock order, deduplicates and rejects unsupported scopes", () => {
  assert.deepEqual(normalizedServiceIntakeScopes(["MERCHANT_COLLECTION", "RIDE", "GLOBAL", "RIDE"]), ["GLOBAL", "RIDE", "MERCHANT_COLLECTION"]);
  for (const value of [[], ["OTHER"], [null], null]) assert.throws(() => normalizedServiceIntakeScopes(value as never), ServiceIntakeValidationError);
});
test("global pause dominates each service while individual controls stay independent", () => {
  for (const scope of SERVICE_INTAKE_SCOPES.slice(1)) {
    const rows = controls(); rows.find(row => row.scope === scope)!.accepting = false;
    assert.equal(evaluateServiceIntake([scope], rows).status, "PAUSED");
    for (const other of SERVICE_INTAKE_SCOPES.slice(1).filter(other => other !== scope)) assert.equal(evaluateServiceIntake([other], rows).status, "OPEN");
    rows.find(row => row.scope === "GLOBAL")!.accepting = false;
    for (const other of SERVICE_INTAKE_SCOPES.slice(1)) assert.equal(evaluateServiceIntake([other], rows).status, "PAUSED");
  }
});
test("all fixed intake switches are test-mode independent and are not an eligibility approval", () => {
  const result = evaluateServiceIntake(["RIDE"], controls()); assert.equal(result.open, true); assert.match(result.reason, /eligibility and availability still apply/);
});
test("missing, duplicate, malformed and mixed-null controls fail closed without throwing", () => {
  const rows = controls();
  for (const invalid of [null, {}, [], rows.filter(row => row.scope !== "GLOBAL"), [...rows, rows[0]], [...rows, null], [...rows, {}], [...rows, { scope: "FORGED", accepting: true, revision: 0 }], rows.map(row => row.scope === "RIDE" ? { ...row, accepting: "true" } : row), rows.map(row => row.scope === "RIDE" ? { ...row, revision: -1 } : row), rows.map(row => row.scope === "RIDE" ? { ...row, revision: 2_147_483_648 } : row)]) {
    assert.equal(evaluateServiceIntake(["RIDE"], invalid).status, "UNAVAILABLE");
  }
});
test("public evaluation never includes an operator reason, actor or raw decision", () => {
  const rows = controls().map(row => ({ ...row, accepting: false, reason: "PRIVATE OPERATOR REASON", actorId: "private-actor", latestDecision: { internal: "private" } }));
  const value = evaluateServiceIntake(["RIDE"], rows); assert.equal(value.status, "PAUSED"); assert.doesNotMatch(JSON.stringify(value), /PRIVATE|private-actor|latestDecision/);
});
test("mutation requires exact fields, supported scope, boolean switch and bounded current revision", () => {
  assert.deepEqual(parseServiceIntakeMutation(mutation()), mutation());
  for (const change of [{ scope: "UNSUPPORTED" }, { accepting: "false" }, { expectedRevision: -1 }, { expectedRevision: 1.5 }, { expectedRevision: "0" }, { expectedRevision: 2_147_483_647 }, { reason: "short" }, { actorId: "forged" }, { approved: true }]) assert.throws(() => parseServiceIntakeMutation({ ...mutation(), ...change }), ServiceIntakeValidationError);
});
test("reason normalization counts Unicode code points consistently with PostgreSQL", () => {
  assert.equal(parseServiceIntakeMutation({ ...mutation(), reason: ` ${"😀".repeat(10)} ` }).reason, "😀".repeat(10));
  assert.equal(parseServiceIntakeMutation({ ...mutation(), reason: "😀".repeat(1000) }).reason.length, 2000);
  for (const count of [9, 1001]) assert.throws(() => parseServiceIntakeMutation({ ...mutation(), reason: "😀".repeat(count) }), ServiceIntakeValidationError);
});
test("snapshot parser reconstructs the exact five scopes and strips unrelated authority claims", () => {
  const value = snapshot(); value.controls.reverse();
  const parsed = parseServiceIntakeSnapshot({ ...value, secret: "hidden", controls: value.controls.map(row => ({ ...row, approved: true, privateExtra: "hidden" })) });
  assert.deepEqual(parsed, snapshot()); assert.doesNotMatch(JSON.stringify(parsed), /hidden|approved/);
});
test("compatibility defaults cannot be presented as a reviewed operator decision", () => {
  const value = snapshot();
  for (const changed of [{ reviewStatus: "REVIEWED" }, { revision: 1 }, { latestDecision: {} }]) assert.throws(() => parseServiceIntakeSnapshot({ ...value, controls: value.controls.map(row => row.scope === "GLOBAL" ? { ...row, ...changed } : row) }), ServiceIntakeValidationError);
});
test("reviewed state requires matching decision revision, outcome and bounded private fields", () => {
  assert.equal(parseServiceIntakeSnapshot(reviewed()).controls.find(row => row.scope === "RIDE")?.reviewStatus, "REVIEWED");
  const base = reviewed(); const decision = (base.controls[1] as { latestDecision: object }).latestDecision;
  for (const changed of [{ revision: 2 }, { accepting: true }, { actorId: "" }, { id: "" }, { reason: "short" }, { reason: "x".repeat(1001) }, { at: "bad-time" }, { previousAccepting: "true" }]) assert.throws(() => parseServiceIntakeSnapshot({ ...base, controls: base.controls.map(row => row.scope === "RIDE" ? { ...row, latestDecision: { ...decision, ...changed } } : row) }), ServiceIntakeValidationError);
});
test("malformed, missing, duplicated or unsupported snapshot controls and timestamps are rejected", () => {
  const base = snapshot();
  for (const value of [null, {}, { ...base, checkedAt: "yesterday" }, { ...base, checkedAt: "2026-02-31T00:00:00.000Z" }, { ...base, controls: base.controls.slice(1) }, { ...base, controls: [base.controls[0], ...base.controls.slice(0, 4)] }, { ...base, controls: [...base.controls.slice(0, 4), { ...base.controls[4], scope: "FORGED" }] }, { ...base, controls: [...base.controls.slice(0, 4), null] }]) assert.throws(() => parseServiceIntakeSnapshot(value), ServiceIntakeValidationError);
});
