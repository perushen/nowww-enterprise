# x402 test payment integration and activation boundary

25 October 2026, Africa/Johannesburg. This continuation follows the founder's explicit request for interim x402 engineering while Payfast is **pending**. It supersedes the older “future x402 only” engineering direction; it does not establish a receiving wallet, conversion rate, live funds flow or production release authorization. Payfast registration remains confirmed and Peach remains blocked.

The founder subsequently supplied a public receiving address and explicitly confirmed **Base Sepolia test USDC**. The receiver is saved outside Git in the cloud test configuration; ownership remains unverified. A real official-facilitator verification rejected a deliberately unfunded ephemeral test payer for insufficient balance. This does not describe the receiving account balance or prove settlement. No `/settle` call or transfer occurred. [Exact sanitized observation](evidence/continuation-2026-10-25/actual-facilitator-verification.json).

## What this candidate supports

The candidate adds an explicit, separately reviewed **Base Sepolia test-USDC** checkout. It preserves the original booking and provider ownership, stores an expiring conversion/amount/recipient/nonce snapshot before signing, verifies the actual EIP-712 authorization and calls the pinned x402 v2 facilitator transport. Verification alone cannot settle an order. A confirmed facilitator settlement receipt is stored before local payment, ledger, event and notification/outbox accounting commit atomically.

This is not live customer crypto acceptance, a Payfast adapter, a card transaction, Apple Pay or Google Pay. There is no mainnet mode in this release. A test-network transfer has no live ZAR settlement value. It cannot pay an unmarked live booking or enter the real merchant/General payout cohort.

## Secure configuration for an isolated test environment

No production setting was enabled. Do not enter private wallet keys or seed phrases. The receiving address is public configuration; the signing wallet remains with the tester. Use only a wallet dedicated to test tokens.

| Variable | Meaning / source |
| --- | --- |
| `NOWWW_X402_ENVIRONMENT` | Exactly `test`; this does not override production exclusion. |
| `NOWWW_X402_ENABLED` | Exactly `true`, only after reviewing the isolated test candidate. Unset remains disabled. |
| `NEXT_PUBLIC_APP_URL` | The exact isolated preview origin, or a loopback origin for local verification. Production NOWWW domains are refused. |
| `VERCEL_ENV` | Vercel supplies this. `production` is always refused. Do not spoof it to activate a production site. |
| `NOWWW_X402_PAY_TO` | The explicitly chosen test receiving wallet's nonzero EVM public address. No address is assumed. |
| `NOWWW_X402_RATE_ATOMIC_NUMERATOR` | Positive integer numerator: test-token atomic units per the denominator's number of ZAR minor units. |
| `NOWWW_X402_RATE_ZAR_MINOR_DENOMINATOR` | Positive integer denominator for the reviewed conversion. |
| `NOWWW_X402_RATE_SOURCE` | Provenance of the test conversion. Explicitly label a fixture rate; never call it a live market rate. |
| `NOWWW_X402_RATE_OBSERVED_AT` | ISO timestamp of the reviewed rate. Future observations are refused. |
| `NOWWW_X402_RATE_EXPIRES_AT` | ISO expiry, after now and no more than one hour after observation. |

The network (`eip155:84532`), test-USDC contract, six-decimal asset and facilitator (`https://x402.org/facilitator`) are fixed by this candidate. They are not arbitrary client-selected destinations. Review the [official research record](evidence/x402/official-research.md) for retrieved sources and the distinction between advertised support and executed settlement.

Conversion uses integer rational arithmetic and rounds up by less than one atomic unit. For a reviewed numerator `N` and denominator `D`, the exact charge is `ceil(amountCents × N / D)`. The review must display its test conversion provenance and exact token amount. Configuration does not authorize an invented exchange rate.

## Customer and recovery journey

1. Sign in to the isolated test account and open its explicitly server-marked test order. An approved merchant and the existing eligibility checks remain required; proposal merchants cannot accept payments.
2. Choose the separate test-crypto option. Ordinary automatic checkout remains on its original configured provider.
3. Prepare the review. The database first reserves this booking's provider, immutable terms and unique nonce. HTTP 402 means a payment is required, not that payment succeeded.
4. Inspect the ZAR reference total, test-token amount, recipient, network, conversion and expiry. Explicitly approve in the compatible wallet on Base Sepolia. No automatic network switch or private-key collection occurs.
5. The server claims one proof, verifies and attempts settlement once. Only a validated successful settlement can progress local accounting. The browser cannot declare success.
6. After a lost reply, reload or account change, check the original saved payment status. Do not create a replacement booking, switch providers or blindly resubmit a proof.

States are `PREPARED → VERIFYING → SETTLING → SETTLED → PAID`, with `REJECTED` and `UNKNOWN` exceptions. `SETTLED` means a durable test receipt exists; local accounting may still need repair. A saved status read can retry that local accounting in an allowed test environment without another facilitator call. It cannot finalize a test payment in production.

An uncertain verification/settlement result remains blocked for review. Rejected/expired attempts are not silently replaced. No automatic transfer replay or new authorization is offered. The processing event is persisted with the proof claim so a process crash is visible in the existing operator payment-review queues.

## Refund and payout limits

x402 settlement is a token transfer. It has no implicit card-style reversal or generic `/refund` operation. Cancellation and recovery record an explicit test-token refund review in payment exceptions; neither `REFUNDED` nor a successful transfer is fabricated. A separately approved return transfer must address the original payer and the agreed denomination/fees. This candidate does not execute it.

Test payments are excluded from live payable/payout calculations independently of a mutable display flag. Existing Stripe/Paystack attempts, events and refunds remain owned by those providers. An x402 attempt cannot be rerouted into a legacy checkout or refund method.

## Database and rollback

Apply the additive `20261025_x402_test_attempts` migration before this binary. `X402Attempt` is private, RLS-protected and inaccessible to browser database roles. It has one attempt per booking and unique nonce, proof digest and transaction reference, with monetary consistency and settlement-evidence constraints. It stores no wallet private key or reusable raw signed authorization.

Disable new test intake by removing the enabling flag; retain attempts, provider ownership, receipts, payment events, ledger and unresolved obligations. Continue status/exception review. Do not clear unknown attempts, recycle a nonce, delete receipts or restore an older provider-only binary that could misroute these records. Prefer a compatible forward fix. No hosted migration or production publication follows from a local migration/build.

## Required evidence before a live replacement decision

- A chosen business receiving account/wallet, supported production chain/asset/facilitator and its actual authorization/fees.
- Approved merchant/General/customer funds flow, ZAR valuation, conversion source/expiry, accounting, settlement and refund responsibilities.
- An exact reviewed production-capable candidate, migration and recovery policy; this testnet-only binary cannot be activated for mainnet by supplying a secret.
- Authentic test-network/provider settlement, real wallet/device acceptance and isolated hosted role journeys, separately identified from controlled transport tests.
- Applicable approval for production publication and a specific minimal real-money canary, followed by reconciled provider/ledger/physical-service evidence.

Do not describe local tests, a wallet signature, `/supported`, a 402 response or a successful build as a paid pilot, live settlement or TRL 7 demonstration.
