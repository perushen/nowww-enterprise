# NOWWW — production x402 checkout activation (26 October 2026)

**Objective:** Allow a real authenticated customer to pay once, in USDC on Base mainnet, for an eligible NOWWW order, then confirm the matching transfer independently before the merchant or General receives dispatch/fulfilment instructions.

**Current release status: BLOCKED — no public charges.** The existing settlement service is NOT production accepted. The documented controls are a sequence of verifiable gates, not an invitation to flip flags.

## 1. Public business receiver and proof of control
- Choose a **NOWWW-controlled, business-authorised Base (chain 8453) USDC treasury address**. Never use a developer's personal wallet without a written business mandate.
- Set the **public address** in `NOWWW_X402_MAINNET_PAY_TO` for the correct production project once the custodian and beneficiary have approved it. Do not provide a private key, seed phrase or spending approval to the app.
- Generate a fresh `WalletOwnershipChallenge` message using `ownershipChallengeMessage()` with NOWWW origin, exact address, random nonce, issued-at and future expiry. Sign **only the no-funds-movement message** with the business wallet; verify it with `verifyTreasuryWalletControl()`.
- Only after independent authority review store the challenge and signature in restricted `NOWWW_X402_MAINNET_WALLET_CHALLENGE` and `NOWWW_X402_MAINNET_WALLET_SIGNATURE`; reviewer approval is separate from key control. Rotate expired proof. Signing this is NOT signing a customer payment.

## 2. Mainnet facilitator
- Provision an approved production account with an x402 v2 `exact` facilitator that explicitly supports Base mainnet `eip155:8453` and native USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`.
- Set `NOWWW_X402_MAINNET_FACILITATOR_URL`, `NOWWW_X402_MAINNET_FACILITATOR_HOST` and if required `NOWWW_X402_MAINNET_FACILITATOR_TOKEN` in Vercel **production** scope, never in public or client-side variables.
- Verify exact provider contract/fees/custody, KYT/sanctions and incident arrangements. The public `x402.org` **testnet** facilitator is not the production selection.
- Confirm `/supported` with the server-side adapter; do not submit `/settle` from a readiness check.

## 3. Pricing, FX and liquidity
- Maintain prices as ZAR cents. Customer authorises a frozen USDC atomic amount using a short-lived independent quote. The customer must see exchange-rate basis, actual USDC, recipient and chain **before** signing.
- Configure `COINGECKO_DEMO_API_KEY`, `NOWWW_X402_MAINNET_RATE_FEED_APPROVED`, `NOWWW_X402_MAINNET_RATE_EXECUTION_RISK_ACCEPTED` only after independent review and treasury risk acceptance.
- Do **not** store a live 60-second FX quote in Vercel deployment variables; `fetchApprovedTreasuryQuote()` fetches a fresh one on every attempt. A market rate is indicative, not proof of executable USDC-to-ZAR conversion.
- Obtain real, independently reviewed ZAR liquidity/cashout for merchant and driver liabilities. Do not mark merchant payouts available merely because USDC arrived.

## 4. Reliable database, wallet, settlement and refunds
- Restore Neon account quota and verify production PostgreSQL connectivity and all additive x402 mainnet migrations; reconcile old provider liabilities before migration.
- Restore GitHub Actions runner/billing; run typecheck, web build, full tests, Prisma migration checks and signed native builds for the exact candidate SHA.
- Complete an end-to-end staging flow: authenticated booking, approved merchant, immutable quote/nonce, wallet typed-data consent, facilitator `/supported` and `/settle`, RPC USDC Transfer+AuthorizationUsed receipt, expected confirmation depth, atomic paid booking+ledger+event and WhatsApp/order acknowledgement.
- On ANY uncertain `/settle` response, freeze original intent as UNKNOWN. Query original Base transfer and ledger; never resubmit the same signed authorization or allow a second new charge.
- Run replay, timeout, cancellation, insufficient funds, expired quote, refund exception, multi-merchant accounting, wallet switch and mobile wallet tests.
- **Mobile wallet handoff is a blocking acceptance gap:** the current native app opens NOWWW checkout in the system browser, but `MainnetCheckout.tsx` requires an injected `window.ethereum` provider. Most ordinary mobile system-browser sessions do not expose a connected wallet. Implement and test a supported wallet deep link / WalletConnect or account-abstraction path for Android and iOS, covering return-to-app, user consent, network selection, replay control and final booking status. Do not represent an external browser link as a working mobile checkout until genuine devices prove it.
- Define a legally and operationally authorised USDC-refund process and ZAR payout funding arrangement before actual customer charges; an on-chain charge is not a refund.

## 5. Explicit live release
- Obtain the legal/financial review appropriate to NOWWW's role as platform, treasury and potential crypto-asset payments facilitator in South Africa (including applicable FSCA/FIC/SARS and cross-border rules).
- Record independent release reviews, a signed business wallet control result, supported facilitator response, tested refund and merchant-funding runbooks, monitored exception queue, capped mainnet canary and an owner-authorised production release.
- **Only after** those checks pass should a separate independently reviewed PR remove the code-level hard stop in `inspectX402MainnetReadiness()`. Merely setting `NOWWW_X402_MAINNET_ENABLED=true` or spoofing check results does **not** enable live charging.
- Start with ONE specifically authorised capped real-money canary to the verified receiver; verify Base receipt, booking payment status, double-entry ZAR ledger, fulfilment and refund before opening additional orders.

## Admin operator diagnostics
Authenticated operators can inspect `/admin/x402-mainnet`. The new read-only `/api/admin/x402-mainnet/readiness` checks wallet-control proof, provider `/supported`, approved up-to-the-minute quote, production x402 schema accessibility, and static blockers. It **never** transfers funds or returns credentials and **does not** replace sign-off.

## Current independently observed blockers
- Vercel NOWWW project: only a preview-scoped `NOWWW_X402_MAINNET_PAY_TO` variable was found, **no corresponding production receiving wallet/facilitator configuration** in the environment-variable metadata checked on 26 October 2026.
- Neon production query previously returned quota HTTP 402; migrations cannot be assumed available.
- GitHub Actions previously lacked working runners; Vercel returned daily deployment quota HTTP 402.
- No production business wallet signature, facilitator acceptance, audited refund and cashout agreement or first valid mainnet ledger canary has been established.

**No production deployment or customer payment was performed in this workstream.**

## Founder-proposed receiving address — 26 October 2026
- Proposed Base-mainnet wallet (public): `0xF43E0Bb7d090187FCBA8d910701267C832dedA2B`. Passed hexadecimal shape and EIP-55 mixed-case checksum checks.
- Added `NOWWW_X402_MAINNET_PAY_TO` to **branch-scoped Vercel preview only** for `feat/x402-mainnet-operational-preflight-20261026`. No production receiving-wallet variable was added/changed and mainnet remains fail-closed.
- Provisioned a 23-hour **no-transfer** message challenge in the same branch preview under `NOWWW_X402_MAINNET_WALLET_CHALLENGE` (expires **2026-10-27T05:33:18Z**). A wallet signature is **not yet supplied or verified**.
- Added authenticated `/api/admin/x402-mainnet/wallet-challenge` GET/POST and wallet-browser UI. Valid `personal_sign` proves control but does not grant authority to accept funds or pay merchants. This challenge must be regenerated after expiry.
- Attempted read-only public Base RPC wallet bytecode inspection, but remote endpoint returned HTTP 403; **EOA/contract classification is unverified**. Do not infer on-chain activity, balances or custody from address format alone.

## Uniswap Wallet mobile connection — outstanding integration
- Founder identifies **Uniswap Wallet** as the app holding the proposed treasury address. Uniswap's official support documentation says its mobile wallet connects to dapps through **WalletConnect 2.0**. The current NOWWW ownership UI and live checkout use only `window.ethereum` and are not a verified Uniswap mobile signing route.
- Integrate and test Reown AppKit/WalletConnect 2.0 with a **NOWWW-owned Reown project ID**, allowed website origins, Base mainnet chain, fixed proposed receiver and expected account, `personal_sign` ownership challenge, and `eth_signTypedData_v4` checkout authorizations.
- The project ID is not a wallet secret but should be domain-allowlisted. Create/manage it under NOWWW's account. Never ask for a private key, wallet recovery phrase, private-node RPC credentials or spending permission just to connect.
- Mobile must support same-device deep link round trip between the NOWWW HTTPS site and Uniswap Wallet, plus desktop QR scanning, account switch, rejected connection, expired challenge, immutable payment amount, and external chain settlement verification.
- Do not show a deceptively functional `Connect Uniswap` control until a real provider exists and end-to-end device tests pass. Keep mainnet charging blocked.
