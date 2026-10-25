# NOWWW supervised web pilot operations

## Interrupted ride or parcel confirmation review

1. Customer uses **Check original request** after a timeout or rejected retry. A 404 or 409 does not prove no trip was created. Keep the saved original reference.
2. If still unknown, customer selects **Ask the team to review**. This creates an owner-bound review request, not a booking, payment or support response-time promise.
3. An identifiable authorized operator opens **Admin → Confirmation reviews** (`/admin/transport-recovery`), refreshes the queue, selects the request, records a concise reason without unnecessary personal information, and explicitly confirms **Check and close if uncreated**.
4. The transaction preserves any existing trip and returns it unchanged. Otherwise it records an immutable no-creation fence. This is not cancellation, refund, payment recovery or reassignment.
5. Customer checks the original again. Only a matching owned trip or complete audited resolution releases the marker. A closed uncreated confirmation requires a fresh fare and explicit approval for a new trip.
6. If a decision response is lost, refresh the queue and use the read-only original request lookup; do not infer success or repeat unrelated financial actions. A damaged/missing audit, role change or unavailable storage remains blocked for investigation.

Catalogue orders retain their original reference after all server rejections; their definitive no-creation review is not yet implemented. Recover the original owned order or escalate without asking the customer to clear browser storage. No operational response-time commitment is established by these local tests.

---

25 October 2026 SAST, current source `5e1e418865de45b2e72da4dc86dd1b55cff4af05`. The reviewed strict-TLS staging repair passed 2,013 unit tests, 205 PostgreSQL integration tests, web/mobile types, build and lint (one existing warning). All 982 manifested source inputs match this commit. The existing Free staging project now has all 41 canonical Prisma migrations: remote names/checksums match, 43 app tables belong to the restricted staging login, and browser roles have no direct app-table privileges. Hosted authenticated journeys, actual funded test-wallet settlement and phone/physical operations are still unverified. [Current evidence](evidence/continuation-2026-10-25/README.md) distinguishes these boundaries. No production or live-payment activation occurred.

## 25 October 2026 operator addition

The recovery preview is bound to source `670127e` with43 canonical migrations and three enabled guards. Runtime HTTP and unauthenticated boundaries passed; a staffed operator/customer rehearsal using actual isolated role accounts is still required before pilot operation.


For x402 test orders, a signature/402 response/verification result is not payment. Inspect the original attempt and payment-review event. `UNKNOWN`, a stale processing event or `settlement_pending` transaction hash requires investigation; do not create another attempt, change provider, repeat settlement or mark paid manually. A durable `SETTLED` receipt can repair local accounting without another transfer. Cancellation records a separately reviewed test-token refund requirement, never an automatic bank refund. [Exact runbook](X402_TESTNET_RUNBOOK.md).

Native original-ride GET404 after a lost confirmation is not proof that the write can never commit. Check the same reference and Orders, then escalate to an identified operator. There is no unsafe clear-and-rebook button or implemented definitive-not-created operator resolution in this increment.

Current recurring-worker checks show skipped main jobs and stale receipts, not healthy cadence. Confirm the intended scheduler enablement, inspect secure bindings through the approved owner, preserve deliberate stops, then prove two natural successful advances. Do not invoke financial recovery merely to create a heartbeat. Earlier dated procedures/results below remain historical.

---

20 October 2026: the new `/admin/service-intake` screen provides reasoned global/ride/parcel/merchant-delivery/collection stops, subject to migration40, actual authenticated access and existing eligibility. See [current operating procedure](PILOT_OPERATIONS.md) and [rollback](RELEASE_AND_ROLLBACK.md). Use these to stop new commitments while completing existing paid work; do not delete/retry uncertain financial operations. No initial enabled compatibility row is a reviewed pilot decision. Current local acceptance is in [evidence](evidence/service-intake-controls/verification-summary.json); hosted/device/staff acceptance remains open.


Current paid-pilot direction and evidence are tracked in [PILOT_CAPABILITY_MATRIX.md](PILOT_CAPABILITY_MATRIX.md), [PILOT_TEST_REPORT.md](PILOT_TEST_REPORT.md) and [PILOT_RELEASE_READINESS.md](PILOT_RELEASE_READINESS.md). Results below retain their original source/date; they do not establish acceptance of later edits.

Updated 18 October 2026 · candidate branch `codex/web-operations-completion` · current document-expiry source base `08a5e8f660ceb4c960915299dd600f5c36eeeedd`. Earlier web-integration evidence is preserved as history. The candidate has local controlled evidence and has not been published or operationally demonstrated. Read [capabilities and gates](CAPABILITY_MATRIX.md), [acceptance results](ACCEPTANCE_RESULTS.md) and [release/rollback](RELEASE_AND_ROLLBACK.md) before a pilot.

## Before opening a session

Use the approved staging preview in a mobile browser, with separate customer, merchant, General and operator accounts. Production paths below describe the existing navigation; they do not mean this candidate has been published. Record the actual URL/deployment/source, date, browser/device, participant roles and permitted payment mode. Keep test inventory and synthetic accounts in explicitly designated environments.

The pilot owner must confirm the participating stores, actual stock/prices, pickup pins, staffed hours, approved drivers/vehicles, fare/settlement policy and service area. `NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON` must contain the approved GeoJSON Polygon and `NOWWW_TRANSPORT_SERVICE_AREA_APPROVED=true` must reflect an actual decision. Do not enable live transport from a test fixture's boundary.

Parcel quoting needs the approved `NOWWW_PARCEL_ENABLED`, `NOWWW_PARCEL_SUPPORTED_SIZES`, `NOWWW_PARCEL_POLICY_VERSION` and `NOWWW_PARCEL_SERVICE_POLICY` settings. Keep `NOWWW_PARTIAL_FULFILMENT_ENABLED` off until that policy is approved. Do not invent parcel limits, cancellation charges or merchant agreements.

The current expiry continuation is based on `08a5e8f660ceb4c960915299dd600f5c36eeeedd`, adds the 37th expiry migration and 38th onboarding-table privacy migration and remains unpublished. The server now records declared/verified expiry dates and checks canonical decisions on admission to new work. This is an operator review of documents, not an official licensing-register verification. Before each supervised session, establish the actual participant's eligibility and agreed service-specific document policy; do not use a compatibility flag to imply compliance.

Paystack business approval/details remain pending. Do not activate live money movement or replace the selected provider. Controlled fixture evidence may support development demonstrations only when visibly labelled; it is not payment acceptance. Never enter secret values into chat, screenshots, support cases or source files.

## Repair the scheduler through account settings

The recorded failure is GitHub worker `401 token_mismatch`, independent of Paystack. A successful source build cannot repair it. With authorized account access on a phone:

1. Open [Vercel production environment variables](https://vercel.com/om3gaholdings-projects/nowww-enterprise/settings/environment-variables). Verify this project serves `nowww.co.za`, then locate the existing Production `CRON_SECRET` securely.
2. Open [GitHub environment settings](https://github.com/perushen/nowww-enterprise/settings/environments/22036509549/edit), revalidate the `production` environment, and align its existing `NOWWW_CRON_SECRET` with the deployed value. The environment secret can override a repository secret. Preserve the Vercel secret and other scheduler owners; do not invent or silently rotate a value.
3. Keep `NOWWW_APP_URL=https://nowww.co.za`. Updating only the GitHub secret requires no application redeployment.
4. In [Scheduled workers](https://github.com/perushen/nowww-enterprise/actions/workflows/recovery-sweep.yml), select **Run workflow**, the intended branch, **check**, then inspect the binding/origin result. This mode does not execute workers.
5. After alignment, run **run → operations push**. Require both HTTP 200 results, no operation errors, and at least two subsequent natural heartbeat advances. Record UTC timestamps and the displayed data age. A green diagnostic without advancing heartbeats is insufficient.

Protected settings access is currently outstanding. If unavailable, leave this gate open and hand these exact steps to the authorized owner. Do not disable the scheduler to hide failures. Financial **recovery** and the existing WhatsApp scheduler remain outside this binding repair; do not select them incidentally.

## Operator opening checks

From the approved deployment, sign in and open **Admin → Live operations** (`/admin/operations`), **Approvals** (`/admin/approvals`), **Support** (`/admin/support`), and the payment/payout desks (`/admin/payments`, `/admin/payouts`). Confirm access uses a real authorized operator account, not a local demo bypass.

Before opening the candidate, verify that its server-side `DATABASE_URL` identity is the `OnboardingDocument` table owner or a dedicated BYPASSRLS role. Migration 38 intentionally denies direct PUBLIC/anon/authenticated table access through RLS and revoked grants; do not add a browser policy or restore broad grants to make an unprivileged runtime work. Verify hosted access with actual authorized role accounts and private storage.

Check report/heartbeat freshness, unassigned requests, driver GPS age/accuracy, merchant delays, pending checkouts, notification failures and open refund/support cases. Operations lists are bounded; use the relevant case/history view when investigating an older job. Never treat a stale map marker as a current position. Live operations scopes data to the signed-in owner/role, clears old data on revoked-session responses and displays stale-refresh warnings. On an account change, wait for a fresh authorized report; do not continue an intervention using an old account's screen. Configured `ADMIN_EMAILS` operators may legitimately have a legacy USER profile; the server decides access, not the display role alone.

Stop taking new pilot requests when staffing, approved coverage, payment verification or worker health cannot support the advertised journey. Record the issue and affected references. Do not fix business state with direct database edits or force a paid/completed/payout label from a screenshot.

## Document-expiry review and reminders

1. General opens `/driver/documents`, uploads the correct document and its printed date, and checks the status. The required engineering defaults are **license and registration**. PDP can be recorded and reviewed, but service-specific PDP admission rules still require an approved policy; do not assume the platform enforces a legal rule that has not been configured.
2. Authorized operator opens **Live operations → General document expiry**. Counts include every approved General, including offline drivers, from a consistent snapshot. The attention list shows at most 100 and explicitly reports truncation. Full-cohort scanning is suitable for the current pilot; monitor its latency as the cohort grows. Click **Review documents** to open the targeted `driverId` review, including records beyond the first approvals page.
3. Open the scoped private document, inspect it, record **Verified** with the printed expiry date or **Rejected**, and give a specific review reason. The current review version must match. A conflict means another decision won: refresh and inspect that decision before retrying. Do not overwrite it by guessing a version. Decision and audit persist together; failure is not successful review.
4. A printed expiry date is valid through that calendar date in `Africa/Johannesburg`. A later pending upload does not erase an adverse review or expired declaration. Review the replacement explicitly. `CURRENT`, `EXPIRED`, `REJECTED`, `PENDING` and `MISSING` remain distinct facts.
5. `NOWWW_DRIVER_DOCUMENT_EXPIRY_REQUIRED` defaults false for legacy compatibility. Missing/pending dates remain visibly **unverified**, while known expired/rejected required documents always block new work. Before enabling the strict flag, review the existing approved cohort, approve the admission policy and rehearse the impact in staging. Enabling it without review can block legacy Generals; leaving it false does not prove their documents current.
6. If a document becomes ineligible during an active job, preserve the authorized trip/handover lifecycle and escalate actual safety concerns through the staffed procedure. The system allows completion and then retains offline status; it does not strand an active customer or automatically assign more work.

The operations worker queues generic in-app/push-outbox reminders. `NOWWW_DRIVER_DOCUMENT_EXPIRY_REMINDER_DAYS` defaults **7**, accepts integer **0–90**, and falls back to seven for invalid values. This is an engineering reminder window, not a legal renewal deadline. Messages deduplicate by canonical document ID, review version and expiring/expired/rejected milestone, so repeated daily sweeps do not create daily duplicates. A current reviewed renewal supersedes old adverse documents.

Each successful batch examines at most **50** approved Generals and advances a durable keyset cursor; later batches reach the rest, including offline drivers. Cursor and notification/outbox work commit together. On failure the batch rolls back, returns `document_expiry` in worker errors and retries rather than silently skipping people. `alertsEnsured` counts ensured durable milestones, including existing idempotent rows; it is not a delivered-push count. No provider is invoked by reminder creation. A working scheduler and separate push worker are still required; verify cadence rather than assuming a reminder reached a device. Investigate failed batches and backlog before relying on reminders.

## Customer and General ride rehearsal

1. Customer signs in, enters pickup/destination and a useful landmark, selects service, and reviews the itemized expiring server quote. If GPS is denied, use manual address/coordinates and written instructions. A map/search failure is not permission to invent a route or fare.
2. Customer explicitly confirms the reviewed quote and uses the configured payment flow. Payment redirect, provider acceptance, driver assignment and trip completion are distinct facts. Verify each in its authoritative order state.
3. General uses `/driver`, confirms approval/vehicle details, goes online and checks location health. Review the offered route/areas, expiry and earnings before accepting. An expired notification does not authorize acceptance; refresh the dashboard.
4. Customer verifies assigned vehicle/General details. Use private in-app chat. General follows the stage-specific arrival/pickup/start controls. The customer's pickup secret must come from the customer at the real pickup; it must not be exposed to the General beforehand.
5. Complete the journey in order. Customer checks receipt, rating and Support access. General checks accrued earnings and deductions. Do not report a payout unless the separate payout state/provider evidence supports it.

For a permitted release before commencement, use the General's supported release action and verify the old assignment/chat access ends and matching restarts. After pickup or when no safe action is available, escalate through Support; do not improvise reassignment. An operator cancellation of a stuck trip requires a recorded reason and a check of refund follow-up.

## Merchant delivery and collection rehearsal

Merchant opens `/merchant`, verifies approval, operating capacity, confirmed prices and stock mode. A finite stock count means available units; a null count means merchant-managed availability, not unlimited verified inventory. Proposal/indicative inventory cannot be treated as live stock.

Customer reviews one merchant/category basket, exact variants/quantities and the goods/delivery total. After verified payment, merchant explicitly accepts/prepares and marks ready. Delivery then proceeds through General collection and customer handover verification. Merchant pickup code belongs to the store; customer handover code belongs to the customer. Do not exchange them or paste either into chat/support.

For collection, no General is dispatched. Merchant marks the paid order ready and verifies the customer's six-digit collection code at the counter. Customer self-confirmation cannot prove physical collection. Wrong/expired codes must be refused; ask the authorized code holder to use the provided refresh action rather than bypassing verification.

If goods cannot be supplied, use the recorded rejection or reviewed substitution/omission flow. Same-price, same-category substitutions need explicit customer approval of the exact replacement SKU/quantity. A declined/expired proposal is not approval. Different prices need a new reviewed quote and operator refund assistance.

Where partial fulfilment is approved and enabled, keep the order held until the exact goods-only refund is provider-verified and accounted for; delivery fees remain unchanged. Credit-bearing partial refunds require operator allocation review. Merchant rejection/cancellation may create refund follow-up: it does not itself prove funds returned. Check the case and provider/ledger status before resolving a customer complaint.

## Parcel rehearsal and exceptions

Confirm policy, size/handling suitability, sender/recipient instructions and optional contact-disclosure consent before quoting. Assigned General access must remain limited to the relevant job; no unassigned feed should disclose private recipient details.

Use separate pickup and final handover verification. **Failed collection**, **recipient unavailable** and **return requested** create a recorded support issue with operator follow-up. They do not mark the parcel collected, returned or delivered. Agree actual next steps with the participants, record them in the case, and preserve custody; an automated return trip is not implemented by that report. Do not claim proof of a return from a support reference.

## Connection loss, retries and account changes

On interruption, keep the original request/reference. Reconnect, reopen the same job and refresh authoritative server state. Stale UI is not confirmation that an action failed. Use original-reference recovery or retry the same supported idempotent action; do not create another booking, payment or report to discover the first outcome. Never silently submit an expired quote after reconnection.

Chat should recover persisted history and deduplicate retries. If messages/status remain stale, retain the original reference and use Support; do not assume notification receipt. Denied push permission needs in-app inbox/dashboard fallback. Lock-screen notifications must contain generic content, not precise addresses or verification secrets.

Sign out before switching role accounts on a shared phone. Verify the previous account's conversation/cart/job state and push ownership are cleared. Do not share an operator login. Keep private documents and precise locations out of public recordings; use participant consent and redacted demo evidence.

Noah may prepare recipes/baskets, research and supported reviewed actions. Check actual catalogue matches, quantities, sources and freshness. An editable support draft creates no case until explicit confirmation; its receipt does not execute a refund/cancellation. Unsupported actions must use the available app flow or operator support. Hosted model/search quality is still an acceptance gate.

## Incidents, reconciliation and session close

NOWWW is not an emergency response service. For immediate danger in South Africa, call **112**; do not promise a responder, dispatch or response time without a real arrangement. Record platform incidents through Support without unnecessary personal information.

For an uncertain payment/refund/payout, retain booking and support references, state what is verified and what is pending, and use the authorized desk to reconcile the exact provider transaction and ledger. Do not trigger a second transfer/refund, mark money paid from a redirect, or treat earnings accrual as bank settlement. Financial recovery must have its own applicable authorization.

At session close, review active/unassigned jobs, stranded parcels, merchant exceptions, refund/payment/payout cases, notification failures and worker/data freshness. Leave unresolved cases open with an accountable next action; preserve audit reasons. Record deployment/source, UTC times, role-specific outcomes, device/theme/network conditions and redacted evidence. Real-device foreground/background push, hosted AI/search, genuine participant journeys and provider evidence remain separately required.

Before publication, obtain the founder's applicable approval of the concrete preview and release/rollback package. Local backup restoration passed only on a disposable database; it grants no permission for a production restore. Use the release document's migration compatibility and rollback dependencies rather than rolling old code back blindly over a new schema.
