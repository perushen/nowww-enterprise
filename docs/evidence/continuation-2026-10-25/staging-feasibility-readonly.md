# Existing staging resumption feasibility

25 October 2026 SAST. The initial feasibility check used read-only Management API GETs and current official documentation. The subsequently authorized, SELECT-only schema inspection is recorded below. This reviewer did not restore a project, change a subscription, create infrastructure, retrieve API keys/passwords, write SQL, modify Vercel bindings or seed any database. Sanitized metadata and documentation hashes: [staging-feasibility-readonly.json](staging-feasibility-readonly.json).

## Observed account and project facts

- Authenticated Management API GET `/v1/projects` and `/v1/organizations` return 200. Organization `om3gaholdings` / `nlmkzkipaevxizoodfze` has actual `plan=free`, verified by the documented organization-detail GET.
- Existing `nowww-staging`, ref `zrjnxfwehbitqwzerwli`, is INACTIVE and was created 9 October 2026. NOWWW production is a separate active/healthy ref. The visible list contains one active project. No individual production-project operation was requested.
- Staging billing-addons GET returns 200 with **no selected addons**. The response also lists available paid compute variants; those are catalogue options, not selected charges or a requirement to upgrade.
- Staging restore-version GET returns 200 and an available GA PostgreSQL 17 version, `supabase-postgres-17.11.0.003`.
- Entitlements allow project pausing. Persistent branches and restoring after the expiry window are not included; their absence does not establish that resuming this recently created existing project requires a paid plan.
- Staging migration-history GET was attempted once and returned HTTP 544. No SQL or retries were performed. This paused API cannot establish the actual application migration state. Management migration metadata must not be mistaken for Prisma `_prisma_migrations` history.

## Current official cost/restore guidance

Documentation was retrieved from Supabase's official repository, with exact content hashes retained:

- [Billing: Free Plan](https://supabase.com/docs/guides/platform/billing-on-supabase#free-plan): two free projects; paused projects do not count against the limit. Limits apply across organizations where an actor is Owner/Administrator.
- [Billing FAQ](https://supabase.com/docs/guides/platform/billing-faq#how-many-free-projects-can-i-have): two active free projects, with membership-dependent quota restrictions. Its free-quota guidance describes service restrictions or an explicitly chosen upgrade, not automatic paid activation.
- [Compute](https://supabase.com/docs/guides/platform/compute-and-disk): Nano is the Free Plan base instance and is listed at **$0/hour and $0/month**. Paid organization rules differ; this organization was actually verified as free.
- [Project pausing](https://supabase.com/docs/guides/platform/free-project-pausing#restoring-a-paused-project): a paused project can be resumed within one year and returns to its previous data/configuration. This existing project's recent creation and available restore-version response do not suggest an expired restore window.
- Official [Management API schema](https://raw.githubusercontent.com/supabase/supabase/master/apps/docs/spec/api_v1_openapi.json) documents POST `/v1/projects/{ref}/restore`, without a request body or subscription/compute-change fields. This reviewer used only its documented GET counterparts.

## Conclusion and exact next safe action

There is evidence for **resuming the existing Free Plan staging project without selecting paid infrastructure**: the account is free, no addon is selected, the documented base Nano instance costs zero, and only one active project is visible. No incremental restore fee or required plan upgrade was found. This is a bounded resumption assessment, not a guarantee about hidden membership quotas, successful provider authorization or unlimited future usage.

The lead can next consider the already-authorized setup action: resume **only** `zrjnxfwehbitqwzerwli` through the documented restore endpoint, preserving the free organization, existing default instance and addon settings. Do not create another project, activate a paid variant, transfer an organization or accept a payment/upgrade prompt. If Supabase refuses because of membership quota, permission, billing restriction or an unexpected paid requirement, stop that leg and report the actual response; do not upgrade to bypass it.

After any authorized resume, first poll project metadata for actual healthy status, recheck free plan/no selected addons, and inspect existing migration/data/identity state read-only. Establish an isolated candidate binding and preservation plan before any migration, fixture or role-account exercise. The name `nowww-staging` and a separate project ref alone do not prove it contains synthetic data or is safe to reset.

**No restore or hosted mutation was performed by this assessment.** The current paused state is not yet a demonstrated paid-infrastructure or credential blocker; a bounded free-plan resumption is the next concrete setup step.

## Post-resume intermediate observation

The integration lead subsequently reported that the existing staging restore POST was accepted with HTTP 200 at `2026-10-24T23:55:11Z`, preserving plan/compute/addons. This reviewer did not issue that mutation. The original INACTIVE and HTTP-544 observations above remain historical facts, not the current phase.

The requested single subsequent metadata poll returned project **RESTORING**, GA PostgreSQL `17.11.0.003`. Independent organization and staging-addon GETs still returned **Free** and **zero selected addons**. Supabase migration-history GET returned HTTP 400 during this intermediate phase; this is not evidence that the database has zero migrations or that any Prisma checksum matches the current candidate.

No SQL query, fixture, account creation, configuration binding or migration was attempted while the project was still restoring. The current official Management API schema confirms a `read_only: true` option for POST `/v1/projects/{ref}/database/query`, and a separate `/database/query/read-only` route using the provider's restricted read-only role. Once actual healthy status is established, the next inspection should use bounded SELECT-only metadata to distinguish Prisma history from Supabase migration metadata, verify names/checksums against the candidate and inspect table/row-count/RLS posture without reading account records. Separate staging naming is still not proof of synthetic data or authorization to reset it.

## Healthy-state read-only schema inspection

After the lead reported a meaningful state change to healthy, the explicitly authorized inspection ran at `2026-10-25T00:01:53Z` and approximately `00:02Z` (SAST is UTC+2). It targeted **only** `zrjnxfwehbitqwzerwli`. Actual project metadata confirmed **ACTIVE_HEALTHY**; the organization remained **Free** and selected addons remained **empty**.

The documented Management API POST `/database/query` used `read_only:true` and only bounded SELECT statements. The response confirmed `transaction_read_only=on` and `current_user=supabase_read_only_user`. This role has BYPASSRLS, so the aggregate counts below are not merely zero because browser policies hid rows. No account, email, object name, credential or secret value was selected.

| Inspection | Actual result |
| --- | --- |
| Public application tables | **None** |
| Prisma `public._prisma_migrations` | **Absent** |
| Supabase `supabase_migrations.schema_migrations` | **Absent**; Management migration-history GET independently returned 200 with zero entries |
| Application `User` / `Booking` tables | **Absent**, not existing tables with asserted zero rows |
| Auth users | **0**, aggregate only |
| Storage buckets / objects | **0 / 0**, aggregate only |
| Managed schema table counts | Auth 27, Realtime 3, Storage 8, Vault 1; table metadata only, no contents from those tables other than the permitted aggregates |
| Application private-table owners/RLS | Not present yet, so their deployed posture cannot be claimed |
| Candidate migration manifest | **41** local names/SHA-256 checksums recorded for source `e32e71b0707afb4550a05272777639c79fa57964`; no remote Prisma records exist to compare |

This is a **fresh application schema**, not an observed incompatible or partially upgraded application history. Do not baseline nonexistent migrations, reset the managed schemas or describe missing application tables as successful candidate migration acceptance. Any next rollout needs the actual 41-migration application installation and verification against this exact staging ref.

Metadata confirms a login-capable `postgres` role with BYPASSRLS, as well as the provider's privileged administrative/read-only roles. An eventual server connection using the approved privileged role can support the application's private-table access contract; the actual Vercel runtime identity and newly created table ownership/grants must still be verified after configuration. This inspection does not establish which encrypted database binding a future deployment will use.

The next bounded engineering action is to prepare the fresh candidate schema and an explicitly isolated preview binding to this healthy staging project, preserving the Free plan, empty addon selection and all managed schemas. Then verify applied migration names/checksums, private RLS posture and exact runtime identity before authorized synthetic role journeys. No database write, application migration, fixture, account creation, production operation or credential retrieval was performed by this reviewer.
