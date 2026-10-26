# NOWWW enterprise implementation ledger

> Status: development candidate, **NOT approved for a paid public pilot or production promotion**.
> Updated 2026-10-26. Source: `feat/x402-live-checkout-gated-integration`, PR #59.
> Evidence is scoped. "Implemented" means code exists, not that real users or providers were proven.

## Verification boundaries

| Workstream | Observed state | Release implication |
| --- | --- | --- |
| Web (Next.js) | Customer, merchant, General, administrator and transport routes exist; independent live end-to-end acceptance not run in this session | Not release-certified |
| Android (Expo) | Native screens, permissions, internal APK build workflow and Android Metro gate exist; no fresh signed APK or handset acceptance | Not release-certified |
| iOS (Expo) | Shared React Native screens and iOS config exist; CI candidate now contains an iOS Metro export step, but it has not executed | No signed build or TestFlight acceptance |
| Noah / WhatsApp | WhatsApp checkout copy and welcome refinements committed; **26 isolated regression tests passed**, zero failures | Narrow functional check only; real provider/channel E2E outstanding |
| PostgreSQL | Existing disposable database integration suite and schema migrations located; candidate CI database job did not execute | Transactional acceptance outstanding |
| Card/wallet payments | Provider authorization, webhook, settlement, refunds and reconciliation not independently verified against live services | External release blocker |
| x402 mainnet | Explicitly gated in draft PR #59; wallet/provider/FX/reconciliation acceptance outstanding | Do not enable mainnet |
| Vercel deployment | On 2026-10-26, Vercel reports a `READY` preview for feature commit `09f47268` (`dpl_HKVFRNtRzmEmXnvvL8x941H7LXny`); private preview access and real browser/role acceptance are not verified. Earlier quota HTTP 402 was a prior observation. | Build-level preview exists; not release-certified |
| GitHub Actions | Candidate run [40267344157](https://github.com/perushen/nowww-enterprise/actions/runs/40267344157): three jobs failed before a runner was assigned; no steps executed | CI infrastructure/account restriction or scheduler failure, **not proof of code failure** |
| Production database | Read-only `SELECT` against Neon `nowww` production branch was rejected on 2026-10-26 with HTTP 402: `Your account or project has exceeded the quota`. No SQL executed. | **Confirmed database-compute blocker** for live acceptance |

## Completed and verified on 2026-10-26

1. `cb6dc780`: no longer label unconfirmed merchant listings/indicative meal baskets as ready to pay in WhatsApp; require price review, shorter EN/isiZulu/Afrikaans greetings, truthful SOS wording and less repetitive confirmation copy.
2. `b7d99b1`: additional regression tests for unconfirmed products, indicative meal plans, duplicate notices and concise intro.
3. Independently executed `node --import tsx --test tests/whatsapp-noah.mts tests/whatsapp-welcome-language.mts` against the fetched candidate source and its actual pure domain modules in isolated Vercel sandbox `sbx_ORdLW6xi8Kg9jKBxJWGClSBZvbO8`: **26 pass, 0 fail**. No database, WhatsApp provider, payment or real-user account was connected.
4. `4b21510`: candidate branch is now in the existing GitHub CI push trigger. Added a separate **iOS Metro JavaScript export** alongside Android; this explicitly does not prove native iOS compilation, signing, App Store permissions or physical-device performance.
5. CI run 40267344157 created all three defined jobs; the jobs failed immediately with an empty `steps` array and no runner name. This is a pre-execution blockage, not a failing test assertion.

## Required end-to-end release evidence

- Full `npm test`, both typechecks, lint, Next.js build and Chromium journeys on the current candidate.
- Empty-DB Prisma migration replay **and** non-destructive upgrade-from-base test against disposable loopback Postgres; `npm run test:integration`, including `tests/integration/ride-journey-acceptance.mts`.
- Native Android bundle, signed pilot APK and physical Android device acceptance.
- Native iOS JavaScript bundle, a provisioned iOS build and physical iPhone / TestFlight acceptance.
- Real WhatsApp webhook, deduplication, authentication, supported interactive features, payment confirmation and recovery.
- Provider-verified payment, refunds and accounting reconciliation, with explicit owner consent for real-money acceptance.
- Protected web preview, browser E2E, monitoring, rollback and post-deployment smoke evidence.

## Gates (fail closed)

No migration to production, wallet settlement, customer charge, public pilot-ready claim or live production promotion until applicable independent checks pass. Never infer production readiness from a valid syntax export, passing isolated unit tests or a Vercel READY build.

## Independent incremental verification — 26 October 2026 (isiZulu ride intent)

- Changes isolated on branch `fix/noah-isizulu-ride-intents-20261026`, based on PR #59 head `09f47268`; this is **not** a production deployment.
- The ride-intent parser now recognises the natural isiZulu directional forms `eya`, `iya` and origin `esuka`, retaining the user's original place spelling for review. Existing English and Afrikaans branches remain intact. This only prefills an unconfirmed journey: no driver, fare, location verification or charge is implied.
- Source-equivalent standalone Node 22 type-stripping run of the ride-intent regression cases: **6 test cases passed, 0 failed**. This did not execute the repository's full `tsx` test runner, CI, database, browser or native build; all remain release gates.
- Read-only Neon production query refused at provider quota HTTP 402; do not retry migrations or make live operational claims until legitimately restored.
- Vercel now reports a READY preview for the prior development feature commit `09f47268`, distinct from this incremental branch; authenticated UI and end-to-end flows remain unverified.

## WhatsApp route-planning increment (26 October 2026)

- Draft PR #60 now also preserves text-only WhatsApp ride pickup/destination across bounded follow-ups. The reply is localized for direct isiZulu/Afrikaans requests while preserving the original place text for later user verification.
- Drafts do **not** geocode, quote fares, dispatch Generals, book rides, charge accounts or imply actual availability. Secure web review is explicitly required until authenticated WhatsApp signed-quote/transport acceptance exists.
- Isolated Node 24 TypeScript-strip suite runs on copied exact pure modules with import paths adapted for the standalone runner. Prior to localization, **18/18** ride-parser and WhatsApp ride-draft tests passed; the localized changes require another execution and full CI remains blocked. This is **not** a full WhatsApp webhook/provider test.

## Founder payment cutover — x402 only (26 October 2026)

This **draft branch only** disables NEW Paystack, Stripe and demo customer checkout initiation through the shared checkout route and web/native/WhatsApp entrypoints. The Paystack new-charge constructor refuses all calls, and outgoing Paystack transfer configuration is always off. Current x402 testnet is available only for valid explicitly configured test orders; mainnet remains deliberately **not ready** even when environment flags are supplied. There is no proven live card, Apple Pay, Google Pay or USDC-to-ZAR merchant payout route.

Historical Paystack and Stripe transaction ownership, signed webhooks, refunds, reconciliation, ledger evidence and migration history are preserved until any obligations are independently reconciled. Ownership cannot silently move to x402. The user should see an unavailability/reconciliation message rather than an invented success or alternate payment rail.

**Scoped verified evidence:** 8/8 focused pure x402-only policy and URL regression tests passed in isolated Vercel sandbox `sbx_QyjqeapyprTF7ph2Y7BJQnhQOYKK` with Node 24 and controlled source-import adjustments. **Unverified:** full TypeScript build, lint, full unit suite (legacy payment/payout test fixtures are still being reconciled with retirement), actual database integration, genuine provider callbacks, native signing/device journeys, real x402 settlement and refund, production promotion. Intermediate Vercel previews failed TypeScript checks before the last corrections; attempting a fresh final preview returned 402 daily deployment quota. Neon production SQL also returned 402 quota. Release decision remains **NO-GO**.
