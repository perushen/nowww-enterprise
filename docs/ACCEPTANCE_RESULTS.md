# Web operations acceptance results

Recorded 18 October 2026 in the connected cloud workspace. Branch `codex/web-operations-completion`; base `f7bb1e30fd392234587fa4fba99890c5339c67b1`; main checkpoint `d83a013ee21f0e2354f6c9cba1acfd394172a3a3`. The integration commit contains this report and the [540-file application manifest](evidence/web-completion/application-source-manifest.json). Final local Next build ID: `Y79dt_JPq8REX11VZmevq`. No production deployment or main merge is established by this report.

Environment: Node 22.23.3, Next 16.2.10, Prisma 7.8, local PostgreSQL 17 and headless Chromium. Fixtures were restricted to explicitly isolated loopback environments. No real charge, payout, merchant stock claim, driver availability or device delivery was fabricated as operational evidence.

## Fresh results

| Check | Actual result | Scope / retained evidence |
| --- | --- | --- |
| `npm test` | **1,803 passed**, zero failed/skipped | Fresh final unit run; controlled seams. |
| Web and mobile TypeScript | Passed | `npm run typecheck`, `npm run typecheck:mobile`; web types rerun after the last theme fix. |
| ESLint | Passed, zero errors/warnings | Full lint after final application changes; targeted lint after browser-fixture compatibility corrections. |
| `npm run build` | Passed | Final production build, not a dev-server result. |
| `npm run test:integration` | **114 passed**, zero failed/skipped | Actual handlers/domain code and real PostgreSQL; auth/provider inputs controlled. [Database report](evidence/web-completion/database.json). |
| Existing real-database CI checks | **217 assertions passed** across five scripts | Domain 107, RLS 42, onboarding 32, lifecycle 22, rate limiting 14. Unique migrated databases removed. [Report](evidence/web-completion/required-database-checks.json). |
| Migration replay/schema agreement | Passed, 36 migrations | Fresh candidate database and empty schema diff. |
| Independent main → candidate upgrade | Passed, **33 → 36** | Base-only archive applied first, then three new migrations; no historical client generation. Unique database removed. [Upgrade report](evidence/web-completion/migration-upgrade.json). |
| Backup and restore | **4 checks passed** | 38 public tables, exact migration checksums, booking/balanced ledger and foreign keys restored; own restore database/fixtures removed. [Restore report](evidence/web-completion/backup-restore.json). |
| Existing onboarding/storefront/pilot browser suites | **6 + 8 + 17 passed** | Actual production UI, controlled HTTP/session fixtures. [Onboarding](evidence/web-completion/onboarding-browser.json), [storefront](evidence/web-completion/storefront-browser.json), [pilot](evidence/web-completion/pilot-browser.json). |
| New chat/support/transport/role browser suites | **12 + 9 + 2 + 10 passed** | Retry, access loss, original-reference recovery, merchant-verified collection, receipts and account-switch isolation. [Chat](evidence/web-completion/chat-recovery-browser.json), [support](evidence/web-completion/noah-support-browser.json), [transport](evidence/web-completion/transport-recovery-browser.json), [role screens](evidence/web-completion/web-completion-browser.json). |
| Noah conversation/recipe/account browser regression | **14 + 8 + 14 passed** | Current shared components with controlled replies/session. [Conversation](evidence/web-completion/noah-conversation-browser.json), [recipe basket](evidence/web-completion/noah-recipe-basket-browser.json), [account isolation](evidence/web-completion/noah-account-browser.json). |
| Actual browser → Next → Prisma/PostgreSQL | **2 passed** | No answer interception; synthetic persisted proposal discovered, missing area/unknown hours/unavailable ordering handled. Research disabled; fixture removed. [Data-path report](evidence/web-completion/noah-data-path-browser.json). |
| Native ride component browser regression | **26 passed** | Actual React Native component via react-native-web with controlled adapters; not a handset test. [Report](evidence/web-completion/native-ride-browser.json). |

The browser totals are **100 controlled web groups**, two actual Next/PostgreSQL discovery groups, and 26 native-component groups. They are different evidence levels and are not combined into an operational completion percentage. Narrow/wide viewports and light/dark themes were exercised according to each report. The final collection badges measured **6.20:1 light / 9.69:1 dark**, including an explicit app theme opposite the OS setting. Other recovery suites ran before the final two badge-colour changes; their manifested application components were unchanged. The collection/receipt suite and the subsequent broader regressions ran against the final build.

Durable execution logs are under `/workspace/.nowww-cloud/web-completion/`, including `unit-final.log`, `integration-resume-final.log`, `build-preview.log`, `typecheck-preview.log`, `mobile-types-final.log`, `lint-preview.log`, browser logs, upgrade and restore logs. The committed reports preserve source hashes and scope. Raw local dump files and credentials are excluded from Git.

## Mandatory scenario coverage and limits

| Scenario | Current evidence | Remaining acceptance |
| --- | --- | --- |
| Ride through receipt/driver earnings | Real PostgreSQL composed route-handler journey, duplicate settlement/claim, verification, rating and full-cohort earnings assertions | Hosted identities, real provider/phones and supervised trip. |
| Merchant delivery and verified collection | PostgreSQL paid delivery stages and distinct verification; merchant-verified collection with no dispatch; role UI checks | Real stock, participants and counter/door handover. |
| Parcel with separate verification | PostgreSQL quote/details/consent, pickup/drop-off, incident scope and reassignment race | Approved handling policy and supervised custody; reported return is not an executed return trip. |
| Concurrent drivers and repeated confirmations | PostgreSQL simultaneous claims/stock competition; eight duplicate confirmations return one booking/hold/event | Hosted load/notification latency under the actual offer window. |
| Duplicate/out-of-order payments | Actual settlement code with controlled provider events, atomic ledger/outbox rollback and replay | Approved provider webhook/reconciliation demonstration. |
| Merchant rejection/timeout | Reasoned rejection, rollback, stock release and once-only timeout escalation | Operator response and provider-verified refund where due; escalation is not automatic cancellation. |
| Release/disconnect and wrong/expired OTP | Database lifecycle/assignment tests, attempt limits and renewal; stale GPS checks | Phone disconnect/resume and staffed recovery rehearsal. |
| Cross-actor privacy and account changes | Actor/table/route authorization, reassigned chat access, exact projections; browser stale-response and account isolation | Hosted auth/storage/subscriptions and real device push ownership. |
| Chat interruption and delayed offers | Persisted send deduplication/atomic outbox, controlled browser recovery and expired-offer checks | Background phone delivery, receipt and measured dispatch delay. |
| Refund/payout failures and admin intervention | Controlled provider/ledger failure paths, scoped endpoints, audit and support persistence | Hosted operators, approved settlement rules and provider failure recovery. |
| GPS denied, maps unavailable, weak data | Manual/text inputs, route-state recovery and controlled unavailable-service paths | Representative entry-level Android and real weak-network/device permission tests. |
| Real-device foreground/background push and chat | **Not demonstrated** | Required before operational acceptance. |

## Defects found and corrected during this continuation

- Owner cancellation leaked internal agent metadata; the response now omits it and an exact privacy regression passes.
- Merchant service/category revocation could race quote preflight; reservation now checks the signed vendor/service and binds finite-stock allocation to current eligibility. Three real-database adversarial tests pass.
- A losing repeated confirmation could report stock failure after the winner consumed the last item; it now recovers the exact owned original booking. All eight concurrent confirmations pass with one allocation/event.
- A required-event fault injector needed to cover the new idempotent event upsert. It now actually triggers rollback; assertions were retained.
- Existing pilot browser fixtures still used an unscoped draft key and arbitrary returned booking ID. They were aligned with the account-owned draft and deterministic signed-quote booking contract; payment retry, no duplicate request and refreshed-fare assertions were retained. Earlier failed logs remain in the cloud evidence directory.
- The legacy lifecycle fixture lacked the test-mode metadata issued by an actual synthetic transport quote. Adding that explicit fixture metadata preserved the new production service-area guard and all dispatch assertions; the complete five-script rerun passed.
- Small collection badges had insufficient light-mode contrast. Both use explicit app-theme styling and measured contrast assertions.

## Remote browser investigation

The first remote CI run [39133866456](https://github.com/perushen/nowww-enterprise/actions/runs/39133866456) passed database and mobile jobs but failed the combined web browser step. Signed log/artifact storage was inaccessible from this cloud (403), so the exact remote stack was not retrieved. An independent 800 ms delayed dashboard response reproduced a race in the new collection test: it observed an acknowledgement notice before the old form retired. The fixture now waits for actual form detachment, retains the exact zero-form assertion, and permanently exercises that delayed response. All ten role groups pass again. Application source is unchanged. The workflow also records bounded escaped failure details in GitHub annotations without suppressing failed exits. [Investigation record](evidence/web-completion/browser-ci-investigation.json). Consult PR #52's current-head checks for the subsequent remote outcome; local success is not substituted for that result.

## Deployment and unresolved gates

Latest confirmed main Scheduled workers run [39120906864](https://github.com/perushen/nowww-enterprise/actions/runs/39120906864), 18 October 2026 10:51 UTC, failed in the worker step. Prior diagnosis was `401 token_mismatch`; this report does not claim a repaired run. Reading/editing protected GitHub secrets returned 403; no Vercel management credential was available. The candidate requires its own current-head CI/deployment evidence. Vercel reports preview deployment success, but this cloud cannot open its hostname (CONNECT 403). Supabase preview branching was skipped: confirm an isolated preview database and all 36 migrations before any synthetic role/transaction rehearsal. A build does not prove database isolation or migration. Public health or an older main deployment is not candidate acceptance.

Outstanding P0/P1 items are explicit in [CAPABILITY_MATRIX.md](CAPABILITY_MATRIX.md): worker binding/cadence; document-expiry implementation; approved service areas, policies, participants and inventory; hosted auth/storage/AI/search; device/network/push evidence; and approved Paystack/provider demonstration. Broader Noah app actions and genuine voice capture remain incomplete. No numerical TRL, universal orchestration or entire-platform completion is asserted.

Review the [preview images](previews/web-completion/README.md), [operations runbook](PILOT_OPERATIONS_RUNBOOK.md) and [release/rollback plan](RELEASE_AND_ROLLBACK.md). The exact next implementation slice is driver document-expiry enforcement; the exact external operational action is secure scheduler binding alignment followed by observed non-financial worker cadence.
