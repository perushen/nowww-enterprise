# x402 mainnet implementation — release gate (NOT LIVE)

This branch establishes a non-activating production preflight module and tests. It does **not** accept mainnet money, execute any transfer, modify the existing Base Sepolia payment implementation, or authorise release.

## Verified code boundary
- Existing x402 checkout remains fixed to Base Sepolia (`eip155:84532`), its original token, private settlement records and its current payment ownership.
- New `lib/x402-mainnet-readiness.ts` records proposed Base mainnet (`eip155:8453`) and native USDC contract (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`); its inspection **always returns ready=false**. No environment flag can turn on transfers.
- Tests cover absence of config, fake all-true attestations and stale quotes. Execute tests in the repository environment before merge; creating this PR does not constitute an executed test.

## Mandatory engineering and operational work before a LIVE processor
1. Obtain verified company-controlled receiving address, ownership signature, business entity, accounting policies and funds-flow contracts. Never collect a seed phrase.
2. Confirm facilitator supports Base mainnet x402 v2 exact USDC, contractual availability, identity/AML controls and independent chain receipt verification.
3. Define an independent ZAR/USD exchange-rate source, bounded quote validity, rounding, spread/fees, expiry and currency conversion disclosures. Persist exact signed customer consent.
4. Implement a **separate** mainnet transaction/receipt model (do not recycle testnet attempts), tenant isolation, unique payment authorization, hash and chain, immutability and irreversible failure handling.
5. Validate proof against approved recipient, network, token and order using EIP-712; never treat HTTP 402, signature, verification or pending transaction as paid.
6. On settlement uncertainty: freeze original attempt and reconcile actual chain and facilitator transaction before any retry. Never blindly replay settlement.
7. Post verifiable final settlement to ledger/outbox atomically. Handle post-cancellation transfers through operator exception and independently authorised refunds.
8. Define merchant settlement, driver compensation, financial custody/non-custody, reversals, taxes, reconciliation, lost keys and incident response.
9. Unit, integration, hosted and signed wallet acceptance on testnet, then separately authorised minimal mainnet canary; release only after independent review and founder approval.
10. Review South African payment/crypto asset regulatory obligations including any applicable CASP, AML/KYC, consumer protection, tax and CARF reporting duties. Seek qualified legal advice.

**No card, Google Pay or Apple Pay support is provided merely by x402.** A conventional licensed payment processor remains necessary if NOWWW intends to support these methods.

## Exit status
- Engineering preflight: prepared but unexecuted tests.
- Real-money payments: BLOCKED.
- Production: unchanged.

## Read-only RPC receipt inspection increment (25 October)

`lib/x402-mainnet-rpc.ts` now performs a read-only RPC inspection using a server-pinned HTTPS Base endpoint (no retries). It checks the actual transaction receipt, Base chain id, USDC Transfer event and matching AuthorizationUsed event from the configured USDC token contract, transaction status and confirmation count. Any missing RPC, ambiguous transfer, mismatch or RPC failure produces UNKNOWN/REJECTED rather than authorizing a new transfer. Only a durable server-side owner-scoped intent may be passed to this helper; the module is not exposed as a public client-controlled endpoint.

This is **not** a live checkout. There is no production payment intent DB schema, no verified production recipient, no rate/quote service, no facilitator production settle call and no ledger write. `mayPostMainnetPaymentToLedger()` remains hard-coded false. The new tests have not been executed with an application runner in this session. This branch extends draft PR #58; production and testnet processing remain unchanged.

## Durable lifecycle increment

Private Prisma records `X402MainnetIntent` (one per booking, network, amount, recipient, nonce, quote and terms) and `X402MainnetEvent` (append-only, unique events) were added, together with additive RLS-protected migrations. Lifecycle states are PREPARED, VERIFYING, SETTLING, UNKNOWN, SETTLED, PAID and REJECTED. The shared state policy forbids replay from UNKNOWN, terminal-state reopening and receipt-free settlement. The persistence writer row-locks the intent and atomically records permitted non-financial transitions with unique event keys. It **cannot** transition into SETTLED/PAID: a separately reviewed atomic evidence-plus-ledger operation is still required. No live quote/intent creation API or checkout activation exists. Fresh migration, TypeScript, integration, hosted and wallet tests must run before any merge, and no migration has been applied to production.

## Base mainnet wallet authorization validation

`lib/x402-mainnet-authorization.ts` validates a signed EIP-3009 `TransferWithAuthorization` against an authoritative saved payment intent. It binds chain 8453, the canonical Base USDC token, exact payer, receiver, amount, nonce, and validity window, recovering the EIP-712 signer rather than trusting the wallet address in a request. Unit cases use an actual locally signed typed-data message and reject tampering and expiry. These tests were authored but not executed in the GitHub connector.

**Outstanding:** No wallet-based hosted mainnet review screen, independent current FX feed, durable intent creation service, authenticated authorized facilitator verify/settle integration, atomic chain receipt + booking ledger/outbox transition, refund transfer executor, real-money acceptance evidence, or approved funds-flow. Preserve UNKNOWN status on uncertain settlement. Never automatically retry a broadcast. Do not enable production.

## Authenticated read-only status increment

The new `GET /api/checkout/x402/mainnet?bookingId=...` route requires NOWWW identity, enforces shared checkout-rate limits, checks the original booking owner, and returns a bounded private/no-store snapshot with no nonce or signed proof. It never creates or replaces a payment, sends funds, or marks the booking paid. Response `available=false` is deliberate until production settlement and accounting are implemented and validated. This route requires application tests and a deployed migration before hosted use.

**Current release decision — BLOCKED.** A production x402 facilitator settle call and mainnet wallet checkout cannot safely be enabled on unverified receiving-wallet control, missing independent FX source, missing merchant/driver funds-flow approval, and no independently tested atomic ledger posting or compensation/refund path. The existing `markBookingPaid` explicitly assumes x402 is test-only, and must not be bypassed or reused as a shortcut. No mainnet transfer was attempted, and this is not production-ready.

## NOWWW business-wallet receiving model (founder selection)

Founder selected NOWWW-controlled Base mainnet USDC treasury receiving, with separate merchant/driver payables. Added pure `lib/x402-mainnet-treasury.ts` to bind a frozen payment amount to the **verified** treasury address, native Base USDC, independent short-lived conversion-ratio record, bounded order amount, and explicit payable split. Tests cover mismatched addresses, expired/unverified rates, and unbalanced merchant/driver liabilities. This layer has no side effects, fetches no quotes, does not verify business ownership, and does not move funds.

**No automatic merchant or driver payout is authorized by receiving USDC.** Final architecture requires separate commercial approval, source-backed exchange-rate adapter, facilitator, verified custody evidence, payout contracts, durable postings and independent reconciliation. Mainnet remains fail-closed; PRs are not approved for production.
