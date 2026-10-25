# NOWWW x402 Mainnet — Candidate status (25 October 2026)

## Executive release decision
**NO-GO for production charging.** This document records verified source and platform evidence. No wallet signature, real-money transfer, real facilitator account authorisation, full production-equivalent build or end-to-end settlement acceptance is claimed. This development branch is separate from production. The mainnet readiness module deliberately returns `ready: false` even if all flags were set.

## Exact development references
- Private repository: `perushen/nowww-enterprise`
- Draft PR: https://github.com/perushen/nowww-enterprise/pull/59 (builds on PR #58)
- Base USDC native contract: `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`, CAIP-2 `eip155:8453`
- Previous Vercel preview `dpl_9qTwjDPU9oHi7T7NBca1BXVCBLHa` on commit `86780bee`: **ERROR**; Next.js compilation succeeded but TypeScript rejected a malformed facilitator unit test lacking required `PaymentRequirements.extra`. The test fixture has since been corrected in a later commit.
- New Vercel deployment request returned HTTP **402**, `api-deployments-free-per-day`, daily deployment quota exceeded (>100). No passing candidate build on the latest branch.
- GitHub workflow `x402 Mainnet Candidate Checks` was inspected with the signed-in GitHub browser and fails **before jobs start**: GitHub billing/spending limit. Thus no CI tests have been executed for this branch.


## Executed isolated validation (25 October 2026)
These checks **actually ran** through Vercel's disposable Sandbox environment, separate from NOWWW production:
- Core x402 tests **26/26 PASS** after fixing canonical zero and missing-RPC classification.
- Expanded x402 + merchant payout test selection **33/33 PASS** (Node 24 sandbox; actual selected repository source, not mocked assistant arithmetic; test clients explicitly stubbed where intended).
- Prisma **7.8.0 generated a client successfully** for the actual repository schema.
- Core x402 module TypeScript `tsc --noEmit` **PASS**, using an isolated include list. **This is not the full Next.js TypeScript build.**
- Disposable PostgreSQL **18.6:** full repository `prisma migrate deploy` **PASS** after identifying an actual migration order bug: fiat coverage was created before its referenced mainnet intent. The draft migration was renamed to `20261025_x402_mainnet_treasury_fiat_coverage`, after intent lifecycle.
- Disposable SQL smoke test `tests/integration/x402-mainnet-postgres-smoke.sql` **PASS** against migrated database, with transaction **ROLLBACK**. Verified RLS is enabled, event updates denied, unproved SETTLED rejected, incorrect charge/credit sum rejected, same-person funding approval rejected, valid second approval accepted, immutable funding evidence enforced and revocation cannot be undone.
- These are **isolated candidate tests only**. GitHub Actions is still unable to schedule jobs due to account billing; Vercel new deployment API still limited by daily quota. Full Next.js build, real merchant/driver transactional E2E, refund and production provider reconciliation remain unverified.
- No actual USDC payment, chain settlement, fiat funding, merchant disbursement, refund or wallet ownership signature occurred during these tests.

## Architecture, safety and accounting now implemented in draft
1. Live x402 v2 `upfront` client uses locally validated EIP-3009 signature and a single facilitator `/settle` attempt; follows x402 spec by *not* invoking `/verify` in the upfront settlement flow.
2. Missing facilitator tx-hash recovery scans only the original saved payer/nonce's Circle USDC `AuthorizationUsed` events, on a bounded Base block range, and independently checks the exact paired transfer and 12 confirmations. Never repeats `/settle` or obtains another signature.
3. Independent USDC/ZAR quote with live timestamp, depeg check and a limited signing window; no client-controlled exchange-rate data. This is an indicative rate with NOWWW assuming price risk, **not** evidence of forex execution.
4. Durable intent+provider-event+booking-locked ZAR ledger posting, customer charge, merchant goods obligation and held transport fee; driver earnings on completion. Each payment belongs to a frozen provider and nonce; missing/mismatched receipts cannot mark PAID.
5. In real mainnet USDC, merchant/driver balances are *owed* but held from *ready to pay* unless a separate funded ZAR coverage record exists. Covers full original charged cents, is immutable, needs evidence digest and distinct second reviewer; approvals may be irrevocably revoked with audit. No crypto-to-ZAR conversion, fiat bank payout or USDC refund occurs automatically.
6. Admin-only payment reconciliation and fiat-coverage API, plus mobile-friendly admin treasury review page; legacy branding/UI untouched beyond financial labels and link.
7. Mainnet remains fail closed in preview and production pending live verification and legal/account approvals.

## External verifications still required
- **Deployment/testing**: recover GitHub Actions billing and Vercel team rate limit; run TypeScript build, lint, all x402 and payout tests, actual Postgres additive migration and transaction/concurrency/RLS tests.
- **Treasury wallet control**: NOWWW authorised representative signs one bounded human-readable nonce challenge in its own EOA wallet; the private key/recovery phrase must never be disclosed.
- **Facilitator onboarding**: select an eligible provider, accept applicable terms, confirm Base x402 v2 exact EIP-3009, authenticate requests, verify production agreement and failure policies. Public `/supported` at `https://x402.primer.systems/supported` and `https://facilitator.xpay.sh/supported` advertised Base mainnet x402 v2 exact in a read-only check on 25 October 2026. This does NOT constitute commercial or operational approval.
- **South Africa funds flow/legal advice**: receiving stablecoins in NOWWW's own wallet for purchases and later paying third-party merchants may be a regulated payment/crypto-asset-service activity. Obtain qualified classification of CASP/FSP, FIC/Travel Rule, SARS CARF, taxation, exchange controls, POPIA and merchant contractual structure. Relevant sources: https://www.fsca.co.za/New-Financial-Service-Provider/ ; https://www.sars.gov.za/businesses-and-employers/third-party-data/crypto-asset-reporting-framework-carf/ ; https://www.ifwg.co.za/Lists/FrequentlyAskedQuestions/DispForm.aspx?ContentTypeId=0x01006F3B3E40830E4E40B1D057AB6B6509CE&ID=21
- **Refunds/FX/ZAR liquidity**: agree treasury conversion or prefunded payout model, cash-reserve and depeg policy, refunds and dispute deadlines, bank/offramp evidence and two-person settlement approval. API records attestations but cannot verify a bank balance by itself.
- **Capped live-money canary**: explicit owner consent after green tests, verified wallet signature, production network and facilitator; exactly one low-value transfer, prove canonical confirmation, ledger net zero, uniqueness on retry, merchant obligation and cancellation/refund. Record tx hash and private audit evidence; do not disclose secrets.
- **Production release**: independent review and approved removal of the deliberately permanent readiness blocker; controlled migration/release/rollback and production smoke test.

## Product roadmap after payment acceptance
Preserve exact NOWWW branding and copy. Continue the mobile-first paid-pilot critical path: customer catalogue/cart/checkout; Noah zero UI on WhatsApp (no silent orders); merchant fulfilment and substitution; General dispatch/ride/POD; admin exception handling; acceptance video with one real merchant pilot. Do not represent merchant prospects as signed accounts or test orders as commercial transactions.
