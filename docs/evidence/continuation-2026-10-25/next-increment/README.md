# Durable confirmation recovery — 25 October 2026

**Verified application commit:** `670127ea1dd00b77a4fedc5f331e0bcb4f592048`. [All three CI jobs passed](https://github.com/perushen/nowww-enterprise/actions/runs/40175844033). [Exact-source hosted preview verification](release/README.md) passed43 migration checksums, private recovery tables/guards and actual serverless HTTP/db connectivity. Authenticated role/device/payment acceptance remains outstanding.

Source base `91449778d5d574558f64f4378b0da6ff2bc17392`, branch `codex/paid-pilot-experience`; [manifest](source-manifest.json) binds1004 source/configuration inputs. Final local build: `rjZl5XN6uDBh1O3-eM29z`. Exact pushed deployment/CI evidence is recorded under `release/` when observed, separately from this local acceptance.

Customers can explicitly request review of an interrupted ride/parcel confirmation. An identifiable operator reviews the original under the booking transaction lock. Existing bookings are returned unchanged; an uncreated original gets an owner-bound, immutable audited fence. The customer checks the result before requesting and explicitly approving a new fare. Review never creates a payment or automatically retries a trip.

All web/native confirmation clients now retain their saved reference after server rejections, including401/403/409. The actual PostgreSQL expiry-race reproduction explains why a rejected retry cannot prove the original was never created. Catalogue recovery still has no definitive no-creation workflow.

## Schema agreement correction after initial push

Initial commit `a5b8d5f8b3161668c52f1dc5412d0d07121f2086` failed CI schema agreement: Prisma expected a different foreign-key constraint name. An explicit relation `map` now matches the unchanged migration42 constraint. Local `prisma migrate diff --exit-code` returns0 with no difference. The original acceptance manifest is retained as `source-manifest-a5b8d5f.json`; the current manifest records this schema-only correction. This was a missed local check, not a runtime transaction failure; the published migrations were preserved. See [correction evidence](migration43/schema-agreement.json).

## Fresh verification

| Check | Result | Evidence boundary |
| --- | --- | --- |
| Unit |2020 passed,0 failed/skipped|Current local suite|
| PostgreSQL integration |229 passed,0 failed/skipped|Actual isolated PostgreSQL;24 independent recovery cases included|
| Web component/browser groups |63 passed (20 transport,22 operator,21 catalogue)|Actual components; controlled HTTP/identity; dark/light; operator390/1280|
| Native component/browser groups |122 passed (64 ride,58 Noah)|Browser adapters, not an installed handset|
| Types/build/lint |Pass; lint0 errors/1 existing warning|Final production-mode build; native types|
| Migration/restore |43 canonical migrations and restored guards verified|Disposable local PostgreSQL; synthetic audited fence|
| Compiled HTTP |5 passed; database up; private endpoints401|Actual local Next server, no HTTP mocks|

[Structured results and log hashes](verification-summary.json) · [Independent QA](recovery-qa/final-review.json) · [Restore](migration43/README.md) · [Light/dark previews](../../../previews/confirmation-recovery-2026-10-25/README.md).

## Findings resolved during review

- Real expiry/retry race reproduced; all rejection-based marker clearing removed.
- Audit/closed-reference SQL update/delete guards added in42; corrupt or contradictory audit fails closed.
- Independent review caught old-binary fence bypass. Migration43 protects Booking INSERT and identity-changing UPDATE under the same lock, regardless of type. Both actual competing lock orders passed.
- Build caught a test header-union typing error and an invalid ORDER enum fixture. The latter could reject before reaching the SQL guard; it now uses valid GROCERY and explicitly asserts SQLSTATE23514 and the exact guard message. Full229 PostgreSQL tests and final build were rerun afterward. Initial failures retained.
- One browser run was interrupted by rebuilding its shared static assets. Final22 operator and20 customer runs passed on the completed final build; the interruption note is retained.

## Release limits and next actions

Apply42 and43 before enabling recovery review. Retain tables, decisions and all guards during rollback; prefer a compatible forward fix. A table owner can deliberately disable/truncate guards, so ordinary-write invariants are not a privileged-admin security boundary. No production migration/publication, payment transfer or financial worker execution occurred. Original worktree163 dirty paths were preserved.

Payfast remains founder-reported pending; Peach blocked. Base Sepolia test USDC remains the selected test arrangement; no funded settlement/receiver ownership/paid pilot demonstration is established. Existing staged source9144977 HTTP evidence under `staging/` is historical, not validation of this new code.

Hosted authenticated acceptance still requires publication of the saved staging-host network change and resolution of the previously rejected persistent Chrome CA trust operation with explicit authorization. No TLS bypass or persistent trust change was made. Phones, push/chat/background recovery, approved pilot participants/policies and operational demonstration remain open. Independent engineering still includes catalogue definitive closure and native GPS-denied manual-address fares.
