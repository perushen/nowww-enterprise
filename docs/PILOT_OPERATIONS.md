# Pilot operations and recovery evidence

## 25 October 2026 update

New operational procedures and exact recovery boundaries are in the [x402 test runbook](X402_TESTNET_RUNBOOK.md) and [current operations additions](PILOT_OPERATIONS_RUNBOOK.md). Existing approved branding, merchants and service stops are preserved. No actual branch, operator/backup, General, price, service area, fee, conversion policy or settlement arrangement was invented. Current production cadence and hosted/physical acceptance remain blocked as recorded in [readiness](PILOT_RELEASE_READINESS.md). Earlier dated entries below are historical.

---

## Service intake — current 20 October 2026 continuation

Use `/admin/service-intake` (sidebar “Service intake”) after authorized migration40 `20261019_service_intake_controls`. Server runtime must retain owner/BYPASSRLS access; both control and decision tables are private RLS with no browser policies. Current local schema has40 migrations/42 tables. No hosted migration or operator/live policy activation occurred. Initial enabled revision-zero rows are compatibility defaults, not reviewed pilot approval.

Choose All services, Rides, Parcels, Merchant deliveries or Merchant collection. Read saved switches; enter a reason; explicitly stop or enable only that scope at the current revision. GLOBAL stop overrides every individually enabled service. An enable decision never supplies provider approval, merchant hours/capacity, stock, documents, General availability or geography. Keep collection open independently if deliveries cannot be staffed, and vice versa, only under an actual approved operational plan.

A decision and private history commit atomically. Quote preflight avoids paid routing when paused; confirmation holds GLOBAL then service SHARE locks until booking commit, serializing against the operator’s exclusive update. Commerce additionally retains User→Vendor lock order; transport retains its booking advisory lock and owned-existing check before intake admission. A winning pause prevents a new commitment; a winning commitment remains an obligation. No test-mode bypass exists.

These controls stop NEW commitments only. Existing confirmed unpaid/paid bookings retain recovery, payment reconciliation, chat/support, dispatch and authorized lifecycle actions. Continue resolving accepted obligations and disputed/uncertain funds. Do not remove service-area approval as an intake-stop substitute: existing driver acceptance still validates area eligibility. Existing token expiry/signature/ownership rules remain; use authenticated original-reference reads after an uncertain/expired confirmation rather than inventing a replacement booking.

Stale revision requires reading/reviewing current state. Interrupted mutation locks further changes until a successful persisted-state read; no automatic PATCH retry is sent. Operator reads and writes require an identifiable verified operator, including the existing verified email allowlist route; a USER profile does not itself revoke an independently authorized operator session. Account/role/scope changes retire late replies and clear private display state.

The storefront returns only per-fulfilment OPEN/PAUSED/UNKNOWN plus read time, with global stop folded into both. OPEN means intake enabled, not verified overall availability. Missing/malformed/failed facts prevent new actions while browsing remains. No private decision reason, actor or revision is public.

Before rollout, verify isolated hosted schema40, actual runtime database identity and real operator/merchant/customer accounts, then rehearse each stop and active-job continuation. A pre-control binary ignores stored stops and is unsafe automatic rollback. Prefer compatible forward fix, retain all schema/RLS/audit/ledger state, reconcile accepted obligations and record approval of any production intervention. Current proof and remaining gates are in [the packet](evidence/service-intake-controls/verification-summary.json).


Read-only observations, 19 October 2026: main `d83a013`; scheduled run 39187045206 failed operations 401/token_mismatch and push 401/token_mismatch. At 06:35:50Z database was up; operations had no heartbeat, recovery was 245 minutes old, push scheduling stale with zero active devices; independently owned WhatsApp heartbeat was fresh. This does not establish that WhatsApp task/provider delivery works. No worker was invoked by the audit.

Exact repair: authorized owner opens Vercel team `om3gaholdings-projects` → project `nowww-enterprise` → Settings → Environment Variables → existing Production `CRON_SECRET`; align GitHub repository Settings → Environments → production → existing `NOWWW_CRON_SECRET`, retaining canonical `NOWWW_APP_URL=https://nowww.co.za`. Preserve the deployed value and WhatsApp owner; do not silently rotate, log or paste a credential. This connection lacks those settings permissions; credentials are not requested in chat.

Settings: https://vercel.com/om3gaholdings-projects/nowww-enterprise/settings/environment-variables and https://github.com/perushen/nowww-enterprise/settings/environments/22036509549/edit . Revalidate actual environment before editing; inherited repository secrets may differ.

After alignment run the existing check-only diagnostic, then explicitly authorized operations+push once. Require actual success/error counts and two subsequent naturally scheduled heartbeat advances at the intended cadence. A manual run, green binding check, configured secret or fake heartbeat is not cadence proof. Keep full financial recovery under its separate authorization because it can retry money movement; do not duplicate the WhatsApp scheduler.

The candidate operator view separately measures nonfinancial operations, push scheduler, full recovery and provider callback facts. Empty push queue does not imply a working scheduler or physical receipt. Missing/unreadable/future/stale/error receipts remain actionable failures/unknowns. Loader/account changes retire prior private state and revoked access clears it before parsing bodies. The queue/device count is not evidence of background phone delivery.

Name an operator and backup, hours, escalation contact, capacity, service radius/spend/order limits, incident severity and response targets from actual agreed staffing. None is invented here. Merchant pause/hours/capacity controls are implemented in the current continuation; actual agreed values, migration, rollout and hosted/device acceptance are still required. Existing approval, proposal, payment and transport gates stay closed where prerequisites are absent; they are not substitutes for the separate service-intake controls described above.

On a critical payment/authorization/stale-worker/unsafe-location incident, stop the affected new commitments using approved controls, retain active obligations/communications, preserve references and audit reasons, and reconcile before restart. Physical-device notification/GPS/chat, staffed fallback response time and supervised recovery require actual acceptance. Existing [operations details](OPS.md), [pilot runbook](PILOT_OPERATIONS_RUNBOOK.md) and [rollback](RELEASE_AND_ROLLBACK.md) remain applicable.

Fresh recheck at **07:05:31Z**: database up, readiness BLOCKED, Paystack test mode and no proven signed callback; push scheduler stale, last worker receipt 02:49:43Z, zero registered devices. WhatsApp worker receipt 07:05:06Z is fresh, while its last inbound receipt is still 17 October. Actions run [39213075665](https://github.com/perushen/nowww-enterprise/actions/runs/39213075665) failed at 06:58:52Z on the same main source, with operations/push 401 and token_mismatch annotations. No protected worker was invoked. See the sanitized [production observation](evidence/paid-pilot/production-observation.json).


## Merchant operating controls — current continuation

Apply additive migration `20261019_merchant_operating_controls` before the new binary, after the applicable hosted database/release authorization. It adds Vendor settings/version plus private MerchantOperatingAudit. Keep all previous migrations/RLS boundaries. There are now 39 migrations and 40 public tables locally. This task does not apply hosted migrations.

Merchant owner: `/merchant` → “Store operating controls”. Read persisted state, provide a reason, then pause/resume new orders. The server derives the store from the authenticated owner; merchants cannot choose another tenant, change their approval or set operating policy. An uncertain response requires a fresh read, never an automatic repeated mutation.

Operator: `/admin/merchant-operations` (“Store availability” in the sidebar). Select the actually agreed branch. Review merchant approval/proposal status separately, enter agreed capacity and maximum total in integer ZAR cents, all seven days in Africa/Johannesburg time, and a reason/approval reference. Days marked closed are explicit. Split overnight intervals at midnight; `24:00` is an allowed closing time. Public holidays remain closed unless a reviewed dated override permits ordering; explicitly review special proclaimed dates. No FreshStop schedule, capacity or price/spend agreement is inferred or preloaded.

Saving uses a revision check and writes settings plus private audit in one transaction. A stale revision reloads the actual settings for review. Targeted operator reads show the latest ten decisions with actor, reason, revision, timestamp and minimal change summary. Merchant/public responses never expose private audit history. Existing merchant approval, proposal, product/service, stock, geography, quote and payment controls remain independent.

`NOWWW_MERCHANT_OPERATING_POLICY_REQUIRED` is staged: unset/empty/false keeps unconfigured legacy stores explicitly UNKNOWN; true blocks new quotes/commitments until an operator policy exists. A configured policy and explicit pause are always enforced. Invalid configured flag values fail preflight/runtime rather than disabling enforcement. Decide any strict activation only after actual reviewed policies and isolated staging acceptance; no production flag was changed here.

Capacity is the full cohort of nonterminal merchant orders, including unpaid and unresolved refunded orders, with no arbitrary recent-row limit. A pending/unknown payment does not free a slot. Completion/cancellation frees it. Investigate old unpaid obligations through existing owner-scoped cancellation/support and financial reconciliation; do not delete rows or silently expire unknown payment attempts. Lowering capacity below existing demand blocks further commitments and leaves those obligations intact.

Pause/hours/limits govern NEW confirmed orders. Already-confirmed unpaid or paid orders keep their original booking/payment recovery and fulfilment route while the store is paused; staff must continue handling them. A quote is not a capacity reservation: confirmation locks User then Vendor and rechecks policy/cohort before committing stock, immutable lines and the creation event. Two different quotes cannot both take the final capacity slot.

Rollback requires a binary that still enforces stored pauses/policies. A pre-control binary ignores them; it is not an approved automatic rollback target. Prefer a forward fix, retain schema/private audit/RLS and reconcile active obligations. Ride/parcel/global controls are provided by the separate service-intake feature described above; merchant controls remain branch-specific.
