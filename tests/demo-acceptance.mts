import assert from "node:assert/strict";
import test from "node:test";
import { DEMO_GATES, WEB_PILOT_EXCLUSIONS, demoGatesForScope, evaluateDemoAcceptance } from "../lib/demo-acceptance";

const now = Date.parse("2026-10-09T05:00:00Z"), at = new Date(now - 60_000).toISOString(), build = "a".repeat(40);
const health = () => ({ time: new Date(now).toISOString(), db: "up", enterprise: {
  ready: true, blocking: [], adminLocked: true, emailSignInProven: true, emailSignInLastAt: at,
  paymentsConfigured: true, paymentProvider: "paystack", paymentMode: "test", paystackWebhookMode: "test", paystackWebhookProven: true, paystackWebhookLastAt: at,
}, pilot: { recoverySweepConfigured: true, recoverySweep: { stalled: false, lastRanAt: at, minutesAgo: 1 } },
push: { workerStalled: false, abandoned: 0, schedulerStalled: false, workerLastRanAt: at },
whatsapp: { configured: true, inboundConfigured: true, webhookLastAt: at, queue: { workerStalled: false, workerLastRanAt: at, pending: 0, failed: 0, reviewRequired: 0 } } });
const manifest = () => ({ targetTrl: 6, scope: "full-section-17", buildSha: build, deployedBuildSha: build,
  environment: "staging", fixtureData: false, merchantAuthorised: true,
  journey: { orderId: "order", quoteId: "quote", providerReceiptId: "receipt", receiptOrderId: "order", provider: "paystack",
    paymentMode: "test", currency: "ZAR", approvedCents: 50000, receiptCents: 50000, orderCents: 50000, ledgerBalanceCents: 0,
    approvedAt: at, paidAt: at, fulfilledAt: at, requiredIngredientGaps: 0, unknownPackSizes: 0, status: "COMPLETED" },
  proofs: Object.fromEntries(DEMO_GATES.map(id => [id, { status: "pass", buildSha: build, capturedAt: at, reviewedBy: "isolated-test-reviewer", artifactRef: `${id}.json`, sha256: "b".repeat(64) }])),
});

test("complete submitted evidence remains subject to review and never certifies a TRL", () => {
  const result = evaluateDemoAcceptance(manifest(), health(), now);
  assert.equal(result.ok, true); assert.equal(result.status, "EVIDENCE_COMPLETE_REVIEW_REQUIRED"); assert.equal(result.certifiedTrl, null);
});
test("unit or fixture runs, missing features and evidence from another build cannot establish the full demo", () => {
  for (const change of [
    (m: ReturnType<typeof manifest>) => { m.fixtureData = true; },
    (m: ReturnType<typeof manifest>) => { m.merchantAuthorised = false; },
    (m: ReturnType<typeof manifest>) => { m.deployedBuildSha = "c".repeat(40); },
    (m: ReturnType<typeof manifest>) => { m.scope = "web-only"; },
    (m: ReturnType<typeof manifest>) => { delete m.proofs.isizulu_native_review; },
    (m: ReturnType<typeof manifest>) => { m.proofs.controlled_research.buildSha = "c".repeat(40); },
  ]) { const m = manifest(); change(m); assert.equal(evaluateDemoAcceptance(m, health(), now).ok, false); }
});
test("payment success on a different order, different amount, incomplete cart or reverse approval sequence is refused", () => {
  for (const change of [
    (m: ReturnType<typeof manifest>) => { m.journey.receiptOrderId = "another-order"; },
    (m: ReturnType<typeof manifest>) => { m.journey.receiptCents++; },
    (m: ReturnType<typeof manifest>) => { m.journey.ledgerBalanceCents = 1; },
    (m: ReturnType<typeof manifest>) => { m.journey.requiredIngredientGaps = 1; },
    (m: ReturnType<typeof manifest>) => { m.journey.unknownPackSizes = 1; },
    (m: ReturnType<typeof manifest>) => { m.journey.approvedAt = new Date(now).toISOString(); },
  ]) { const m = manifest(); change(m); assert.equal(evaluateDemoAcceptance(m, health(), now).ok, false); }
});
test("old reports, future-dated evidence and stale continuous recovery fail closed", () => {
  const h = health(); h.pilot.recoverySweep.minutesAgo = 105;
  assert.equal(evaluateDemoAcceptance(manifest(), h, now).ok, false);
  for (const at of [new Date(now + 120_000).toISOString(), new Date(now - 8 * 86400_000).toISOString()]) {
    const m = manifest(); m.proofs.signature_request.capturedAt = at;
    assert.equal(evaluateDemoAcceptance(m, health(), now).ok, false);
  }
  h.time = new Date(now - 6 * 60_000).toISOString();
  assert.equal(evaluateDemoAcceptance(manifest(), h, now).checks.find(c => c.id === "fresh_health")?.ok, false);
});
test("sandbox payment or staging environment cannot support TRL 7", () => {
  const m = manifest(); m.targetTrl = 7;
  assert.equal(evaluateDemoAcceptance(m, health(), now).ok, false);
  m.environment = "operational";
  assert.equal(evaluateDemoAcceptance(m, health(), now).ok, false);
  const h = health(); h.enterprise.paymentMode = "live"; h.enterprise.paystackWebhookMode = "live"; m.journey.paymentMode = "live";
  assert.equal(evaluateDemoAcceptance(m, h, now).ok, true);
});
test("malformed inputs cannot claim acceptance", () => {
  for (const m of [null, [], {}, { targetTrl: 7, proofs: true }]) assert.equal(evaluateDemoAcceptance(m, health(), now).ok, false);
});

test("general demo needs dietary safety review, not a halal certificate", () => {
  const m = manifest();
  assert.equal("dietary_sources" in m.proofs, false);
  const result = evaluateDemoAcceptance(m, health(), now);
  assert.equal(result.ok, true);
  assert.deepEqual(result.deferredCapabilities, ["halal_certified_commerce"]);
  delete m.proofs.dietary_request_safety;
  assert.equal(evaluateDemoAcceptance(m, health(), now).checks.find(c => c.id === "dietary_request_safety")?.ok, false);
});

const webManifest = () => {
  const full = manifest();
  return { ...full, scope: "first-merchant-web", merchantCount: 1, channels: ["web"], languages: ["en"],
    excludedCapabilities: [...WEB_PILOT_EXCLUSIONS] as string[],
    proofs: Object.fromEntries(demoGatesForScope("first-merchant-web").map(id => [id,
      { status: "pass", buildSha: build, capturedAt: at, reviewedBy: "isolated-test-reviewer", artifactRef: `${id}.json`, sha256: "b".repeat(64) }])) };
};
test("an explicitly scoped one-merchant web rehearsal can proceed without optional WhatsApp or speech", () => {
  const m = webManifest(), h = health(); h.whatsapp.configured = false;
  const result = evaluateDemoAcceptance(m, h, now);
  assert.equal(result.ok, true); assert.equal(result.certifiedTrl, null);
  assert.equal(result.assessedScope, "first-merchant-web"); assert.deepEqual(result.excludedCapabilities, WEB_PILOT_EXCLUSIONS);
  assert.ok(!result.checks.some(c => c.id === "controlled_research"));
  assert.ok(result.checks.some(c => c.id === "backup_restore"));
  assert.ok(result.checks.some(c => c.id === "dispatch_delivery_exception"));
});
test("the narrowed web scope refuses missing approval, undeclared exclusions and broader merchant/channel claims", () => {
  for (const mutate of [
    (m: ReturnType<typeof webManifest>) => { delete m.proofs.pilot_scope_approval; },
    (m: ReturnType<typeof webManifest>) => { m.excludedCapabilities.pop(); },
    (m: ReturnType<typeof webManifest>) => { m.merchantCount = 2; },
    (m: ReturnType<typeof webManifest>) => { m.channels.push("whatsapp"); },
    (m: ReturnType<typeof webManifest>) => { m.languages.push("zu"); },
    (m: ReturnType<typeof webManifest>) => { delete m.proofs.backup_restore; },
    (m: ReturnType<typeof webManifest>) => { m.journey.requiredIngredientGaps = 1; },
  ]) { const m = webManifest(); mutate(m); assert.equal(evaluateDemoAcceptance(m, health(), now).ok, false); }
});
test("changing a web pilot manifest to full scope cannot silently skip full signature requirements", () => {
  const m = webManifest(); m.scope = "full-section-17";
  const result = evaluateDemoAcceptance(m, health(), now);
  assert.equal(result.ok, false); assert.equal(result.checks.find(c => c.id === "controlled_research")?.ok, false);
});
test("scoped payment proof cannot be reused across provider modes", () => {
  const h = health(); h.enterprise.paystackWebhookMode = "live";
  assert.equal(evaluateDemoAcceptance(webManifest(), h, now).checks.find(c => c.id === "payment_webhook")?.ok, false);
});
