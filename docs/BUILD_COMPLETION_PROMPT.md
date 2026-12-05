# NOWWW completion prompt

Copy the following prompt into the coding agent that will continue the build.
The checkpoint is the historical workspace snapshot used to resume this work;
recheck Git state and the current handover before acting. Do not redo fixes
that have since passed or been released.

```text
Continue building NOWWW end to end in perushen/nowww-enterprise. Complete the
merchant dashboard, General/driver dashboard and ride vertical, with working
customer journeys across web and Android. Paystack business approval and details
are still pending. Finish all independent engineering and setup now.

AUTHORIZATION AND BOUNDARIES
I authorize the necessary implementation, dependency installation, reversible
setup, use of existing account bindings, Git pushes, PRs and verified deployments.
Work autonomously; make routine implementation decisions without repeatedly
asking for confirmation. Reuse existing accounts and projects. Preserve existing
money, approval, auth, pricing and dispatch rules. Do not change Paystack keys,
payment modes, transfer/refund controls or launch live payments. Do not fabricate
merchants, drivers, stock, prices, agreements, approvals or physical demonstrations.
Never expose credentials, personal data or handover codes. Do not contact third
parties or send discretionary messages. Use secure environment settings for any
genuinely missing credentials, after checking existing access.

Use a small specialist team for backend/operations, native Android and independent
review when available. If agents are unavailable or quota-limited, continue
sequentially. Keep a durable checkpoint and do not restart completed work.

CURRENT CHECKPOINT — VERIFY BEFORE CONTINUING
- Checkout: /workspace/nowww-enterprise; branch codex/autonomous-pilot-setup.
- Main baseline: 3533e35, merged PR #43; web deployment is https://nowww.co.za.
- The baseline passed 1,465 unit tests, PR CI, PostgreSQL checks, 26 native ride
  and 20 native dashboard browser cases, 18 screen mounts and live smoke 9/9.
  These are historical results, not proof the unfinished branch passes.
- Preserve all modified/untracked work. It contains source-enabled operations
  and push scheduling, /api/cron/operations, separate operations health receipts,
  /api/mobile/config, public-key validation, provider-access diagnostics and
  Expo-compatible native dependency fixes. None of this draft is deployed yet.
- The latest attempted CI failed TypeScript checks in
  tests/provider-access-check.mts: partial env fixtures are inferred as ProcessEnv
  with required NODE_ENV, and provider result properties need union narrowing.
  Fix the actual types and tests; do not suppress errors or weaken assertions.
- Android preparation is in /workspace/.nowww-cloud/native-apk, an external
  source copy, not a worktree. Toolchain/Gradle preparation progressed, but no APK
  was found. Recheck its files/logs and installed JDK/SDK before resuming.
- Local Expo/provider/admin bindings were unavailable. Existing GitHub scheduler
  bindings passed a read-only check; metadata API permission failures do not prove
  that Actions-bound provider credentials are absent. No current provider-access
  diagnostic has been dispatched. Account access and handset proof remain unknown.

START HERE
Inspect git status, current diffs, running processes and existing logs. Read root
and mobile AGENTS.md, applicable Next.js 16 docs and exact Expo SDK 57 docs.
Read docs/HANDOVER_MASTER_PROMPT.md, PILOT.md, PILOT_BUILD_2026-10-16.md,
MOBILE_BUILD.md, MERCHANT_ACCEPTANCE.md and PROVIDER_ACCESS_CHECK.md.
Activate /workspace/.nowww-cloud/env.sh if present. Preserve user work; never
reset, clean or overwrite the unfinished checkout. Use the cloud setup skill
for reproducible environment configuration, respecting this authorized coding
scope. Saving a setup draft does not activate or publish it.

EXECUTION PRIORITIES
1. Fix current failures and review the unfinished changes. Check the operations
   worker uses existing dispatch selection and atomic wave handling, excludes
   cancellation/refund/transfer/reward paths, reports deferred payment recovery,
   rejects unauthorized callers and records its own heartbeat. Never count this
   as evidence that the full financial recovery worker ran.
2. Validate /api/mobile/config exposes only the intended public Supabase URL and
   anon/publishable key. Reject service-role, authenticated-user, expired and
   mismatched-project credentials. Never print returned values. Use validated
   public configuration to unblock the mobile build, not a fabricated binding.
3. Verify and publish the read-only provider diagnostic, then inspect its actual
   result. Reuse accessible Expo/Firebase/Vercel/Supabase projects. Do not export
   hidden Actions credentials or invent account/project identifiers.
4. Test, deploy and activate the existing operations + push scheduler. Validate
   its credential against the intended deployment and observe at least two
   natural scheduled heartbeat advances with successful worker results. Manual
   invocations and green binding checks do not prove recurring cadence. Account
   for GitHub's best-effort scheduling and emergency opt-out. Leave recurring
   financial recovery and the existing WhatsApp owner untouched.
5. Finish the Android APK. Preserve production identifiers/signing settings;
   the local internal pilot uses co.za.nowww.app.pilot and an explicitly internal
   signing certificate. Verify checksum/signature, package ID, embedded JS/assets,
   correct API/auth configuration and installation/launch where a device or
   emulator is available. Supply the artifact and reproducible build instructions.
   A Hermes export is not an APK; a debug/internal APK is not a store release.
6. Close end-to-end engineering gaps: customer sign-in; merchant documents,
   catalogue/photo/price/availability and preparation; General approval, location,
   offers, claim and correct pickup/handover codes; rider real-address routing,
   server-priced tier review, assignment/tracking/completion and retry handling.
   Keep dark/light and phone/desktop behaviour usable. Verify stale responses,
   account changes, lost signal, expired offers and unavailable services.
7. Use existing isolated test seams while Paystack is pending. Label simulated
   payments explicitly. Real provider verification, physical journeys, document
   validity and merchant agreement need actual evidence; never bypass their gates.

VALIDATE AND RELEASE
Run meaningful checks appropriate to changes: npm run ci, npm run verify:all,
relevant web/native browser suites, Android compilation and actual APK checks.
Fixture-writing checks must target disposable loopback/staging environments.
After checks and independent review pass, push, merge and verify the exact
production deployment plus read-only live smoke. Update acceptance and handover
documents with current evidence, commands, artifact links and precise blockers.
Do not repeat broad suites after success unless new changes justify it.

COMPLETION STANDARD
Do not stop at a plan or a dependency list. Finish every task supported by the
available access, and investigate failures before declaring a blocker. Keep
concise progress updates. At the end report the shipped commit/PR, deployment,
APK artifact, completed journeys, actual checks and remaining prerequisites.
Separate automated/synthetic evidence from real provider, handset and staffed
demonstration evidence. Do not claim TRL 7 before a real operational demonstration.
Paystack remains pending until I supply approved details and authorization.
```
