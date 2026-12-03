# Web operations implementation progress

## 25 October — confirmation recovery continuation

Pushed implementation `a5b8d5f`, then schema-map correction `670127e` without changing published migrations. The corrected source is READY on isolated staging; actual43-migration/guard/private-access checks passed. See [hosted verification](evidence/continuation-2026-10-25/next-increment/release/README.md). Production and financial/provider configuration remain unchanged.


Reconciled branch `codex/paid-pilot-experience` from `91449778d5d574558f64f4378b0da6ff2bc17392`; preserved the separate unfinished worktree. Specialist backend, client and browser work was checked by an independent database reviewer.

A real PostgreSQL race proved that an expired retry can return 409 while an earlier confirmation still creates the trip. Clients now retain the original reference on all post-send rejections. Customers can explicitly request a review; an authorized operator checks the original under the same transaction lock as creation. An existing trip is returned unchanged; otherwise an atomic audited fence prevents that original confirmation from creating a trip later. Only the exact owned booking or verified durable resolution releases the local recovery marker. No automatic new booking, quote or payment follows a review.

Migration42 adds private recovery requests and immutable decisions; migration43 enforces the original-reference fence for legacy writers during rolling deployment. Ordinary SQL cannot change/delete decisions, reassign request ownership or reopen resolved requests. Contradictory or missing audit data fails closed. Recovery does not cancel trips, refund money or release drivers.

Current proof and exact source hashes are maintained in [next-increment evidence](evidence/continuation-2026-10-25/next-increment/README.md). Catalogue definitive no-creation resolution, native GPS-denied manual quotes, hosted role/device acceptance, provider approval and operational demonstrations remain outstanding.

---

25 October 2026 SAST, current source `5e1e418865de45b2e72da4dc86dd1b55cff4af05`. The reviewed strict-TLS staging repair passed 2,013 unit tests, 205 PostgreSQL integration tests, web/mobile types, build and lint (one existing warning). All 982 manifested source inputs match this commit. The existing Free staging project now has all 41 canonical Prisma migrations: remote names/checksums match, 43 app tables belong to the restricted staging login, and browser roles have no direct app-table privileges. Hosted authenticated journeys, actual funded test-wallet settlement and phone/physical operations are still unverified. [Current evidence](evidence/continuation-2026-10-25/README.md) distinguishes these boundaries. No production or live-payment activation occurred.

25 October 2026 SAST continuation, source base `2723c3888c290746b60a2bbc4cf7dff06553800d`. The cloud environment was published and reconnected; both original checkouts and the original 163 dirty paths were preserved. Added an explicit testnet-only x402 checkout through private attempt persistence, cryptographic proof verification, settlement/accounting recovery and review UI. Fixed native ride original-reference recovery, tracking/checkout account isolation, merchant-verified collection guidance and integer credit/amount review. Provider-specific tracking no longer promises bank refunds for test tokens. Unit tests now isolate inherited public auth settings only in their child process.

Current results and exact evidence boundaries are in [the continuation packet](evidence/continuation-2026-10-25/README.md), with [review previews](previews/continuation-2026-10-25/README.md). No production migration, publication, provider activation or money movement occurred. Payfast is founder-reported **pending**; Peach remains blocked. The [enterprise gap register](ENTERPRISE_GAP_REGISTER.md) retains unfinished engineering as well as external gates. Earlier dated milestones below are historical.

---

20 October 2026 continuation, base `0f57d5116ea79c85a2a759acc34cc26be0430a48`: added reasoned GLOBAL/RIDE/PARCEL/MERCHANT_DELIVERY/MERCHANT_COLLECTION controls through database, admin API/UI, shared quote/atomic confirmation, storefront recovery and private audit.1,975 unit/190 real-PG/217 fresh database assertions passed; final build and24 operator-browser groups passed. Full current browser totals, source hashes and remaining external acceptance are in [current evidence](evidence/service-intake-controls/verification-summary.json). Full paid pilot remains BLOCKED; native WhatsApp role/voice/support parity and actual payment/phone/fulfilment acceptance remain open. Earlier milestones below remain historical.


Current paid-pilot direction and evidence are tracked in [PILOT_CAPABILITY_MATRIX.md](PILOT_CAPABILITY_MATRIX.md), [PILOT_TEST_REPORT.md](PILOT_TEST_REPORT.md) and [PILOT_RELEASE_READINESS.md](PILOT_RELEASE_READINESS.md). Results below retain their original source/date; they do not establish acceptance of later edits.

Updated 18 October 2026. Branch: `codex/web-operations-completion`. Current document-expiry source base: `08a5e8f660ceb4c960915299dd600f5c36eeeedd`. Earlier integration base `f7bb1e30fd392234587fa4fba99890c5339c67b1` and main checkpoint `d83a013ee21f0e2354f6c9cba1acfd394172a3a3` remain historical references. Current evidence lives in `evidence/document-expiry/`; prior web evidence is preserved in `evidence/web-completion/`. This branch includes the conversational Noah work in draft PR #51 and web operations PR #52. Production main has not been changed by this continuation.

The separate unfinished `codex/rides-deliveries-operations` checkout was preserved. Reviewed operations changes were integrated into the newer conversational checkout rather than replacing its Noah implementation. Specialists reviewed mobility, commerce, payments, chat/notifications, Noah and independent database/browser/security acceptance, with separate file ownership.

## Document-expiry continuation — 18 October 2026

Current source base: `08a5e8f660ceb4c960915299dd600f5c36eeeedd`. The current additive migrations are `20261018_driver_document_expiry` and `20261018_onboarding_document_privacy`; the earlier integration narrative below is retained as history. No production migration or publication has occurred.

- Added printed declared and operator-verified dates, review decisions/versioning, private audit records and server-side compare-and-swap review. Audit failure rolls back the decision; stale reviewers receive a conflict. Operator document access remains scoped and time bounded.
- Centralized canonical document evaluation: required license/registration are valid through their printed date in `Africa/Johannesburg`. A later pending upload cannot erase a recorded adverse review or an already-expired declaration. Unknown legacy data stays explicitly missing/pending, never “current.”
- Enforced expiry independently at online/new-job admission, dispatch/offer eligibility and acceptance, including delayed job notifications. Known expired/rejected required documents block new work regardless of the compatibility flag. Active jobs can finish through their authorized lifecycle; the driver is then kept offline when ineligible.
- Added General upload/status/replacement guidance, operator expiry decisions and targeted driver review links, and a full approved-driver operations cohort including offline drivers. Bounded visible queues disclose truncation; counts do not come from the first page.
- Protected the existing `OnboardingDocument` table with additive migration 38: RLS without browser policies and all PUBLIC/anon/authenticated grants revoked. Applicants/operators use authorized narrow HTTP projections; hosted runtime database identity must be verified as table owner or BYPASSRLS before release. The separate private review audit remains protected.
- Isolated live-operations state by account and role, aborted/rejected late requests, cleared revoked 401/403 data before parsing response bodies, and exposed stale-refresh errors. Server authorization stays authoritative and preserves legitimate `ADMIN_EMAILS` operators whose legacy profile role is USER.
- Added transactional inbox/outbox reminders with stable canonical document/version/milestone keys and 50-driver cursor rotation. Default reminder window is seven days, an engineering setting rather than a legal policy. No push provider is invoked by reminder creation.

Current fresh verification: **1,828 unit tests, 131 PostgreSQL integration tests, 217 existing database assertions**, web/mobile types and lint passed. The final production rebuild passed (`n75PClLzyMyJRTplXBo6I`). The 38-migration replay, three-check 36 → 38 upgrade and four-check 39-table restore drill passed. Fresh 100 controlled web, 26 native-component and two actual local Next/PostgreSQL discovery groups passed on the retained regression build; a further 22 expiry plus 10 operations groups passed against the final build with controlled identity/HTTP. Exact evidence boundaries are recorded in [ACCEPTANCE_RESULTS.md](ACCEPTANCE_RESULTS.md); current-head remote CI remains a release gate.

`NOWWW_DRIVER_DOCUMENT_EXPIRY_REQUIRED` defaults false for backward-compatible legacy data. This does not verify an old document. Before stricter admission, an authorized operator must review the relevant cohort and approve rollout. Required PDP/service-specific rules, official licensing-register verification and real-document policy remain outside this engineering default.

## Earlier web integration (historical source and evidence)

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

1. Rehearse the implemented expiry flow against hosted role accounts/private storage and approve required-document/service policy and legacy-cohort admission rollout. Local implementation does not establish document authenticity or legal compliance.
2. Repair the existing protected production worker secret binding, then observe actual cadence. The latest main scheduled run still failed on 18 October; local code changes do not repair a protected secret.
3. Obtain approved transport boundaries, parcel handling policy, current merchant inventory/prices, participants and staffed pilot procedures. Keep relevant live gates closed until these facts exist.
4. Verify exact-source staging with real role accounts, hosted model/search, storage/auth, weak-network phones, browser/device push and measured offer latency.
5. Complete the approved provider payment/refund/payout demonstration after Paystack approval. Broader Noah actions, genuine voice capture and parcel return execution remain separate incomplete capabilities.

The document-expiry implementation slice is now under release review. Next, complete hosted/device acceptance and the approved service-specific document policy. In parallel, the founder/operator can supply approved policy/participant facts and authorized protected-settings access without sharing secret values in chat. Publication follows the concrete preview and [release procedure](RELEASE_AND_ROLLBACK.md).
