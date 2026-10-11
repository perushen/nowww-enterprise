import { evaluatePilotHealth, type PreflightCheck } from "./pilot-preflight";

/** Operator-reviewed evidence, not a certification service or provider simulator. */
export const DEMO_GATES = [
  "deployment_migration", "merchant_authorisation", "inventory_prices_pack_sizes",
  "dietary_request_safety", "customer_phone_signin", "signature_request", "complete_editable_cart",
  "explicit_quote_approval", "signed_payment_receipt", "merchant_preparation",
  "fulfilment", "ledger_reconciliation", "whatsapp_device_parity", "failure_recovery",
  "english_native_review", "afrikaans_native_review", "isizulu_native_review",
  "voice_transcript_confirmation", "controlled_research", "privacy_security",
  "performance_cost", "operating_staff_rollback", "visual_baseline",
  "merchant_rejection_refund", "dispatch_delivery_exception", "backup_restore",
] as const;

/** Founder-deferred capability: ordinary commerce does not require halal certification.
 * Dietary safety evidence still covers refusal of unsupported requested claims.
 */
export const DEFERRED_PILOT_CAPABILITIES = ["halal_certified_commerce"] as const;

/** The web pilot is an explicit assessment scope, never completion of Noah 2.0. */
export const WEB_PILOT_EXCLUSIONS = ["whatsapp", "voice", "afrikaans", "isizulu", "controlled_research", "multi_merchant"] as const;
const DEFERRED_WEB_GATES = new Set<string>(["whatsapp_device_parity", "afrikaans_native_review", "isizulu_native_review",
  "voice_transcript_confirmation", "controlled_research"]);
export function demoGatesForScope(scope: unknown): readonly string[] {
  return scope === "first-merchant-web"
    ? [...DEMO_GATES.filter(id => !DEFERRED_WEB_GATES.has(id)), "pilot_scope_approval"] : DEMO_GATES;
}

type RecordValue = Record<string, unknown>;
const obj = (v: unknown): RecordValue => v && typeof v === "object" && !Array.isArray(v) ? v as RecordValue : {};
const text = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= 256;
const sha = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{40}$/.test(v);
const cents = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const timestamp = (v: unknown) => typeof v === "string" ? Date.parse(v) : NaN;

/** Missing, fixture, stale, mismatched and sandbox operational evidence fails closed. */
export function evaluateDemoAcceptance(input: unknown, health: unknown, now = Date.now()) {
  const run = obj(input), journey = obj(run.journey), proofs = obj(run.proofs);
  const checks: PreflightCheck[] = [];
  const check = (id: string, ok: boolean, detail: string) => checks.push({ id, ok, detail });
  const target = run.targetTrl;
  check("target", target === 6 || target === 7, "Choose a documented TRL 6 or 7 assessment target");
  const webPilot = run.scope === "first-merchant-web";
  check("scope", run.scope === "full-section-17" || webPilot, "Use an explicit full Section 17 or first-merchant web assessment scope");
  if (webPilot) {
    const excluded = Array.isArray(run.excludedCapabilities) ? run.excludedCapabilities : [];
    check("web_pilot_boundaries", run.merchantCount === 1 && Array.isArray(run.channels) && run.channels.length === 1 &&
      run.channels[0] === "web" && Array.isArray(run.languages) && run.languages.length === 1 && run.languages[0] === "en" &&
      excluded.length === WEB_PILOT_EXCLUSIONS.length && WEB_PILOT_EXCLUSIONS.every(id => excluded.includes(id)),
      "Declare one merchant, typed English web commerce and all deferred capabilities; reviewed scope approval remains mandatory");
  }
  check("build", sha(run.buildSha) && run.deployedBuildSha === run.buildSha, "Verify the exact deployed candidate SHA independently");
  check("environment", target === 7 ? run.environment === "operational" : ["staging", "operational"].includes(String(run.environment)),
    "TRL 6 needs a representative integrated environment; TRL 7 needs the actual operational environment");
  check("real_sources", run.fixtureData === false && run.merchantAuthorised === true,
    "Use an authorised merchant and actual inventory; fixture checks remain engineering evidence");
  const healthTime = timestamp(obj(health).time);
  check("fresh_health", Number.isFinite(healthTime) && healthTime <= now + 60_000 && now - healthTime <= 5 * 60_000,
    "Read current environment health, not a cached release report");
  checks.push(...evaluatePilotHealth(health, { whatsapp: !webPilot, livePayments: target === 7 }, now).checks);
  check("provider_mode", journey.provider === "paystack" && (target === 7 ? journey.paymentMode === "live" : ["test", "live"].includes(String(journey.paymentMode))) &&
    journey.paymentMode === obj(obj(health).enterprise).paymentMode,
    "Record the current provider mode; sandbox settlement cannot substantiate operational payments");
  check("order_trace", text(journey.orderId) && text(journey.quoteId) && text(journey.providerReceiptId) && journey.receiptOrderId === journey.orderId,
    "Bind the signed provider receipt to this approved order");
  check("money", journey.currency === "ZAR" && cents(journey.approvedCents) && journey.approvedCents > 0 &&
    journey.approvedCents === journey.receiptCents && journey.approvedCents === journey.orderCents && journey.ledgerBalanceCents === 0,
    "Approved quote, provider receipt and order amounts must match in cents; reconcile the ledger");
  const approved = timestamp(journey.approvedAt), paid = timestamp(journey.paidAt), fulfilled = timestamp(journey.fulfilledAt);
  check("sequence", Number.isFinite(approved) && approved <= paid && paid <= fulfilled && fulfilled <= now + 60_000 && now - approved <= 7 * 86400_000,
    "Record a recent, ordered approval, payment and completed handover");
  check("complete_order", journey.requiredIngredientGaps === 0 && journey.unknownPackSizes === 0 && journey.status === "COMPLETED",
    "The signature curry must cover every required ingredient and quantity, and reach fulfilled status");
  for (const id of demoGatesForScope(run.scope)) {
    const proof = obj(proofs[id]), captured = timestamp(proof.capturedAt);
    check(id, proof.status === "pass" && proof.buildSha === run.buildSha && text(proof.reviewedBy) &&
      text(proof.artifactRef) && typeof proof.sha256 === "string" && /^[a-f0-9]{64}$/.test(proof.sha256) &&
      Number.isFinite(captured) && captured <= now + 60_000 && now - captured <= 7 * 86400_000,
      "Require current, reviewed evidence from this candidate; the CLI also checks local artifact integrity");
  }
  const ok = checks.every(c => c.ok);
  return { ok, status: ok ? "EVIDENCE_COMPLETE_REVIEW_REQUIRED" : "BLOCKED", targetTrl: target === 6 || target === 7 ? target : null,
    certifiedTrl: null, assessedScope: run.scope, excludedCapabilities: webPilot ? [...WEB_PILOT_EXCLUSIONS] : [],
    deferredCapabilities: [...DEFERRED_PILOT_CAPABILITIES], checks,
    note: "This checks operator-supplied evidence and health within the declared scope. It does not complete excluded capabilities, independently authenticate provider exports, certify TRL, approve a release or execute a payment." };
}
