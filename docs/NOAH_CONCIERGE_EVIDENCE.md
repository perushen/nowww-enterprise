# Noah concierge review bundle

[Draft PR #50](https://github.com/perushen/nowww-enterprise/pull/50) contains application commit **`c512b1d92d4e8c88c6d878f9f68b1a08836ef44e`**, based on main `e23c6f0ef97fe3572916d4be5d4c857da5e3122b`. Subsequent evidence and test-harness commits leave application files unchanged. The separate enterprise worktree remains preserved at `e855dd6d`; none of its unfinished rides/deliveries changes were merged.

Noah now routes fresh-information requests through an explicit research capability, asks for a missing area, keeps unknown branch hours separate from ordering eligibility, and preserves recipe edits and constraints. Server-written transaction prose, the existing authorized order tools, signed quote review, persistent recovery references and account boundaries prevent model text or an ambiguous timeout from authorizing another order.

## Verified evidence

| Check | Actual result | Evidence |
| --- | --- | --- |
| Full CI | Both typechecks, lint, **1,687/1,687 tests**, zero failures/skips, production build passed | [Release record](evidence/noah/release.json) |
| Source identity | All **979 tracked files unchanged** through CI | [Complete source manifest](evidence/noah/source.json) |
| Fixed controlled evaluation | **112/112**, including **40/40 defined blocking cases**; baseline 51/112 | [Raw candidate results](evidence/noah/candidate-evaluation.json), [method and limits](NOAH_CONCIERGE_EVALUATION.md) |
| Web conversation | **14/14**, production Next build, light/dark, 390/1280 px | [Report](evidence/noah/web-conversation.json) |
| Web account and recovery | **13/13**, including reload, owner isolation, ambiguous responses and storage failures | [Report](evidence/noah/web-account-recovery.json) |
| Actual rendered data path | **2/2**, browser → real Next handler → real PostgreSQL, synthetic proposal branch; fixtures cleaned | [Report and HTTP exchanges](evidence/noah/web-real-data-path.json) |
| PostgreSQL | **3/3** on a fresh isolated database with 33 existing migrations. One scenario: 12 concurrent confirmations of one verified signed quote return one booking and one immutable 5,998-cent snapshot, still unpaid | [Report](evidence/noah/database.json) |
| Native components | **50/50** RN-web browser cases and **2/2** real loopback HTTP parser contracts | [Report](evidence/noah/native-browser.json) |
| Android production export | Installed Expo 57 compiled 1,485 modules to a 4,220,200-byte Hermes bundle | [Export command, hashes and limits](evidence/noah/android-export.json) |

These counts are separate checks with overlapping coverage; they must not be added into a single accuracy claim. Controlled evaluation p95 was 9.04 ms against its declared 100 ms target. Real-provider latency and cost remain unmeasured. The Android export is JavaScript/assets, not a signed APK or handset run.

## Broader workflow follow-up

GitHub exposed a compatibility gap in the existing native ride browser fixture: the shared API now imports `ApiError` and a session token accessor, which the older fixture did not export/intercept. Commit `093a3c6` aligns that existing synthetic boundary; application code and all assertions remain unchanged. The rerun passes **26/26** native ride checks. Deliberately removing the initialization deadline still causes exactly the two intended failures, with the other 24 cases passing. Existing onboarding **6/6**, storefront **8/8** and pilot **17/17** checks also pass against the frozen production build. See [separate regression evidence](evidence/noah/legacy-regression.json).

The branch preview was automatically deployed by the existing Vercel integration. Direct hosted access from this workspace is blocked by the network proxy (CONNECT HTTP 403), so deployment status is not being claimed as hosted UI acceptance. The captured previews and actual local Next/PostgreSQL journeys remain the reviewed evidence.

## Preview

The approved typography, palette, logo and storefronts are preserved. These are captured from the verified production build. Synthetic listings and API/session fixtures are visibly identified; they do not establish live merchant hours or availability.

[Desktop, light](previews/noah/desktop-light.png) · [Mobile, light](previews/noah/mobile-light.png) · [Mobile, dark](previews/noah/mobile-dark.png) · [Native component, dark](previews/noah/native-dark.png)

![Mobile Noah workspace in dark theme, with synthetic research cards](previews/noah/mobile-dark.png)

The demonstrated failed request also ran through the actual rendered UI and persisted database path, without an intercepted assistant answer. With no published branch hours in the schema and public research disabled, it truthfully shows **Hours unknown** and **Pilot proposal; ordering is unavailable**, with a working merchant listing link.

[Actual data path, light](previews/noah/actual-data-light.png) · [Actual data path, dark](previews/noah/actual-data-dark.png)

## Remaining release gates

- Verify existing Vertex/Search model access and current official attribution/display requirements, approve spend, then run a sourced canary. All three research approval flags remain off. No model, credential or payment-provider substitution occurred.
- Obtain actual branch-specific hours and merchant fulfilment evidence. Current Vendor records have no hours field; tested schedules were explicit server-side fixtures.
- Complete hosted Supabase role/memory acceptance, physical Android/iOS lifecycle and keystore tests, native-language/voice review and official WhatsApp acceptance. Provider payment and settlement tests remain separate, with Paystack details still pending.
- Conversation state is bounded to 24 user turns; it is not a durable autonomous task ledger. Replies are complete validated JSON, without token streaming. Native has no parcel screen or direct research-to-merchant action in this candidate; supported conventional browsing/web workflows remain available.
- A read-only production health check at **2026-10-16T05:11:13.725Z** returned HTTP 200 and database up, but readiness **BLOCKED**: recovery sweep 161 minutes stale and no proven Paystack webhook. It also reported no recent push heartbeat and one failed WhatsApp reply. This check neither repaired workers nor invoked financial recovery. Verify the existing scheduler authentication/bindings and naturally advancing heartbeats through authorized hosted operations before any pilot release.

The exact next release action is to review this preview, complete those hosted acceptance gates and record the founder's applicable publication decision using the [release and rollback procedure](NOAH_CONCIERGE_RELEASE.md). Production has not been published or merged by this task.
