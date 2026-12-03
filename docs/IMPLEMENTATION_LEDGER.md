# Paid-pilot implementation ledger

## 25 October 2026 — test payments and interrupted native journeys

Baseline: clean review branch `codex/paid-pilot-experience` at `2723c38`; separate `codex/rides-deliveries-operations` at `e855dd6` retained with 163 pre-existing dirty paths. Main and PRs were reconciled; overlapping PRs #51/#52/#53 were not merged independently.

Ownership: lead integration/environment/release evidence; x402 protocol/persistence/payment specialist with a separate web UI specialist; native ride/tracking specialist; native checkout specialist; independent API/PostgreSQL/security reviewer. File boundaries and review findings were coordinated. This was actual parallel agent work, not a claim of human credentials or nine staffed operational roles.

The independent reviewer challenged non-test booking eligibility, production receipt finalization, preserved cancellation amounts, private RLS, pending settlement hashes, expiry after wallet signing and refund truth. Fixes and controlled regression closures are retained in the [current evidence packet](evidence/continuation-2026-10-25/README.md). Native privacy failures and the initial inherited-auth unit failures are preserved, not relabelled as passes. All previous dated entries below remain historical.

---

Source base: `1f83006bfb5b70646fd3dddfd15c88f36f9e3c67`. Branch: `codex/paid-pilot-experience`. Main checkpoint: `d83a013ee21f0e2354f6c9cba1acfd394172a3a3`. The integration commit contains this ledger and the current source manifest. Open PR #52 already contains conversational PR #51 and earlier transactional/expiry work. This candidate is a reviewable superset of that source; integrate the selected superset once, without independently merging overlapping branches. The original unfinished checkout and its 163 dirty paths remain preserved.

| Increment | Change | Persistence / recovery boundary |
| --- | --- | --- |
| Payment recovery | Resolve the original provider from saved booking/attempt facts even before Stripe returns a session ID; booking-owned options; conflicting facts fail closed | Existing booking/provider claims and ledger; no new provider/account, payment mode or credentials |
| Checkout UI | Account/booking-scoped responses; ambiguous network/non-JSON outcomes remain unknown; order review reuses opaque original-reference recovery | Existing owner-scoped Noah marker; no stored token/address/card data; server truth required |
| Delivery admission | Merchant delivery coverage checked at quote/confirmation/dispatch/claim; collection retains no-dispatch semantics | Existing signed quote, immutable booking, assignment locks; no invented polygon or expanded 50 km boundary |
| Delayed notifications | Recheck current job/General/coverage before fanout/send | Existing durable inbox/outbox; no new send provider or liveness proof |
| Native WhatsApp read | Existing web own-order tools behind fresh account-issued LINK and role checks | Existing durable thread/inbox/outbox suppression; no phone-based privilege, model call or order mutation |
| Worker supervision | Separate nonfinancial operations, push scheduler, full recovery and provider receipts; stale/unknown/error states; scoped loader | Read-only existing heartbeat/queue facts; no fake heartbeat, worker execution or credential change |
| Narrow polish | 320px ride reflow, optional directions disclosure, recoverable checkout and named loading state | Existing branding, tiers, fares, explicit review and lifecycle semantics retained |

No new schema migration is required by this increment. Existing 38 migrations and 39 public tables remain required. Retain the earlier additive commerce/expiry/private-table migrations; do not rewrite them. Forward fixes are preferred. Old binaries ignore expiry/recovery facts, so rollback must preserve schema/RLS, reconcile uncertain payments/active work and verify eligibility before admitting new commitments. See [release and rollback](RELEASE_AND_ROLLBACK.md) and [payment migration](PAYMENT_MIGRATION_RUNBOOK.md).

Only actual executed checks belong in [test report](PILOT_TEST_REPORT.md). Focused work-in-progress failures and fixture corrections are retained separately; they do not become candidate passes. No production migration, provider activation, paid canary, third-party outreach or publication follows from this source work.

Final local verification: 1,873 unit, 156 PostgreSQL integration, 217 existing database, four restore, 169 controlled web browser, 26 native-component browser and two actual Next/Prisma browser groups passed. Build, web/mobile types and ESLint passed. Exact source manifests/build ID and evidence limits are in [the current packet](evidence/paid-pilot/verification-summary.json); independently check the pushed commit CI before integration.

## Merchant operating-controls continuation

Base `fc1acff460641ddc7611022089f9d6a44c54060f`; no earlier candidate was reapplied. Adds the staged Vendor operating switch/revision and operator-only policy, private MerchantOperatingAudit migration39, owner/admin APIs, reasoned CAS decisions/history, shared quote/new-confirmation admission, full-cohort capacity locking, public availability projection and merchant/operator screens. Payfast registration-success evidence supersedes the earlier not-applied status; verification/funds-flow/method acceptance remain unconfirmed. Exact current tests/source/build are in `evidence/merchant-operating-controls/verification-summary.json`. Prior counts above remain historical.

The 38→39 upgrade preserved historical checksums and existing merchant approval/proposal facts. New defaults preserve staged compatibility without inventing approved hours/limits. Rollback must retain private RLS/audit and a compatible enforcement binary; a pre-controls binary ignores the new pause/policy facts. Prefer a forward fix and do not claim a safe automatic downgrade or production restore from a local drill.

20 October 2026 — service-intake continuation from `0f57d5116ea79c85a2a759acc34cc26be0430a48`: private revisioned global/service control and decision tables (migration40), verified-operator API/UI, shared preflight/transaction admission, truthful storefront fulfilment recovery and snapshot restore/privacy. Existing paid obligations remain actionable. Current counts, source deltas and unverified integrations are in `evidence/service-intake-controls/verification-summary.json`. No production/provider/live policy or money activation.
