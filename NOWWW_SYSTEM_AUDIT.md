# NOWWW system audit

Engineering candidate: [`58c2705c5c30a460b2e449a36577d5e5dd2abed5`](https://github.com/perushen/nowww-enterprise/commit/58c2705c5c30a460b2e449a36577d5e5dd2abed5); [CI 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) completed successfully at **2026-10-09 09:53:08 UTC**. Actions tested synthetic PR merge `39fdf92ea7f12bcffb6eb94868f835751e6435d5` against base `a29c07e0329371ffe7b92a36780cc0a9fb4ba196`. This is source verification, not a production merge, deployment, provider transaction or TRL certification. The document commit records this tested candidate. Structured results: [CI evidence summary](docs/evidence/20261009-ci-summary.json).

Assessment: 9 October 2026. Verdict: **NO-GO — BLOCKERS REMAIN**. This audit distinguishes inspected implementation, isolated engineering tests and actual operating evidence. It does not establish the current TRL.

## Evidence boundary

Repository: `perushen/nowww-enterprise`; review PR [#34](https://github.com/perushen/nowww-enterprise/pull/34), branch `codex/noah-constraints-2-2`. Initial inspected remote head: `17ba490701e0ff8b1617c0ab15354fd032395a93`; remote main at inspection: `a29c07e0329371ffe7b92a36780cc0a9fb4ba196`. The candidate is unmerged. The resulting published candidate is `58c2705c5c30a460b2e449a36577d5e5dd2abed5`; [CI run 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) passed all three jobs. See NOWWW_TEST_REPORT.md for exact job/log scope. No production deployment or real provider operation was performed.

Inspected `AGENTS.md`, package/lockfile, Prisma schema/migrations, API routes, domain libraries, CI/migration workflows and prior directives. Initial inventory: 102 API route files, 38 Prisma models, 34 committed migrations. These counts measure implementation surface, not functioning features. Stack: Next.js 16.4.0/React 19.2.4; Prisma 7.8/PostgreSQL; Supabase Auth/storage; Paystack/Stripe; Vertex Gemini; Mapbox; Expo client; Vercel.

No local operational credentials were available for database, Vercel, Paystack, cron, WhatsApp or Google services. Vercel access was denied 403 earlier on 9 October with no later re-authorisation evidence; its production/preview environment and deployment SHA remain inaccessible. The homepage was reachable during this assessment, but health/catalogue retrieval was unavailable twice. No prior health timestamp is presented as current. Founder screenshots establish configuration steps, not live account activation or payment delivery.

## Inspected feature classification

VERIFIED means the stated scoped evidence was actually observed; it never expands a fixture result into production readiness. PARTIAL means implementation or some evidence exists. MISSING means a required capability has no demonstrated complete implementation. BLOCKED means an external prerequisite prevents validation. NOT TESTED means implementation exists but the relevant acceptance action has not been executed.

| Subsystem | Status | Actual source/evidence | Remaining acceptance |
| --- | --- | --- | --- |
| Web build/typecheck/unit contracts | VERIFIED, CI scope | CI 37913705286 at published candidate; 1,458 unit tests | Exact deployed candidate browser journey |
| Schema/invariants | VERIFIED, disposable PG scope | 56 integration tests including five new payment races; 34-migration replay/base upgrade | Remote drift, staged populated-data migration/restore |
| Customer identity | PARTIAL | `lib/auth/*`, Supabase token checks; founder successful email report | New/existing phone sessions, recovery, OAuth/provider configuration |
| Role separation | PARTIAL | Owned route filters, admin allowlist, local policy/access tests | Hosted cross-tenant/adversarial sessions and privileged MFA coverage |
| Discovery/catalogue | BLOCKED | `/api/vendors/catalog`, proposal exclusion, confirmed-price rules | Signed merchant participation/current authorised sellable catalogue |
| Shared cart/approval | PARTIAL | `commerce-cart`, agent quote/confirm; CAS and signed quote tests | Actual session retries, mobile refresh and merchant prices |
| Inventory | PARTIAL | Product row locks, InventoryHold, counted remaining-stock semantics | Merchant stock controls, reservation expiry/return SOP and staged validation |
| Delivery pricing/eligibility | PARTIAL | Quote/transport/Mapbox/domain checks | Provider-verified locations/service area and accepted charges |
| Payment/refund/reconciliation | BLOCKED | Paystack attempt/webhook/ledger/recovery services; fixture tests | Real sandbox signed receipt, matching order/amount, refund and recon rehearsal |
| Merchant portal | PARTIAL | Products/import/images/orders/ack and approval routes | Staff without developer intervention; acceptance/rejection/ready proof |
| Merchant hours/zones/variants/staff | MISSING | Profile validator allows businessName/services/pickup only; Product has no structured variants; Vendor single owner | Authorised scoped fixed-SKU/owner operation or implemented, independently tested controls |
| Routine stock/pack controls | PARTIAL | Owned stock API exists; merchant page lacks routine stock/pack maintenance UI | Merchant changes stock/pack data without developer intervention; preview approval for material UI |
| Driver/Generals | PARTIAL | Fresh GPS/radius offer waves, owned jobs and handover OTP | Physical collection/delivery, failed delivery, no-driver escalation |
| Admin/support | PARTIAL | Operations/payments/payouts/audit/support routes | Named staffed operator, owned incidents and daily finance review |
| Notifications | NOT TESTED, hosted delivery | Durable notification/push queues and worker code | Actual phone/email delivery and alert escalation |
| Noah grounded meal planning | PARTIAL | Recipes, constraints, product evidence, bounded search/cart tools | Current real catalogue, complete curry basket and explicit approval |
| Controlled Google research | MISSING | Recipe knowledge labelled not web checked | Authorised bounded adapter, attribution/injection/latency/cost tests |
| Voice/multilingual | PARTIAL | Model fallback/parser, benchmark requests | Permissioned speech and native English/isiZulu/Afrikaans evaluations |
| WhatsApp commerce | PARTIAL | Signed webhook/inbox/link/cart/payment modules | Approved account/number/token, physical messages and same-order proof |
| Monitoring/recovery | PARTIAL | Correlation IDs, allowlisted redacted logs, OpsHeartbeat and cron routes | Fresh cadence, injected failure/alert and tested restore/rollback |
| Privacy/legal operations | NOT TESTED | Privacy/support paths and retention controls exist | Responsible operator/legal review, deletion and retention execution |
| End-to-end/TRL evidence | NOT TESTED | Local lifecycle/signature fixtures and acceptance manifest validator | Independent representative operational demonstration |

## Current candidate validation

[CI run 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) at `58c2705c5c30a460b2e449a36577d5e5dd2abed5` completed successfully: web job 113764692958 passed typecheck, 1,458 tests (0 fail/skip), lint (0 errors/3 existing warnings) and build. Database job 113764693080 passed 56 actual disposable PostgreSQL integration tests, fresh 34-migration replay/schema agreement and 33 → 34 base upgrade; additional domain/RLS/onboarding/lifecycle/rate checks passed 107/42/32/22/14. Mobile job 113764693232 passed typecheck and 18/18 screen mounts. Six built-local HTTP probes covering origin/auth/CORS/recovery GET/HEAD passed; they used no real actor/database/provider. This replaces pending new-candidate engineering checks, not operational gates. Runtime SHA/schema/merchant/provider/phone/physical-delivery evidence is still unknown or unproven.

## Material findings

A successful build cannot establish database or external service availability: `lib/prisma.ts` defers connection until use, while `build` generates Prisma and compiles Next only. Orders derive from authenticated signed quotes, not caller-submitted totals. Payment, merchant fulfilment and delivery have separate state and audit records. Proposal merchants and synthetic payments are not commerce evidence. Inventory decrements unreserved counted stock, and an unpaid hold expires after 30 minutes; paid cancellation does not itself prove a physical stock return.

Dispatch implementation is bounded semi-automated offer waves based on approved drivers and fresh GPS. The pilot must approve a supervised operating model and test any manual override before relying on it. Collection alone does not satisfy this directive's required delivery demonstration.

Initial README/HANDOVER/PILOT inspection found historical test counts, demo fallback descriptions and dated health results. README technical onboarding/readiness assertions were corrected in this increment; older handover/pilot records remain useful history, not the current release verdict. The four phase-zero documents, current subsystem reports and exact-SHA CI evidence take precedence for this assessment. No credentials, accounts, messages, payments, merchant onboarding or deployment were mutated by this audit.

See NOWWW_GAP_REGISTER.md, NOWWW_DEPENDENCY_MAP.md, NOWWW_TRL_EVIDENCE_BASELINE.md and NOWWW_IMPLEMENTATION_LEDGER.md. Independent subsystem review remains mandatory.
