# NOWWW founder actions — gated pilot candidate

Updated: 2026-10-26. This is the **smallest set of account/provider actions** that cannot be completed from code alone. No passwords, tokens, customer data or private keys belong in this document.

## Immediate operational blockers

**1. GitHub Actions is not assigning runners.** Open [candidate CI run 40267344157](https://github.com/perushen/nowww-enterprise/actions/runs/40267344157). Its mobile, web and database jobs failed in about two seconds, before any step ran and with no runner assigned. Check repository/org Actions access and any account billing or usage restriction shown to the owner. If GitHub displays an explicit reason, record its message and resolve that specific restriction. Do not label this a code-test failure.

**2. Merchant catalogue is failing live.** The public homepage and ride page returned HTTP 200, and mobile bootstrap returned HTTP 200 with `configured=true`, but `GET https://nowww.co.za/api/vendors/catalog?take=5` returned HTTP 500 on 2026-10-26. Inspect Vercel function logs and Neon compute/quota for that request. Verify real database accessibility before claiming commerce works. Do not substitute sample products or synthetic payment success.

**3. Production Neon quota — CONFIRMED 26 October.** A read-only `SELECT` was rejected by Neon HTTP 402 with `Your account or project has exceeded the quota`. The production branch metadata still reports ready, but SQL connectivity is blocked by the account/project allowance. Restore compute legitimately through the provider's reset/usage controls or an explicitly approved plan choice. Do not reset the database, buy an upgrade automatically or claim database-backed catalogue/order acceptance until a new read-only query and end-to-end tests pass.

**4. Vercel preview and allowance.** The daily deployment quota rejected a request on 25 October (HTTP 402 `api-deployments-free-per-day`), but Vercel now reports a `READY` **preview** for candidate feature commit `09f47268` on 26 October (`dpl_HKVFRNtRzmEmXnvvL8x941H7LXny`). That does **not** verify protected-browser acceptance, and it is not a production promotion. Test the exact preview, current branch and connected backend after resolving Neon; do not confuse prior quota failure with today's build status.

## Credentials and external service gates

**5. Payments.** Choose and finish verification for the approved South African PSP. Store live/sandbox bindings in the deployment's secret manager, never in chat or GitHub. Validate cards, available Apple Pay/Google Pay methods, webhook signatures, settlement/refunds and reconciliation before real-money pilot acceptance. x402 mainnet remains fail-closed until separately approved and independently tested.

**6. Android.** Produce a genuine pilot APK and physical-device checks through the existing Android workflow once runners work. Verify Android signing and Firebase/Expo push credentials where required; do not assume the JS export covers native GPS or push.

**7. iOS.** Apple Developer access, provisioning, signing and a physical device are required to validate an actual iOS build/TestFlight delivery. The new candidate CI Metro iOS export is a code-bundle gate only, not TestFlight evidence.

## Founder release decision

Approve a paid pilot only when the acceptance checklist in `NOWWW_IMPLEMENTATION_LEDGER.md` has objective supporting evidence. Until then, maintain a private/protected candidate and preserve all irreversible-action safeguards.

## x402-only checkout — 26 October 2026

Founder directed **x402-only new customer checkout** on web, Android/iOS and WhatsApp. Paystack, Stripe and demo must not start new charges. USDC x402 is not a card, Apple Pay, Google Pay or EFT method. Existing PSP histories, signed callbacks and refund reconciliation must remain available for outstanding legacy attempts, without allowing a second payment provider to claim the same booking. Paystack transfers are disabled. Revoke legacy credentials only after existing liabilities are reconciled and independently authorised. Base mainnet remains deliberately fail-closed until wallet/facilitator, compliance, settlement, refunds and production acceptance are complete. Changes are development-only pending tests and release approval.
