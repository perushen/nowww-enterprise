# End-to-end demonstration and TRL evidence

Status: NOT YET VALIDATED. This is an executable rehearsal contract, not a readiness certificate. Preserve the approved lockup, copy, typography, palette and 3D icons. No production deployment, live payment activation or invented merchant partnership is authorised by this document.

## What counts

TRL 6 requires a system prototype demonstrated in a relevant environment. TRL 7 requires demonstration in the operational environment. Software evidence must show realistic problems, integrated systems and documented performance. Definitions: https://www.energy.gov/cmei/technology-readiness-levels-trls and https://esto.nasa.gov/trl/. These definitions guide an assessment; this project has no independent TRL certification. A web build, unit tests, configuration flags or a simulated payment cannot establish the whole system's maturity.

Keep three evidence levels distinct:

| Rehearsal | Allowed evidence | Conclusion |
| --- | --- | --- |
| Engineering | Local disposable database, clearly labelled fixtures, internal payment simulation | Component integration and regressions only |
| TRL 6 candidate | Exact staged build, authorised real merchant data, reviewed dietary sources, representative devices, provider sandbox receipts, staffed fulfilment rehearsal | Relevant-environment demonstration for human assessment |
| TRL 7 candidate | Approved deployed prototype, actual customers/merchant/General/support/finance, operational provider integration, actual authorised fulfilment and measured workload | Operational feasibility for human assessment |

The full Section 17 scope includes controlled research, consented voice, English/Afrikaans/isiZulu native evaluation and linked WhatsApp parity. A text-only or collection-only demo may be useful but needs an explicit reduced scope decision and cannot be presented as completion of the full solution. The current checkout is per merchant/category; demonstrate every branch and cumulative fees rather than claim a single consolidated multi-merchant payment.

## Before inviting a customer

1. Record the candidate SHA and independently verify the deployed SHA, migration status and environment origin. Rehearse the additive migration, schema agreement, backup/restore and application rollback in staging. GitHub PR approval or passing CI does not deploy it.
2. Obtain the merchant's actual agreement, pickup/delivery coverage, current product IDs and pack sizes, confirmed prices, counted/untracked stock contract and product-specific dietary sources. The merchant updates unreserved counts through PATCH /api/vendors/products/stock. The allowlisted MFA operator reviews evidence through POST /api/admin/products/evidence. Never import fabricated certificate/stock fixtures into staging's actual merchant catalogue or production.
3. Staff the customer, merchant, General (for delivery), support and finance roles with their own authenticated sessions. Verify ownership isolation and sign-in on a real phone. Obtain evaluation/recording consent. Keep personal data, tokens, addresses and unredacted provider exports out of the evidence bundle and git.
4. Check the selected provider mode and account capability. For TRL 6 use an authorised sandbox checkout and record the matching signed provider receipt. Returning from hosted checkout or saying PAID on WhatsApp is insufficient. The webhook path is /api/webhooks/paystack. Never use PAYSTACK_WEBHOOK_CONFIGURED to manufacture proof.
5. Verify at least three consecutive scheduled recovery, push and WhatsApp runs at the configured cadence. Require a recovery heartbeat within 15 minutes and healthy push/WhatsApp queues. Inspect failures rather than retry financial recovery just to turn a health indicator green.

## Presenter's journey

1. Open the exact candidate on the customer's phone. Sign in, then enter: “Noah, get me everything for a halal mutton curry for eight people.” Record start time. Show truthful progress, serving count, general-knowledge recipe attribution, actual merchant selections, sources and explicit assumptions.
2. Review every required ingredient, verified pack coverage and product evidence. No required gaps or unknown pack quantities may remain for a claim of a complete curry. Show current price breakdown and verified fulfilment costs/terms; unknown availability or delivery estimates remain gaps.
3. Change the servings and a quantity, then return to eight. Switch to the linked WhatsApp account, run BASKET, edit a line, and refresh web. Confirm identical canonical items, constraints and version. Demonstrate a stale edit requiring re-review. A customer login/link is required; phone possession alone grants no cart access.
4. Obtain the exact server quote. Show amount, merchant/category branch, fulfilment and any delivery fee. Verify that no booking exists before explicit approval. Approve once; retry the same confirmation and show the same booking and one stock reservation.
5. Open hosted checkout, complete the authorised provider payment and wait for the matching signed receipt. Record quote/order/receipt references and integer cents. Show pending rather than success while receipt is missing. Inspect any payment error without creating a replacement order blindly.
6. Merchant signs in, sees the paid order, marks preparing then ready. For delivery, an approved General accepts, collects and completes with the actual verified handover/OTP controls. For collection, the customer confirms actual collection only once ready. Show the completed order to the customer and merchant.
7. Finance reconciles the order's immutable lines, provider amount/fees, merchant/General amounts, balanced ledger and receipt. Support finds the complete audit trail. Inspect notification delivery on the real phone. Record monotonic time to actionable cart, corrections, clarifications and consented satisfaction; never substitute parser latency.
8. Rehearse a second merchant branch with cumulative budget/fees preserved. Run native-speaker requests and consented recordings for all three languages and mixed-language constraints. Exercise controlled research with actual attribution, malicious source text and no tool/financial authority escalation. Missing capabilities are blockers, not presenter workarounds.

## Failure rehearsal

Use authorised staging cases: unavailable ingredient, revoked/expired dietary source, last counted unit taken by another buyer, budget exceeded after delivery fee, stale cart/quote, catalogue or routing outage, interrupted hosted checkout, duplicate/late signed payment, unpaid reservation expiry, merchant rejection, unavailable General, failed handover, refund/reconciliation mismatch, WhatsApp retry and wrong-account access. Preserve the original approval and audit records. Demonstrate recovery and ledger invariants without claiming simulated events are external provider proof.

## Capture and check evidence

Copy docs/DEMO_EVIDENCE_TEMPLATE.json into a private evidence folder outside git. It intentionally starts with missing values and not-run gates. Fill fields only from observed results. `origin` must match the environment checked; `buildSha` and `deployedBuildSha` must match the actual candidate. `journey` identifies one real completed order and its approved quote and matching provider receipt. All monetary values use ZAR integer cents. Set targetTrl 6 for staging/sandbox or 7 only for an approved operational/live-payment assessment.

Each proof needs status pass, the candidate build SHA, capture timestamp, the accountable reviewer's pseudonymous identifier, a local relative redacted artifact path and its SHA-256. Keep artifacts inside the folder (symlinks escaping it are refused). An artifact may be a redacted log/export, device recording or reviewed evaluation report; a filled boolean is insufficient. Gate evidence must be no older than seven days. Calculate artifact hashes using `sha256sum <artifact>`; do not hash an empty placeholder and call it proof.

Run:

```sh
npm run demo:acceptance -- /absolute/private-evidence/manifest.json https://candidate.example
```

The script performs only a GET of /api/health and local evidence reads. It creates no account/order, modifies no provider configuration and sends no notification. BLOCKED exits 1. EVIDENCE_COMPLETE_REVIEW_REQUIRED exits 0 but never assigns a certified TRL or approves release. Local hashes detect changed files; they do not authenticate provider exports or replace independent review. The human assessor verifies the actual sources, workload, scope and operational representativeness.

Existing reproducible engineering checks: npm test; npm run typecheck; npm run lint; npm run build; CI PostgreSQL migrations and npm run test:integration against the guarded local nowww_ci database. The signature PostgreSQL test now composes recipe planning, serving edit, durable cart, signed quote/ownership, explicit confirmation, immutable lines and replay-safe reservation. It deliberately ends UNPAID and does not claim external checkout, real merchant fulfilment, voice or TRL proof.

## Current external gates (9 October 2026)

PR #34 remains unmerged; production is not this candidate. The fresh public health check at 04:15 UTC showed database and email sign-in evidence, Paystack test mode with no signed-webhook proof, recovery 105 minutes old, stale push scheduling and one failed WhatsApp reply. These are demo blockers even when older health thresholds label recovery not stalled. Vercel deployment inspection was denied by connector scope. Actual authorised merchant inventory/evidence, complete provider/device/fulfilment rehearsal and language/voice/research evidence remain missing. No TRL 6–7 claim is supported yet.

## Optional Yoco checkout

The pilot can use Yoco when explicitly configured. See [YOCO_SETUP.md](YOCO_SETUP.md). Record `journey.provider: "yoco"` only when deployment health reports Yoco as the selected provider and a matched, signed receipt in the same test/live mode. Paystack evidence cannot satisfy Yoco's payment gates. Yoco test transactions cannot be refunded; synthetic reversal tests do not satisfy an actual refund gate or TRL 7. WhatsApp/native links must pass through the verified NOWWW forwarding document, and live account/domain approval plus a real-device checkout and an authorised full refund remain release requirements.
