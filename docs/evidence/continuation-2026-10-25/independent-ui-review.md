# Independent source review: payment and native recovery

25 October 2026 SAST. This is independent source review, not an independently executed handset test. Browser-group counts are owned by the implementing specialists and must retain their controlled HTTP/session/wallet boundaries in the integrated evidence packet.

## Native ride and tracking

Reviewed `mobile/app/ride.tsx`, `mobile/src/ride-recovery.ts`, `mobile/src/api.ts`, `mobile/app/track.tsx` and the chat-open adapter. The ride reference is persisted before confirmation, contains only an opaque account-scoped ID, and is recovered by owner-authorized GET rather than automatically repeating POST. Wrong IDs/types/states and unresolved 404/transport errors cannot clear the reference or authorize a new request. Native storage queues preserve a timed-out operation until it actually settles, preventing a late deletion overtaking a later save.

Tracking renders only a booking bound to the current principal, requested ID and focus/revision scope. Account/focus changes abort work and retire addresses, handover codes, messages and actions. Late GET/POST replies cannot navigate or repopulate another account. Revoked 401/403 responses clear private snapshots. Chat opening passes cancellation and checks scope before navigation. Collection shows the customer's code for merchant verification and removes customer self-completion, consistent with the server contract.

The specialist reports reproducing the old delayed-GET cross-account disclosure and passing controlled regressions afterward. Read those actual before/after artifacts; this review does not invent a separately executed reproduction. Real handset SecureStore, navigation lifecycle, hosted Supabase identity and background operation remain external acceptance.

## Native checkout

Reviewed `mobile/app/checkout.tsx` and `lib/checkout-url.ts`. Account/booking/focus scope is checked after awaits and immediately before browser handoff. Provider URLs require exact approved HTTPS hosts without credentials or custom ports. Returning to focus or app-active reads the existing provider reference and booking state, without automatically creating checkout. Uncertain initialization with no provider claim stays blocked; a known claim is recovered through its original provider. Unsupported x402 ownership cannot silently open Stripe/Paystack instead.

**Historical finding, now closed in the controlled candidate:** the initial native checkout displayed gross `booking.total` rather than an itemized integer-minor-unit credit-adjusted amount. It never sent that displayed number to the provider. The subsequent financial follow-up now validates explicit ZAR integer totals and credits, separately shows order total/credit/amount due, blocks malformed snapshots and avoids a redundant payment on fully credited orders. Legacy float-only rows are labelled as order totals rather than asserted amounts due. Closure evidence is recorded below; device/provider acceptance is still separate.

## Web test-crypto checkout

Reviewed `app/checkout/x402/X402Checkout.tsx`. Owner/booking changes remount scoped state and retire late replies. Validated DTOs bind the booking, pinned test chain/asset, exact recipient/amount, resource query, bounded integer/rational conversion and immutable original review. Local marker persistence failure prevents sending payment proof. Wallet signing requires an explicit button; network/account checks and current identity fences precede proof submission. A signature is never displayed as paid; unknown submission/processing permits status reads only.

### Material findings sent to the lead

1. **Post-wallet expiry, initial review:** the implementation checked expiry before awaiting wallet signing, but not again immediately after signing before proof POST. The server correctly rejected expired proof, so no paid bypass was demonstrated; the client needed to avoid sending expired authorizations and reporting this as a new uncertain attempt. Requested a narrow recheck and delayed-wallet regression. **Closed within the controlled browser boundary below.**
2. **Provider-specific refund truth, initial review:** cancellation policy GET was corrected and independently tested for x402. However, web and native tracking screens still unconditionally described cancelled paid/refunded orders as bank refunds and bank-statement timing. x402 records only a separately reviewed token-transfer requirement. Requested explicit provider-specific test-token review/no-confirmed-transfer copy and regression coverage. **Closed within the controlled web/native boundary below.**

## Closure review — 25 October 2026 SAST

The independent reviewer inspected the final source and actual reports after the corrections. These are report/source checks; the browser executions were performed by the implementing specialists/integration lead, not rerun as independent handset acceptance.

| Finding | Final source and inspected evidence | Outcome |
| --- | --- | --- |
| Wallet held past expiry | `X402Checkout.tsx` now checks the original expiry immediately after `eth_signTypedData_v4` resolves and before setting a submitted marker or sending proof. [Preview/evidence boundary](../../previews/continuation-2026-10-25/x402/README.md); local `coverage/x402-browser/report.json` contains **28/28 passed**, including the held-wallet expiry case in both themes. Its source manifest matches the current page/component/script, `stylesVerified=true`, stylesheet build `ro-bT_GiuSPJsKDc9Jt0z`. | Closed for the controlled browser scenario; no proof is submitted after expiry. |
| x402 bank-refund claims | Shared `lib/payment-refund-copy.ts` is used by web and native tracking. Both PAID and REFUNDED x402 states explicitly require reviewing the test-token record and state that no return transfer is confirmed. Cancel-review and merchant-delay copy cannot promise a card/bank refund. Local `coverage/web-completion-browser/report.json` contains **16/16 passed** with current matching source hashes. [Native tracking report](native-tracking/browser-report.json) contains **30/30 passed**, and its source hashes match the current files. | Closed for the controlled web/native source and scenarios. A reviewed return requirement remains distinct from an executed refund. |
| Native total/credit review | `checkoutAmounts` validates ZAR and safe integer minor units, credit bounds and complete snapshots. [Native checkout summary](native-checkout/verification-summary.json) and [final report](native-checkout/final-report.json) record **52/52 passed**, including integer totals, credits, invalid/incomplete snapshots, unsupported currency and fully credited orders without another checkout POST. Report source hashes match the current files and stayed unchanged through that run. | Historical gross-only display finding closed within the controlled native-component boundary. |

The [closure evidence summary](independent-ui-closure-evidence.json) records inspected report hashes and current-source agreement. Initial failed reports remain retained by their owners, including the earlier native tracking shared-helper assertion failure. This closure does not relabel those attempts as passing.

No remaining critical account-isolation, duplicate-charge or false-refund claim was found in the reviewed and corrected boundaries. Unverified device, provider, hosted-role and operational acceptance still prevent a blanket whole-app or paid-pilot completion claim. Source review is complementary to the independent real-PostgreSQL/API checks, not a substitute for browser/device acceptance.
