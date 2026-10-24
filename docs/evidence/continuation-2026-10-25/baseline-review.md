# Independent continuation baseline review

Observed 25 October 2026 SAST (24 October 2026 22:39 UTC). These are fresh read-only observations of the restored environment and baseline, not approval of a later candidate or production release.

## Source and environment

- Active review checkout: `/workspace/nowww-noah-concierge`, branch `codex/paid-pilot-experience`, initially clean at `2723c3888c290746b60a2bbc4cf7dff06553800d`.
- Native changes began independently during baseline verification. The initial full-run manifest contained 902 TypeScript/JavaScript/Prisma/SQL/JSON inputs. It is not a complete CSS/static asset manifest. At completion only `mobile/app/ride.tsx` among those inputs had changed; application server/domain/unit inputs remained unchanged. New files added after collection are outside this baseline manifest.
- Existing Git HTTPS proxy read access works. Main remains `d83a013ee21f0e2354f6c9cba1acfd394172a3a3`; remote review branch matches local baseline.
- [PR #53](https://github.com/perushen/nowww-enterprise/pull/53) remains OPEN/DRAFT. Exact-head [CI 39400295863](https://github.com/perushen/nowww-enterprise/actions/runs/39400295863) has three successful jobs dated 20 October. Both Vercel preview build statuses succeed; Supabase preview is **SKIPPED**. This is current baseline status, not new-candidate CI, isolated hosted-schema or authenticated staging acceptance.
- Node `22.23.3`; existing generated Prisma client and dependencies reused. No generation, migrations, build, financial operation, worker invocation, deployment, settings mutation or charge was performed by this reviewer.

## Fresh local checks

1. `node --import tsx --test tests/payment-provider-routing.mts tests/payment-events.mts tests/security-regression.mts`: **43 passed, zero failed/skipped**, exit 0. Controlled seams; not provider acceptance.
2. Initial `npm test` under newly published public Supabase bindings: **1,932 passed, 43 failed, zero skipped**, exit 1, 1,975 total. Raw log retained at `/workspace/.nowww-cloud/continuation-2026-10-25/baseline-unit.log`.
3. The 43 failures are in six existing auth/health fixture suites: `agent-commerce-routes` (6), `health-readiness` (1), `onboarding-document-routes` (19), `onboarding-documents-operator` (9), `referral-route` (4), `validated-routes` (4). Most return 401 instead of fixture-expected body/upload behavior. `resolveIdentity` correctly prioritizes configured Supabase over local demo headers. The new published public URL/key make that branch active; these older tests assumed absent auth configuration. No production authorization relaxation is justified.
4. `env -u NEXT_PUBLIC_SUPABASE_URL -u NEXT_PUBLIC_SUPABASE_ANON_KEY -u NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY npm test`: **1,975 passed, zero failed/skipped**, exit 0, 52.95 seconds. This removes only those three public auth variables from the spawned test environment, matching CI's documented isolated/no-secret unit boundary. The parent environment, application settings, tests and assertions remain intact. Raw log: `/workspace/.nowww-cloud/continuation-2026-10-25/baseline-unit-ci-isolated.log`. Existing `mobile/app/ride.tsx` and `mobile/scripts/verify-ride-browser.mjs` changed during this second run; server/domain/unit inputs remained unchanged. The [verification summary](baseline-verification-summary.json) records counts, provenance boundaries and raw artifact hashes.

## Fresh production observation

GET `https://nowww.co.za/api/health`, response time `2026-10-24T22:39:17.857Z` (25 October 00:39:17 SAST), returned HTTP 200 and database up. Sanitized facts are in [production-health-observation.json](production-health-observation.json).

- Enterprise readiness remains **BLOCKED**. The health endpoint's separate 90% milestone indicator represents configured feature milestones, not operational completion, payment-method acceptance, TRL or enterprise readiness.
- Selected payment provider remains Paystack in test mode; no signed Paystack webhook receipt is recorded. Founder-reported Payfast status is pending; Peach onboarding is blocked. User's subsequent interim x402 request authorizes engineering, not unconfigured live settlement or wallet transfers.
- Recovery last ran `2026-10-24T02:30:13.382Z` and was 1,209 minutes stale. Operations has no recorded heartbeat.
- Push scheduler is stale; last worker receipt `2026-10-24T02:49:44.336Z`, one active device and zero sent in the last 24 hours. Registration does not demonstrate device receipt.
- WhatsApp worker receipt `2026-10-24T22:35:04.895Z` is recent. Last inbound webhook remains 17 October. This is queue health, not complete channel acceptance.

## Scheduler evidence changed since historical handoff

- Latest five main `Scheduled workers` runs observed on 24 October are **SKIPPED**, not current failed 401 runs. Latest: [40135224191](https://github.com/perushen/nowww-enterprise/actions/runs/40135224191), created `2026-10-24T21:40:03Z`; sweep job skipped with zero steps.
- Current main workflow has an explicit `NOWWW_GITHUB_SCHEDULER_ENABLED=false` opt-out. Repository and production-environment variable reads both returned HTTP 403. Therefore the effective setting and precise reason for skipping are **UNVERIFIED**; do not claim the setting is false from the job condition alone.
- Latest actual failed run found: [39757359015](https://github.com/perushen/nowww-enterprise/actions/runs/39757359015), 22 October `09:41:25Z`. Its check annotations confirm operations/push status 401 and `token_mismatch`. This establishes a dated prior binding problem, not the cause of the current skipped runs or of the earlier cloud publication failure.
- Correct owner action: inspect scheduler enablement and intended operating decision, then authorized secure bindings. Preserve any deliberate emergency stop. Obtain two natural successful operations/push receipts only after authorized repair. Full financial recovery remains a separate action because it can move funds. No worker was called in this review.

## Consequential remaining gates

1. New payment route/methods must preserve provider-owned attempts, immutable accounting and unknown-outcome recovery. No approved x402 wallet/chain/asset/facilitator/FX/refund arrangement exists in this baseline evidence.
2. Operations/push cadence is not functioning or demonstrated; current skipped runs need separate diagnosis from dated authentication failures.
3. Hosted candidate migration 40, privileged runtime RLS identity and actual customer/merchant/General/operator authentication remain unverified. Vercel build success does not satisfy this.
4. Native original-reference recovery, ordinary WhatsApp role execution, real phone/GPS/background-push and physical fulfilment/settlement need their own evidence.
5. Actual branch, stock, service boundary, hours, operator/backup, approved Generals and commercial settlement responsibility remain operating facts, not fixture defaults or implied partner agreements.

## Review boundary

No production publication, provider activation, real transfer, new approval, live user journey or arbitrary readiness score is inferred. Review new code and rerun affected tests on the final candidate before treating this baseline as regression evidence. Preserve initial failures and their diagnosis rather than rewriting them as passing results.
