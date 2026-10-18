import assert from "node:assert/strict";
import test from "node:test";
import { parcelPolicy, projectParcel, readParcelDetails, validateParcelDetails, validateParcelIssue, type ParcelPolicy } from "../lib/parcel";
import { GET } from "../app/api/parcel/policy/route";

const policy: ParcelPolicy = { enabled: true, supportedSizes: ["small", "medium"], version: "synthetic-test-policy-v1", servicePolicy: "Synthetic test-only service policy. No real goods or approved limits are represented." };
const details = () => ({
  version: 1, senderName: "Synthetic Sender", recipientName: "Synthetic Recipient",
  pickupInstructions: "Meet the sender at reception", dropoffInstructions: "Ask for the recipient at the marked entrance",
  description: "Synthetic sealed fixture box", size: "small", handlingInstructions: "Keep the fixture upright",
  contactDisclosureConsent: false, policyVersion: policy.version, policyAccepted: true,
});

test("parcel quoting fails closed without explicit supported service policy", () => {
  for (const partial of [{ enabled: false }, { supportedSizes: [] }, { version: "changed-policy" }]) {
    assert.throws(() => validateParcelDetails(details(), { ...policy, ...partial }), { name: "ValidationError" });
  }
  assert.throws(() => validateParcelDetails({ ...details(), size: "large" }, policy), /not supported/);
  assert.throws(() => validateParcelDetails({ ...details(), policyAccepted: false }, policy), /accept/);
});

test("parcel details preserve explicit names, directions, handling and signed policy facts", () => {
  const input = { ...details(), senderName: "  Synthetic Sender  " };
  const parsed = validateParcelDetails(input, policy);
  assert.equal(parsed.senderName, "Synthetic Sender");
  assert.equal(parsed.pickupInstructions, input.pickupInstructions);
  assert.equal(parsed.dropoffInstructions, input.dropoffInstructions);
  assert.equal(parsed.handlingInstructions, input.handlingInstructions);
  assert.equal(parsed.policyVersion, policy.version);
  assert.equal(parsed.contacts, undefined);
  assert.equal(input.senderName, "  Synthetic Sender  ", "Normalization must not mutate the reviewed source");
  for (const key of ["senderName", "recipientName", "pickupInstructions", "dropoffInstructions", "description", "handlingInstructions"]) {
    assert.throws(() => validateParcelDetails({ ...details(), [key]: "" }, policy), { name: "ValidationError" });
  }
  assert.throws(() => validateParcelDetails({ ...details(), weightKg: 10 }, policy), /Unexpected field/, "No invented weight rule is accepted as a reviewed fact");
});

test("contacts require explicit consent and cannot be smuggled through written fields", () => {
  const contacts = { sender: "+27821111111", recipient: "+27821111112" }; // Synthetic input only, never contacted.
  assert.throws(() => validateParcelDetails({ ...details(), contacts }, policy), /consent/);
  assert.throws(() => validateParcelDetails({ ...details(), contactDisclosureConsent: "true", contacts }, policy), { name: "ValidationError" });
  assert.throws(() => validateParcelDetails({ ...details(), contactDisclosureConsent: true, contacts: { sender: "0821111111" } }, policy), /country code/);
  for (const key of ["senderName", "recipientName", "pickupInstructions", "dropoffInstructions", "description", "handlingInstructions"]) {
    for (const contact of ["Call 0821111111", "Email fixture@example.invalid", "Open https://example.invalid"]) {
      assert.throws(() => validateParcelDetails({ ...details(), [key]: contact }, policy), /optional contact fields/);
    }
  }
  const accepted = validateParcelDetails({ ...details(), contactDisclosureConsent: true, contacts }, policy);
  assert.deepEqual(accepted.contacts, contacts);
  assert.deepEqual(projectParcel(accepted, "assigned-driver")?.contacts, contacts);
  assert.deepEqual(projectParcel(accepted, "feed"), { size: "small" }, "An offer must not disclose parcel people, instructions or contacts");
});

test("saved trips can be projected after quoting closes, and invalid consent never leaks", () => {
  const saved = validateParcelDetails(details(), policy);
  assert.deepEqual(readParcelDetails(saved), saved);
  assert.equal(projectParcel(saved, "assigned-driver")?.contactDisclosureConsent, false);
  assert.equal(projectParcel(saved, "assigned-driver")?.contacts, undefined);
  assert.equal(projectParcel({ ...saved, contacts: { recipient: "+27821111112" } }, "assigned-driver"), null);
  assert.deepEqual(projectParcel(saved, "owner"), saved);
  assert.deepEqual(projectParcel(saved, "operator"), saved);
});

test("policy endpoint exposes only configured public policy and never reads actors", async () => {
  const names = ["NOWWW_PARCEL_ENABLED", "NOWWW_PARCEL_SUPPORTED_SIZES", "NOWWW_PARCEL_POLICY_VERSION", "NOWWW_PARCEL_SERVICE_POLICY"];
  const prior = names.map(name => process.env[name]);
  const globals = globalThis as unknown as { prisma?: unknown }; const previousClient = globals.prisma;
  globals.prisma = new Proxy({}, { get() { throw new Error("Public parcel policy must not read business actors"); } });
  try {
    for (const name of names) delete process.env[name];
    assert.equal(parcelPolicy().enabled, false);
    Object.assign(process.env, { NOWWW_PARCEL_ENABLED: "true", NOWWW_PARCEL_SUPPORTED_SIZES: "small,medium", NOWWW_PARCEL_POLICY_VERSION: policy.version, NOWWW_PARCEL_SERVICE_POLICY: policy.servicePolicy });
    const response = GET(new Request("http://127.0.0.1/api/parcel/policy"));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), policy);
    process.env.NOWWW_PARCEL_SUPPORTED_SIZES = "small,unknown-size";
    assert.equal(parcelPolicy().enabled, false, "Invalid configuration must not silently approve only part of the requested policy");
    process.env.NOWWW_PARCEL_SUPPORTED_SIZES = "small"; process.env.NOWWW_PARCEL_SERVICE_POLICY = "";
    assert.equal(parcelPolicy().enabled, false);
  } finally {
    names.forEach((name, index) => { if (prior[index] === undefined) delete process.env[name]; else process.env[name] = prior[index]; });
    globals.prisma = previousClient;
  }
});

test("issue reports require a known issue, meaningful reason and stable retry key", () => {
  const report = { issue: "FAILED_COLLECTION", reason: "The synthetic sender was unavailable at pickup.", clientIssueId: "11111111-1111-4111-8111-111111111111" };
  assert.deepEqual(validateParcelIssue(report), report);
  for (const change of [{ issue: "RETURNED" }, { reason: "short" }, { clientIssueId: "missing-key" }, { completed: true }]) assert.throws(() => validateParcelIssue({ ...report, ...change }), { name: "ValidationError" });
});
