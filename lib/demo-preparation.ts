import { demoGatesForScope, WEB_PILOT_EXCLUSIONS, DEFERRED_PILOT_CAPABILITIES } from "./demo-acceptance";

export type DemoScope = "full-section-17" | "first-merchant-web";

/** Empty capture forms, never merchant, provider, deployment or release evidence. */
export function prepareDemoManifest(originInput: string, sourceSha: string, scopeInput: string = "full-section-17") {
  let origin: URL;
  try { origin = new URL(originInput); } catch { throw new Error("Invalid staging origin"); }
  if (origin.protocol !== "https:" || origin.username || origin.password || origin.search || origin.hash ||
      origin.pathname !== "/" || ["nowww.co.za", "www.nowww.co.za"].includes(origin.hostname.replace(/\.$/, ""))) {
    throw new Error("Use an isolated HTTPS staging origin without credentials, path, query or fragment");
  }
  if (!/^[a-f0-9]{40}$/.test(sourceSha)) throw new Error("Use an exact 40-character candidate SHA");
  if (!["full-section-17", "first-merchant-web"].includes(scopeInput)) throw new Error("Invalid demo scope");
  const scope = scopeInput as DemoScope;
  return {
    targetTrl: 6, scope, origin: origin.origin, buildSha: sourceSha, deployedBuildSha: null,
    environment: "staging", fixtureData: null, merchantAuthorised: null,
    deferredCapabilities: [...DEFERRED_PILOT_CAPABILITIES],
    ...(scope === "first-merchant-web" ? {
      merchantCount: 1, channels: ["web"], languages: ["en"], excludedCapabilities: [...WEB_PILOT_EXCLUSIONS],
    } : {}),
    journey: {
      orderId: null, quoteId: null, providerReceiptId: null, receiptOrderId: null,
      provider: null, paymentMode: null, currency: null,
      approvedCents: null, receiptCents: null, orderCents: null, ledgerBalanceCents: null,
      approvedAt: null, paidAt: null, fulfilledAt: null, requiredIngredientGaps: null,
      unknownPackSizes: null, status: null,
    },
    proofs: Object.fromEntries(demoGatesForScope(scope).map(id => [id, {
      status: "not-run", buildSha: sourceSha, capturedAt: null, reviewedBy: null, artifactRef: null, sha256: null,
    }])),
  };
}

export const DEMO_JOURNEY = [
  "Customer signs in on the representative phone",
  "Customer asks Noah for a mutton curry for eight",
  "Noah matches actual authorised merchant products; requested dietary claims require evidence",
  "Customer edits cart and confirms delivery address",
  "Backend verifies current price, stock, packs and delivery eligibility",
  "Customer explicitly approves and completes Paystack sandbox checkout",
  "Actual provider sends a signed, matching webhook",
  "Backend records authoritative payment evidence",
  "Merchant receives and accepts the same order",
  "Inventory reservation and deduction remain consistent",
  "Merchant prepares and marks ready for collection",
  "Approved General accepts the assignment",
  "General collects using actual location and pickup confirmation",
  "Customer receives truthful progress notifications",
  "General delivers with customer handover proof",
  "All views report the same completed order",
  "Admin sees the order, delivery, payment and audit trail",
  "Finance reconciles provider, order and ledger amounts",
] as const;
