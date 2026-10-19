import assert from "node:assert/strict";
import { after, test } from "node:test";
import { parseExpiryDate } from "../lib/document-expiry-contract";
import {
  assertDriverDocumentEligibility,
  DriverDocumentExpiryError,
  evaluateDriverDocumentExpiry,
  readDriverDocumentExpiry,
} from "../lib/driver-document-expiry";

const now = new Date("2026-10-18T10:00:00Z");
const originalRequired = process.env.NOWWW_DRIVER_DOCUMENT_EXPIRY_REQUIRED;
after(() => {
  if (originalRequired === undefined) delete process.env.NOWWW_DRIVER_DOCUMENT_EXPIRY_REQUIRED;
  else process.env.NOWWW_DRIVER_DOCUMENT_EXPIRY_REQUIRED = originalRequired;
});
const reviewed = (kind: string, date = "2026-11-30", extra = {}) => ({
  id: `${kind}-reviewed`, kind, uploadedAt: new Date("2026-10-10T10:00:00Z"),
  declaredExpiryDate: date, verifiedExpiryDate: date, expiryDecision: "VERIFIED",
  expiryReviewedAt: new Date("2026-10-11T10:00:00Z"), expiryReviewVersion: 1, ...extra,
});
const current = () => [reviewed("license"), reviewed("registration", "2026-12-31")];

test("printed expiry dates accept real Gregorian calendar days and preserve exact dates", () => {
  for (const date of ["2024-02-29", "2000-02-29", "0001-01-01", "0099-12-31", "9999-12-31"]) {
    assert.equal(parseExpiryDate(date), date);
  }
  for (const absent of [null, undefined, ""]) assert.equal(parseExpiryDate(absent), null);
});

test("invalid or ambiguous dates cannot be coerced into an operator decision", () => {
  for (const value of ["2026-02-29", "1900-02-29", "2026-04-31", "2026-00-01", "2026-13-01", "2026-01-00", "0000-01-01", "26-01-01", "2026-1-01", "2026-01-1", "18/10/2026", "2026-10-18T00:00:00Z", " 2026-10-18", "2026-10-18 ", " ", 20261018, {}, [], true, new Date()]) {
    assert.throws(() => parseExpiryDate(value), Error, `must reject ${String(value)}`);
  }
});

test("legacy missing expiry remains explicitly unknown with migration enforcement disabled", () => {
  const summary = evaluateDriverDocumentExpiry([], now, false);
  assert.equal(summary.state, "MISSING");
  assert.equal(summary.canReceiveNewJobs, true);
  assert.equal(summary.verificationRequired, false);
  assert.equal(summary.nextExpiryDate, null);
  assert.deepEqual(summary.documents.map(row => [row.kind, row.state, row.documentId]), [
    ["license", "MISSING", null], ["registration", "MISSING", null], ["pdp", "MISSING", null],
  ]);
});

test("strict migration enforcement blocks missing and applicant-only future declarations", () => {
  assert.equal(evaluateDriverDocumentExpiry([], now, true).canReceiveNewJobs, false);
  const declarations = current().map(row => ({ id: row.id, kind: row.kind, uploadedAt: row.uploadedAt, declaredExpiryDate: row.declaredExpiryDate }));
  for (const strict of [false, true]) {
    const summary = evaluateDriverDocumentExpiry(declarations, now, strict);
    assert.equal(summary.state, "PENDING");
    assert.equal(summary.canReceiveNewJobs, !strict);
  }
});

test("both required current reviews authorize new work; absent PDP does not change eligibility", () => {
  const summary = evaluateDriverDocumentExpiry(current(), now, true);
  assert.equal(summary.state, "CURRENT");
  assert.equal(summary.canReceiveNewJobs, true);
  assert.equal(summary.nextExpiryDate, "2026-11-30");
  assert.equal(summary.documents.find(row => row.kind === "pdp")?.state, "MISSING");
});

test("optional PDP expiry or rejection is visible without rejecting otherwise current required documents", () => {
  for (const pdp of [reviewed("pdp", "2026-01-01"), reviewed("pdp", "2026-11-30", { expiryDecision: "REJECTED" })]) {
    const summary = evaluateDriverDocumentExpiry([...current(), pdp], now, true);
    assert.equal(summary.canReceiveNewJobs, true);
    assert.equal(summary.state, "CURRENT");
    assert.equal(summary.documents.find(row => row.kind === "pdp")?.state, pdp.expiryDecision === "REJECTED" ? "REJECTED" : "EXPIRED");
  }
});

test("a printed date remains valid through its South African day, then expires at 22:00 UTC", () => {
  const rows = current().map(row => ({ ...row, declaredExpiryDate: "2026-10-18", verifiedExpiryDate: "2026-10-18" }));
  assert.equal(evaluateDriverDocumentExpiry(rows, new Date("2026-10-18T21:59:59.999Z"), true).state, "CURRENT");
  assert.equal(evaluateDriverDocumentExpiry(rows, new Date("2026-10-18T22:00:00.000Z"), true).state, "EXPIRED");
  assert.equal(evaluateDriverDocumentExpiry(rows, new Date("2026-10-18T22:00:00.000Z"), false).canReceiveNewJobs, false);
});

test("a known required expiry or rejection blocks even during the legacy migration period", () => {
  for (const replacement of [reviewed("license", "2026-10-17"), reviewed("license", "2027-01-01", { expiryDecision: "REJECTED" })]) {
    for (const strict of [false, true]) {
      const summary = evaluateDriverDocumentExpiry([replacement, reviewed("registration")], now, strict);
      assert.equal(summary.canReceiveNewJobs, false);
      assert.equal(summary.state, replacement.expiryDecision === "REJECTED" ? "REJECTED" : "EXPIRED");
    }
  }
  const declaration = { id: "old-declared", kind: "license", uploadedAt: now, declaredExpiryDate: "2026-10-17" };
  assert.equal(evaluateDriverDocumentExpiry([declaration, reviewed("registration")], now, false).canReceiveNewJobs, false);
});

test("a newer unreviewed upload cannot erase an expired or rejected operator decision", () => {
  for (const decision of ["VERIFIED", "REJECTED"]) {
    const old = reviewed("license", "2026-10-17", { expiryDecision: decision });
    const newer = { id: "new-upload", kind: "license", uploadedAt: now, declaredExpiryDate: "2028-01-01" };
    const summary = evaluateDriverDocumentExpiry([newer, reviewed("registration"), old], now, false);
    const license = summary.documents.find(row => row.kind === "license")!;
    assert.equal(summary.canReceiveNewJobs, false);
    assert.equal(license.documentId, old.id);
    assert.equal(license.pendingReplacement, true);
  }
});

test("a newer unreviewed future declaration cannot hide a known expired applicant declaration", () => {
  const expired = { id: "expired-declaration", kind: "license", uploadedAt: new Date("2026-10-01"), declaredExpiryDate: "2026-10-17" };
  const replacement = { id: "future-declaration", kind: "license", uploadedAt: now, declaredExpiryDate: "2028-01-01" };
  const summary = evaluateDriverDocumentExpiry([replacement, expired, reviewed("registration")], now, false);
  assert.equal(summary.state, "EXPIRED");
  assert.equal(summary.canReceiveNewJobs, false);
  assert.equal(summary.documents[0].documentId, expired.id);
  assert.equal(summary.documents[0].pendingReplacement, true);
});

test("canonical review follows latest explicit review time rather than upload order or input ordering", () => {
  const oldUploadNewReview = reviewed("license", "2027-01-01", { id: "old-upload-new-review", uploadedAt: new Date("2026-01-01"), expiryReviewedAt: new Date("2026-10-18T09:00:00Z") });
  const newUploadOldReview = reviewed("license", "2026-01-01", { id: "new-upload-old-review", expiryReviewedAt: new Date("2026-10-18T08:00:00Z") });
  for (const rows of [[oldUploadNewReview, newUploadOldReview], [newUploadOldReview, oldUploadNewReview]]) {
    const summary = evaluateDriverDocumentExpiry([...rows, reviewed("registration")], now, true);
    assert.equal(summary.state, "CURRENT");
    assert.equal(summary.documents[0].documentId, oldUploadNewReview.id);
  }
});

test("an applicant declaration cannot override a verified printed date", () => {
  const rows = [reviewed("license", "2026-01-01", { declaredExpiryDate: "2030-01-01" }), reviewed("registration")];
  assert.equal(evaluateDriverDocumentExpiry(rows, now, false).state, "EXPIRED");
});

test("a decision marker without actual review metadata never becomes CURRENT", () => {
  const row = reviewed("license", "2027-01-01", { expiryReviewedAt: null });
  const summary = evaluateDriverDocumentExpiry([row, reviewed("registration")], now, true);
  assert.equal(summary.state, "PENDING");
  assert.equal(summary.canReceiveNewJobs, false);
});

test("database eligibility read is owner-scoped and excludes unrelated private document fields", async () => {
  let input: unknown;
  const db = { onboardingDocument: { findMany: async (args: unknown) => { input = args; return current(); } } };
  const summary = await readDriverDocumentExpiry("owner-only", db as never, now);
  assert.equal(summary.state, "CURRENT");
  assert.deepEqual((input as { where: unknown }).where, { userId: "owner-only", kind: { in: ["license", "registration", "pdp"] } });
  const selected = (input as { select: Record<string, boolean> }).select;
  assert.equal(selected.storagePath, undefined);
  assert.equal(selected.originalName, undefined);
  assert.equal(selected.expiryReviewedById, undefined);
});

test("server eligibility throws a typed forbidden result for known expired documents and strict unknowns", async () => {
  for (const [rows, strict] of [[[], "true"], [[reviewed("license", "2026-01-01")], "false"]] as const) {
    process.env.NOWWW_DRIVER_DOCUMENT_EXPIRY_REQUIRED = strict;
    const db = { onboardingDocument: { findMany: async () => rows } };
    await assert.rejects(assertDriverDocumentEligibility("owner-only", db as never, now), error => {
      assert.ok(error instanceof DriverDocumentExpiryError);
      assert.equal(error.status, 403);
      assert.equal(error.summary.canReceiveNewJobs, false);
      return true;
    });
  }
});
