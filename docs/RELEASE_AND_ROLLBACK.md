# Web operations release and rollback

Prepared 18 October 2026 for `codex/web-operations-completion`, integration base `f7bb1e30fd392234587fa4fba99890c5339c67b1`, main checkpoint `d83a013ee21f0e2354f6c9cba1acfd394172a3a3`. See [acceptance results](ACCEPTANCE_RESULTS.md) and the source manifest for exactly what was exercised. A local production build is not a hosted deployment. No production merge, migration, payment activation or publication was performed by this increment.

## Review and release sequence

1. Review the branch and preview images. It includes conversational Noah PR #51 plus operations changes, so review against main; do not merge an older overlapping candidate afterward without reconciliation. Preserve the separate unfinished checkout.
2. Require remote CI for this exact commit, including web/native compatibility, database invariants and browser artifacts. Retain failed-check evidence and fix causes; do not disable checks. Native CI checks compatibility but does not establish hardware acceptance.
3. Prepare an isolated hosted preview with existing infrastructure. Verify the deployment's commit, role accounts and synthetic-only dataset. Preserve all approved provider modes and live gates. A PR deployment status or public production health response alone is not an end-to-end preview journey.
4. Rehearse hosted role journeys, provider/search permission and phone/network/push scenarios. Record actual references privately and redact evidence. Never use private production actors or seed public test availability.
5. Review remaining defects and policies with the founder. Obtain applicable publication authorization for the concrete candidate; earlier instructions to push source do not override the later preview-before-publication requirement.
6. Before production schema changes, the authorized database owner takes a verified protected backup and rehearses the approved deployment/rollback plan. Apply additive migrations, deploy the reviewed commit, and run non-destructive smoke checks. Observe workers and exception queues. Payment/provider activation needs its own applicable approval and credentials.

## Database dependencies

The candidate adds, without altering main's existing migrations:

| Migration | Dependency |
| --- | --- |
| `20261014_inventory_reservations` | Product stock/variant fields and inventory reservations used by checkout/release paths. |
| `20261014_partial_adjustments` | Partial-fulfilment adjustments used by reviewed omissions/refund reconciliation. |
| `20261014_substitution_offers` | Substitution offers and replacement allocation. |

Fresh disposable PostgreSQL tests applied all 36 migrations and verified an independent main 33 → candidate 36 upgrade with no schema diff. A local backup restored 38 public tables, exact migration checksums, a balanced ledger and foreign-key enforcement. These results do not establish hosted backup retention or authorize a production restore.

## Rollback procedure

The known code reference before this branch is main `d83a013ee21f0e2354f6c9cba1acfd394172a3a3`, subject to rechecking the actual deployed commit at release time. A source revert alone is unsafe after new reservations, substitutions or adjustments exist: older code does not understand those obligations and may omit inventory allocation or refund handling.

- Stop admitting affected new transactions using the existing approved operational controls. Do not abandon active jobs, stranded parcels or unsettled money.
- Record exact deployment/database migration versions, active reservations, substitutions, adjustments, pending outbox jobs and unresolved financial references. Reconcile uncertain provider operations before retrying them.
- Prefer a forward fix that retains the new records and event semantics. If reverting the web binary, an authorized operator must first reconcile or safely hold every affected new record and verify compatibility of the selected binary against the retained additive schema.
- Retain the additive tables/columns and audit history. Do not run destructive down-migrations, delete ledger entries or restore over production simply to make an old binary start.
- A production restore is an exceptional, separately authorized recovery with an agreed recovery point and explicit reconciliation of all provider/job changes after that point. The local restore drill is not this authorization.
- After recovery, verify authoritative booking/payment/dispatch/payout states, inventory, balanced ledgers, support cases, notification ownership and worker heartbeats. Record who acted, why, UTC times and remaining exceptions.

## Required configuration and access

Use existing secure deployment settings; never store values in this repository or chat. Core bindings include the existing database/auth/quote secrets, canonical app origin and selected provider configuration. Existing Vertex/WIF identity should be reused; configuration presence is not live inference proof.

Live rides require the approved `NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON` and `NOWWW_TRANSPORT_SERVICE_AREA_APPROVED=true`, together with existing live transport controls. Parcel eligibility requires the approved `NOWWW_PARCEL_ENABLED`, size/handling configuration, `NOWWW_PARCEL_POLICY_VERSION` and `NOWWW_PARCEL_SERVICE_POLICY`. Partial fulfilment defaults off; `NOWWW_PARTIAL_FULFILMENT_ENABLED` requires an approved refund policy before use. Check the source contracts and existing environment validation for exact accepted values; do not invent business policy to clear a gate.

Align GitHub production `NOWWW_CRON_SECRET` with deployed Vercel Production `CRON_SECRET`; preserve the latter and canonical `NOWWW_APP_URL`. The cloud integration currently cannot read/edit protected secrets (GitHub returned 403), and no Vercel management credential is available. [The runbook](PILOT_OPERATIONS_RUNBOOK.md) gives exact mobile settings paths and safe operations/push verification. No financial worker invocation is implied.
