# Test payments and native recovery — current review packet

25 October 2026 SAST. Code commit **`5e1e418865de45b2e72da4dc86dd1b55cff4af05`**, branch `codex/paid-pilot-experience`, base `2723c3888c290746b60a2bbc4cf7dff06553800d`. The accompanying documentation commit does not change these application inputs. [Machine-readable verification](verification-summary.json) records commands, exact counts, artifacts and limits.

The published cloud environment reconnected successfully. The review checkout was initially clean; the original `e855dd6` checkout retains its 163 dirty paths. No reset, cleanup, overlapping PR merge or production publication occurred.

## Working implementation and evidence

| Increment | Evidence |
| --- | --- |
| Explicit owner-scoped x402 test-USDC review, nonce/amount/recipient/rate snapshots, actual EIP-712 validation, one claim/settlement, durable receipt and atomic ledger/outbox | [Independent API/PostgreSQL review](independent-x402-review.md), [15-case history](independent-x402-verification.json), [official research](../x402/official-research.md) |
| Production/non-test denial, provider ownership, payout exclusion, cancelled-credit snapshot, pending hash/UNKNOWN/no transfer replay, refund review | Same independent actual-route/database checks; controlled facilitator transport only |
| Native original ride confirmation recovery | [Ride evidence](native-ride/README.md): 40 controlled browser groups and native storage unit seams |
| Native private tracking, merchant collection verification and truthful refund copy | [Tracking evidence](native-tracking/README.md): 30 controlled groups; initial privacy reproduction retained |
| Native checkout account/focus isolation, original-provider recovery, redirect validation and integer credit/due review | [Checkout evidence](native-checkout/README.md): 52 controlled groups; initial 20/24 failures retained |
| Internal Android preparation preserves copied sibling libraries and excludes private material | [Packaging evidence](native-packaging/README.md): four unit cases, actual offline Expo Android export, copied-module runtime probe and unchanged original source |
| Wallet expiry, lost proof reply, storage failure, theme/layout, web refund truth and older checkout/recipe paths | [Independent UI closure](independent-ui-review.md); [68 web browser groups](verification-summary.json); [review previews](../../previews/continuation-2026-10-25/README.md) |

## Current checks

The strict staging connection repair has [independent review](strict-tls-independent-review.md), 13 targeted tests and a [982-input committed source manifest](strict-tls-source.json). The first PostgreSQL launch omitted its explicit opt-in and all 31 files refused before database access; the corrected command passed all 205 tests. The failed launch is retained in [this log](logs/strict-tls-full-integration.log). Earlier 2,000-test/959-input records below describe the preceding application increment.

- **2,013 unit tests passed**, zero failed/skipped. [Full log](logs/strict-tls-full-unit.log).
- **205 PostgreSQL integration tests passed**, zero failed/skipped. [Full log](logs/strict-tls-integration-correct-target.log). Target: newly owned loopback `nowww_web_20261029`, schema 41.
- **68 web + 122 native source browser groups passed**. These are groups/scenarios, not an assertion count or a readiness percentage.
- Production-mode Next build **`Y0J9vb6Xk6ZDB6pjUBfnv`** passed. [Build log](logs/strict-tls-build.log). Web/mobile type checks passed. ESLint passed with one pre-existing warning; [log](logs/strict-tls-lint.log).
- Fresh schema 41 replay and 40→41 application/schema diff passed. A **real dump/restore passed ten checks** with an actual prepared unsigned test attempt, preserved terms/ownership/audit/RLS/eight checks/five unique indexes. [Restore log](logs/restore-41-final.log). No provider or wallet was called by that drill.
- [Eight independent current-build compiled local smoke checks](strict-tls-compiled-smoke-independent.json) passed: health/database up, served build ID, compiled page fallback, spoofed private endpoint rejection. Raw HTTP does not establish browser hydration or hosted authenticated roles. [Earlier four-check evidence](compiled-smoke.json) remains historical.
- [959-input earlier source manifest](candidate-source-final.json) matched the preceding application increment after verification. It was captured during the final unit run, not before its start. The earlier 957-input window changed only the web browser verification fixture; packaging helper/tests were added later. No blanket immutable-earlier-window claim is made.

## Actual external integration boundary

The founder supplied a public receiving address and explicitly selected **Base Sepolia test USDC**. That configuration is retained outside Git; address ownership has not been established. The [actual facilitator verification](actual-facilitator-verification.json) used a newly generated **unfunded ephemeral test signer**, validated its real signature locally, and called the official facilitator `/verify`. The real test contract rejected insufficient test balance. This is useful negative-path integration evidence, not a successful transfer or a balance observation of the founder's receiving account. `/settle` was never called; no private key was retained.

An authentic funded test-wallet payment and user/device approval remain unverified. The test conversion is explicitly synthetic, not live FX. Mainnet is unsupported and disabled. Payfast remains founder-reported **pending**; Peach remains blocked. Existing Stripe/Paystack obligations are preserved.

Vercel and Supabase management reads succeeded with existing bindings. Direct Python Expo GraphQL returned403, but installed official Expo CLI identity subsequently succeeded; the earlier403 does not establish a bad token. Existing Free staging was resumed without plan/compute/add-on changes. The subsequent isolated deployment applied all41 canonical Prisma and Supabase001–005 migrations, verified checksums/private access and returned actual serverless db=up. No synthetic accounts or merchant fixtures were created. [Fresh production observation](production-health-observation.json) and [baseline review](baseline-review.md) distinguish stale receipts, current skipped jobs and dated token-mismatch failures. No worker/financial recovery was invoked.

## Failures retained and corrected

- Initial inherited-auth unit run: 1,932 pass / 43 fail; isolated rerun 1,975/1,975. The test runner now excludes three hosted public-auth values only from its child, matching CI. Application auth and assertions were preserved.
- Native tracking privacy reproduction, checkout account/handoff failures and test-fixture corrections are retained in each native packet.
- Independent review caught non-test booking eligibility, production finalization, receipt rollback and refund truth gaps; [review/closure](independent-ui-review.md) records fixes and exact test boundaries.
- Initial root restore verifier expected seven constraints; inspection showed one FK plus eight checks. The assertion was corrected to the stricter exact count nine. [Original failure](logs/restore-41.log) is preserved.
- Old flat Android copy failed with `/tmp/lib` absent. The first unused-global probe was inconclusive, not proof of source borrowing; a stronger copied-runtime branch/source-map probe passed. [Packaging history](native-packaging/README.md).

**Development review candidate only. Full paid-pilot/enterprise readiness is not established.** [Remaining engineering and external acceptance](../../ENTERPRISE_GAP_REGISTER.md), [founder actions](../../FOUNDER_ACTIONS.md), [x402 configuration/recovery](../../X402_TESTNET_RUNBOOK.md) and [rollback dependencies](../../RELEASE_AND_ROLLBACK.md) remain explicit. No full operational video, physical trip/handover, mainnet charge, token return, bank payout or production release is claimed.

## Isolated hosted continuation

Source `5e1e418` passed the real strict-TLS preflight and canonical deployment of all 41 Prisma migrations. Read-only remote verification found exact migration name/checksum correspondence, 43 app tables, correct restricted-role ownership and no anon/authenticated direct application-table privileges. [Staging evidence](staging-release/README.md) preserves the initial TLS failure, the pinned publisher CA repair and the actual hosted results. Preview readiness and authenticated-role/device/provider acceptance are separate checks.

Actual serverless verification then returned health200/dbup, branded home/grocery200 and app-level admin401. Both temporary alias-only access entries were revoked; protection and app auth remain enforced. [Runtime evidence](staging-release/temporary-preview-runtime-smoke.json). Readiness remained BLOCKED, and this is not hosted signed-in, wallet, push or physical-journey acceptance.

[Exact application-commit GitHub CI40149161397](https://github.com/perushen/nowww-enterprise/actions/runs/40149161397) completed SUCCESS for `5e1e418865de45b2e72da4dc86dd1b55cff4af05`: web/build/browser, database/invariants and mobile jobs all passed. Production main was independently rechecked as `d83a013ee21f0e2354f6c9cba1acfd394172a3a3` and unchanged. A later evidence-only head is not substituted for this exact source check.

Fresh stage-only quote and worker signing secrets were subsequently saved as sensitive bindings for this preview branch only (14 owned branch bindings total). They await the next Git-triggered deployment; the recorded runtime response predates them. No worker was invoked, provider credential invented or financial/service flag enabled. [Safe metadata](staging-release/stage-signing-secret-bindings.json).

[Independent final release-packet review](release-integration-review.md): GREEN for the bounded development/staging packet after correcting stale counts/state descriptions. All982 source files match the tested commit; full paid-pilot readiness remains BLOCKED.

Raw `.log` artifacts remain byte-for-byte tool output for hash verification. The staged whole-packet whitespace check reported terminal carriage returns/trailing spaces/blank lines in those logs; source and Markdown/JSON checks excluding only raw logs pass. No whole-evidence whitespace pass is claimed or raw test result altered.
