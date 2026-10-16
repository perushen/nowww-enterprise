# Noah concierge release procedure

Status: candidate preparation only. **Final commit, complete source/dependency manifest, integrated CI/evaluation/browser counts and release decision are pending the release owner.** No merge, deployment, publication, live model call, official WhatsApp send or payment activation is authorized by this document.

## Evidence boundary

The immutable base is `e23c6f0ef97fe3572916d4be5d4c857da5e3122b`. Its fresh `npm run ci` passed both typechecks, lint, 1,562 tests and production build at 2026-10-16T04:24:56Z–04:26:47Z; all 941 archived source hashes matched before/after. Evidence is under `/workspace/.nowww-cloud/noah-concierge/baseline-clean-*`. These are baseline results, not candidate acceptance.

A new local-only database, `nowww_noah_20261016` on loopback port 5433, received all 33 main migrations with zero unfinished migrations. The existing database was not connected to or reset. Migration evidence is `/workspace/.nowww-cloud/noah-concierge/noah-isolated-db-result.json` and `noah-isolated-db-migrate.log`. A subsequent real PostgreSQL run passed three checks, including twelve concurrent confirmations of one signed quote producing one booking and one immutable 5,998-cent snapshot, still UNPAID, and retry after a price change preserving the original snapshot. See `/workspace/.nowww-cloud/noah-concierge/noah-real-database.log`. This verifies that local database scenario; it does not exercise provider charges, paid-state concurrency, webhooks, refunds or settlement.

Candidate acceptance must link the frozen source manifest to final `npm run ci`, the unchanged independent evaluation corpus, security/ownership and serial PostgreSQL integration results, web conversation/account reports and refreshed native component reports. See [evaluation and external acceptance](NOAH_CONCIERGE_EVALUATION.md) and [capability limits](NOAH_CONCIERGE_CAPABILITIES.md). Durable owner-scoped recovery markers for both web and native are currently being integrated; their final implementation and matching restart/remount tests remain pending. An RN-web result is a component/browser result; real devices, real identities and providers need their own evidence.

## Secure configuration names

Reuse the deployment's existing secure bindings. Inspect names and presence only; enter values through approved environment settings. Never paste credentials, quote tokens, customer data or environment dumps into this document, source control or logs. Public client configuration is not a place for server secrets.

| Workflow | Configuration names to review |
| --- | --- |
| Application and signed checkout | `DATABASE_URL`, `NOAH_QUOTE_SECRET`, `NEXT_PUBLIC_APP_URL`; keep `SHADOW_DATABASE_URL` separate if used. |
| Hosted web identity | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`; `SUPABASE_SERVICE_ROLE_KEY` only for existing server workflows that require it. |
| Native identity/API | `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`. |
| Optional general Vertex reasoning | `NOWWW_ALLOW_EXTERNAL_AI`, `GOOGLE_CLOUD_PROJECT` or existing `GCP_PROJECT_ID`, `GOOGLE_CLOUD_LOCATION`, `VERTEX_MODEL`; reuse `GOOGLE_WORKLOAD_IDENTITY_AUDIENCE` and `GOOGLE_IMPERSONATE_SERVICE_ACCOUNT` with runtime-issued OIDC. Do not copy or persist runtime OIDC tokens or replace working federation with a new key. |
| Optional public research | `NOAH_PUBLIC_RESEARCH_ENABLED`, `NOAH_PUBLIC_RESEARCH_BUDGET_APPROVED`, `NOAH_PUBLIC_RESEARCH_DISPLAY_APPROVED`, plus the existing supported Vertex configuration above. Each approval is independent; all three research gates remain off until its review is complete. |
| Existing payments | `PAYMENT_PROVIDER`; the chosen provider's existing `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` or `PAYSTACK_SECRET_KEY`, `PAYSTACK_WEBHOOK_CONFIGURED`, `PAYSTACK_LIVE_ENABLED`. Preserve approved modes; do not enable live money movement to test this candidate. |
| Existing route/merchant gates | `NEXT_PUBLIC_MAPBOX_TOKEN`, `NOWWW_PILOT_MERCHANT_SCOPE`, `NOWWW_LIVE_TRANSPORT`; preserve existing approved scope and mode. |
| Official WhatsApp acceptance, when separately authorized | `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, optional `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_API_VERSION`, `NEXT_PUBLIC_WHATSAPP_NUMBER`, and the existing worker `CRON_SECRET`. See [WhatsApp setup](WHATSAPP_SETUP.md). |

This table names workflow requirements; it does not claim those bindings are missing or usable in any hosted deployment. The research approval flags are deployment gates, not actual budget accounting or hard execution/spend caps; application deadlines and cancellation cannot establish that provider work stopped. Model configuration does not prove provider permission or live research success. Real merchant hours require an authorized branch-specific data source; setting an environment flag cannot supply them.

## Preview and approval

1. Freeze the isolated candidate and record exact commit, lockfile hashes, full source manifest including new files, and all final evidence. Preserve the separate unfinished worktree. Resolve failed release-blocking checks without weakening assertions.
2. Prepare a reviewable preview from that exact source under the existing preview procedure. Keep research gates off, preserve test/payment/transport gates, and use authorized staging identities and synthetic data. Link the concrete preview and its matching evidence before requesting the existing release owner's approval. This step is a procedure, not a deployment performed by this task.
3. Review general questions, missing-area research, unknown hours, meal follow-ups, constraint changes, draft cancellation, source disclosure and unsupported services. Review narrow/wide layouts, themes, keyboard/focus/scroll behavior, stop/retry and correction of any dictated text.
4. Exercise quote expiry/tampering/ownership, account switching, late responses and uncertain confirmation. Recover the original deterministic order reference; a timeout or 404 must not be treated as proof that a submitted order failed. Verify no fresh quote or charge is silently retried after an unknown outcome.
5. Obtain separate acceptance for actual hosted auth, native hardware/lifecycle, merchant fulfilment and any provider/payment/WhatsApp use. Research additionally requires budget approval, Google Search permission and completed source-display/attribution review before an authorized sourced canary. Record measured provider latency/cost and failure behavior; no model substitution or credential change is implied.
6. The release owner reviews the concrete preview, exact-source evidence, remaining limitations and rollback target, then decides whether to authorize the existing release process. Do not merge either candidate or activate production merely because local checks pass.

## Rollback and uncertain operations

Record the currently approved deployment and configuration before any separately authorized rollout. Public research can be disabled by its feature gate; verify a subsequent request uses the explicit unavailable fallback. To roll back the application, restore the previously approved artifact through the existing deployment process while preserving authentication, signed-quote secrets, approved provider modes and callback/webhook configuration. Do not reset databases, delete bookings or rewrite ledger/provider events to make the UI appear reverted.

There are no concierge schema migrations in this candidate; the local database used the 33 existing main migrations. The targeted confirmation fix recovers only `P2002` by the same deterministic booking ID with owner/closed-state checks; explicit rejection uses typed 409 and unexpected outcomes use 503/confirmation_unknown. No new audit outbox or atomic booking-event guarantee is introduced. A UI rollback does not reverse an already accepted order, payment or support case. Reconcile unknown confirmations by their original quote/booking reference and authoritative domain/provider state. Continue the existing recovery workers; route refunds, cancellations and operational intervention through their existing scoped workflows. Require a fresh reviewed quote only after the original outcome is resolved and the person explicitly starts a new action.
