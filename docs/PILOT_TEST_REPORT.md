# Paid-pilot test report

## 25 October 2026 continuation

The [current verification packet](evidence/continuation-2026-10-25/README.md) supersedes earlier results only for its explicit source and increment. It covers the gated test-USDC payment attempt, atomic accounting/recovery, native account isolation/original references, credit review and test-token refund truth. Current full regression and browser counts live in its machine-readable summary; baseline failures and independent review closures remain accessible.

This is not a provider, real-phone or operational pilot acceptance report. Payfast is pending; no live method was enabled. Existing staging was discovered inactive, and production workers remain stale with current skipped Actions runs. No production worker or financial recovery was invoked. Historical dated sections below remain evidence of their original builds.

---

## Current service-intake continuation — 20 October 2026 UTC

Source base `0f57d5116ea79c85a2a759acc34cc26be0430a48`; final local build `KJkrxtyoJqWJD82MMV-3q`, port3034, owned loopback database `nowww_web_20261027` (identifier is not the execution date),40 migrations/42 public tables. See [current packet](evidence/service-intake-controls/verification-summary.json) and [preview](previews/service-intake-controls/README.md).

Full suites passed **1,975 unit tests**, **190 PostgreSQL integration tests** and **217 fresh legacy database assertions** with zero failures/skips. Six39→40 upgrade checks and six fresh backup/restore checks passed; the restore included an actual synthetic paused ride control and its exact private decision, private RLS, balanced ledger and foreign keys. Owned upgrade/restore/UUID verifier targets were removed and their absence checked. Generation, final Next build, web/mobile types and full ESLint passed (one nonblocking new-test type-only variable warning).

The QA provenance runner intentionally exited1 after detecting a late change to the operator page and its browser script: verified email-allowlisted cookie admins can have a USER profile and must not be denied by a local ADMIN-only shortcut. Both underlying full test commands exited0; all949 other application/server/test inputs stayed unchanged. Do not call the whole earlier source immutable. The final build/types/lint and **24/24 new operator browser groups** exercise the corrected UI. Final corrected-build verification passed **267 controlled web groups**, **26 native-source component groups** and **two actual local Next→Prisma groups**, plus three actual compiled route-read smoke checks. All1,041 final application/verification file hashes remained unchanged across browser verification.

New acceptance covers independent/global stops, pause-versus-insert transaction ordering in both directions, single-winner CAS and audit rollback, direct browser-role denial, unknown/missing control failure, exact-owned retry and ongoing paid collection/ride/chat/settlement while stopped. Public refresh failures preserve the basket and selected fulfilment while disabling new actions; no automatic switch or consequential retry is performed. Actual protected operator HTTP503 remains an unauthenticated local observation, not a hosted role pass.

Initial37 old-mock failures were corrected by explicit compatibility control/lock facts, with82 original assertions rerun unchanged. Initial16/18 PostgreSQL results required fixing new synthetic UUID/ledger-enum facts; all assertions stayed intact. Core stub, UI-label and restore-helper interop failures are preserved in the packet. Earlier merchant-controls and paid-pilot sections below retain their own dates/source; they are not new execution evidence.


## Current merchant operating-controls continuation — 19 October 2026

Source base `fc1acff460641ddc7611022089f9d6a44c54060f`; the containing commit must match the final application and verification manifests in [current evidence](evidence/merchant-operating-controls/verification-summary.json). Final local build: `ldqbv22dtYuwLAtIwvgMG`, loopback port3033, isolated database `nowww_web_20261025` (the identifier is not an execution date),39 migrations/40 public tables. Hosted migration/authenticated acceptance has not occurred.

Full final unit suite **1,919/1,919** and real PostgreSQL integration **172/172** passed with zero failures/skips and938 application/test/config hashes unchanged. Build, web/mobile types and full ESLint passed. Previously executed217 legacy database assertions and four restore checks remain relevant to unchanged schema/domain/verifier files; they were not rerun after the final catalogue-only error sanitization. Six separate38→39 upgrade checks passed. Both owned upgrade and restore targets were removed.

New coverage tests last-slot concurrency, duplicate confirmation recovery while paused/full, approval/owner/policy changes after quote, full-cohort capacity including unpaid/unresolved refunded obligations, actual cancellation and paid collection completion releasing slots, revision conflicts and audit-failure rollback, private history and direct browser-role RLS denial. No provider outcome is fabricated. Initial fixture, archive-guard and privacy red failures remain disclosed in the packet; production protections and assertions were retained.

Final corrected-build browser verification passed **229 controlled web groups**, including32 merchant/operator component, eight compiled merchant and20 storefront operating-state groups; **26 native-source component groups** and **two actual local Next→Prisma groups** also passed. All18 root regression invocations exitedzero. Individual reports and log hashes are in the current packet. Screens cover320/390/430/1280px in light/dark, uncertain-update read recovery and account/target switching. The actual protected admin route returned503 with unavailable authentication; component screenshots do not establish hosted operator access. Review the [new preview](previews/merchant-operating-controls/README.md).

## Previous paid-pilot increment — retained historical evidence

Run date:19 October 2026 UTC. Source base `1f83006`, candidate branch `codex/paid-pilot-experience`. Exact candidate source hashes, build ID, commands, counts and limits are recorded in `evidence/paid-pilot/verification-summary.json`. Candidate counts below come from the frozen-source run, not a sum of focused checks.

Final candidate build: `jk_2Owv2KmcdCv4vO9peY`. All checks below completed successfully on the recorded source; exact application/test hashes remained unchanged through verification.

| Check | Actual result |
| --- | --- |
| Full unit suite | 1,873 passed; zero failures/skips |
| Real PostgreSQL integration | 156 passed; zero failures/skips |
| Existing database verifiers | 217 passed: 107 database, 42 RLS, 32 onboarding, 22 lifecycle, 14 rate limit |
| Backup/restore | Four checks passed; 38 migrations and 39 tables restored, ledger balance and foreign keys verified; owned restore target removed |
| Build, web/mobile types, full ESLint | Passed |
| Workflow YAML/Bash syntax | Parsed; all 28 run steps valid |
| Controlled web browser | 169 groups passed, including 18 candidate ride/checkout groups, 14 shared payment-recovery and five worker-health groups |
| Native-source component browser | 26 groups passed; no physical handset claim |
| Actual compiled Next → Prisma browser | Two light/dark groups passed against the owned local database; fixture removed; no synthesized assistant response |

The fresh candidate legacy run first failed one synthetic merchant-delivery fixture that lacked explicit test-mode metadata. Its 21-pass/one-fail log is retained; only the synthetic fixture was marked, matching its ride fixture. All 217 verifiers were then rerun with fresh identifiers and passed. No application protection or assertion changed. Local full logs/hashes, final reports and original failure facts are recorded in the packet; exact-commit CI must be checked separately after push.

Measured polish: 320px ride document width improved from 331px to 320px in light/dark; all five choices remain. Eight compiled width/theme cases passed keyboard disclosure, reduced-motion and fare-focus visibility checks. Enabled fare-button contrast measured 4.876 light and 9.413 dark. Four compiled checkout recovery cases plus six component cases passed; known failures used one confirmation and three same-booking checkout attempts. Unknown confirmation remained locked through reload, 404 and owner mismatch until an exact authorized read. Small 32/36px secondary controls remain a documented usability concern. See [before/after preview](previews/paid-pilot/README.md).

Fresh unchanged baseline: 1,828 unit tests,131 PostgreSQL integration tests and217 existing database assertions passed; web/mobile types and full lint passed. An isolated Git archive was used so concurrent implementation could not alter the baseline. Its first unit invocation failed only because the Noah evaluator invokes Git in an archive without `.git`; a complete unchanged rerun passed using its supported source-SHA override. The first failure is retained. Baseline 38 migrations/39 tables were verified on an owned loopback database.

Candidate focused checks cover original-provider recovery after a default switch, unresolved Stripe initialization, late legacy payment/replay, cross-owner options, malformed/uncertain checkout replies, geographic admission and delayed alerts, native linked-account order reads and replay suppression, worker freshness and loader privacy,320px reflow and order-review reload recovery. Full frozen-source outcomes and screenshots are the release evidence; see the packet rather than historical numbers.

Evidence levels remain separate: actual handler/domain/PostgreSQL tests use controlled identities/provider transports; component browser tests use real components/store/CSS with controlled HTTP; compiled local page tests use the actual Next build. None establishes hosted account/storage policy, genuine card/wallet/crypto acceptance, official WhatsApp delivery, background phone behavior, physical fulfilment or bank settlement.

Measure visible fields/steps and overflow from the current audit only. No completion-time, abandonment, latency, cost or percentage-improvement claim is made without measurement. 320/390/430px and desktop, light/dark, keyboard disclosure/focus, reduced motion and deterministic interruption states are recorded where executed. Screen-reader and real-phone acceptance remain open; no blanket WCAG2.2AA claim.

Work-in-progress failures: archived-source provenance issue above; geo test fixtures required explicit synthetic test mode rather than an accidental live-area bypass; concurrent health tests were run before their implementation was complete. One initial direct geo-fixture failure log was overwritten; its exact output is not reconstructed. The later full mid-edit failure log is retained. Assertions and production protections were not removed. Final failing checks, if any, must remain release blockers.
