# Paid-pilot test report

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
