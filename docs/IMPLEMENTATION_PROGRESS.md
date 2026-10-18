# Web operations implementation progress

Updated 18 October 2026. Branch: `codex/web-operations-completion`. Integration base: `f7bb1e30fd392234587fa4fba99890c5339c67b1`; recorded main: `d83a013ee21f0e2354f6c9cba1acfd394172a3a3`. The source manifest in `evidence/web-completion/` identifies the tested application files; the eventual integration commit contains this report. This branch also includes the conversational Noah work in draft PR #51. Production main has not been changed by this increment.

The separate unfinished `codex/rides-deliveries-operations` checkout was preserved. Reviewed operations changes were integrated into the newer conversational checkout rather than replacing its Noah implementation. Specialists reviewed mobility, commerce, payments, chat/notifications, Noah and independent database/browser/security acceptance, with separate file ownership.

## Implemented in this increment

- Ride/parcel confirmation persists an owner-scoped opaque original reference before submission, recovers uncertain outcomes, and never automatically creates a second request. Manual locations, landmarks and policy/service-area checks remain available without GPS.
- Driver claims enforce approval, service/vehicle eligibility, fresh GPS, offer expiry and occupancy atomically. Handover codes expire, limit attempts and cannot skip lifecycle stages. Earnings totals use the relevant full cohort rather than a history page.
- Checkout validates current merchant/product/variant eligibility, snapshots immutable lines and reserves finite stock transactionally. Repeated concurrent confirmation returns the same owned order even when the winner consumes the final stock. Merchant service/category changes between preflight and reservation are refused.
- Merchant rejection, reviewed same-price substitutions and policy-gated goods omissions retain distinct resolution/refund states. Collection completes only through merchant verification of the customer's code; the customer cannot self-complete. Receipts show original lines and confirmed adjustments separately.
- Settlement, ledger and required events/outbox writes share transaction boundaries. Payout balance/claim locking and exact provider facts were strengthened. Controlled provider responses are test fixtures, never successful-payment fallbacks.
- Chat has bounded input, persisted retry deduplication, membership/history-floor enforcement, reassignment revocation and atomic abuse reports. Recovery keeps newer drafts and excludes revoked history. Delayed push offers receive current-state checks.
- Noah retains general conversation, recipes, guest-scaled basket planning and the research adapter. A support draft now has editable review, signed owner-bound confirmation, an actual persisted case and original-reference recovery. Ride/parcel links remain handoffs, not a claim of universal orchestration.
- Private cancellation responses omit internal agent metadata. Customer receipt state is isolated across account changes. Collection readiness/verification badges now meet measured text contrast in both explicit app themes, including an opposite OS appearance.

## Verification and review

Fresh checks and evidence boundaries are recorded in [ACCEPTANCE_RESULTS.md](ACCEPTANCE_RESULTS.md). Independent reviews caught and reproduced privacy, eligibility and concurrent-confirmation defects before the fixes. A legacy browser fixture was updated to the new account-scoped route key; its behavioural assertions were retained. The four new recovery/role suites and three shared Noah browser regression suites are included in CI with evidence artifacts.

## Still outstanding

This is a tested integration increment, not a completed operational platform. [CAPABILITY_MATRIX.md](CAPABILITY_MATRIX.md) records each remaining dependency or product gap. In particular:

1. Implement document expiry capture, operator review/alerts and server eligibility enforcement; the current document schema has no expiry field.
2. Repair the existing protected production worker secret binding, then observe actual cadence. The latest main scheduled run still failed on 18 October; local code changes do not repair a protected secret.
3. Obtain approved transport boundaries, parcel handling policy, current merchant inventory/prices, participants and staffed pilot procedures. Keep relevant live gates closed until these facts exist.
4. Verify exact-source staging with real role accounts, hosted model/search, storage/auth, weak-network phones, browser/device push and measured offer latency.
5. Complete the approved provider payment/refund/payout demonstration after Paystack approval. Broader Noah actions, genuine voice capture and parcel return execution remain separate incomplete capabilities.

The next independent implementation slice is document-expiry enforcement. In parallel, the founder/operator can supply approved policy/participant facts and authorized protected-settings access without sharing secret values in chat. Publication follows the concrete preview and [release procedure](RELEASE_AND_ROLLBACK.md).
