# NOWWW x402-only checkout — controlled cutover (26 October 2026)

**Founder directive:** x402 only for all NEW checkout initiation. This development branch supersedes older Paystack/Stripe/default-Payment Provider documentation. No live provider activation or production migration is implied.

## Allowed new methods
- Test environment: x402 testnet USDC, only when the opt-in configuration, test wallet and time-limited exchange-rate evidence are valid and the order is a test order.
- Production environment: Base mainnet USDC is the intended method but the independent readiness function **always returns false** until legal/facilitator/wallet/settlement/refunds/merchant-funding/canary acceptance and explicitly reviewed release code have been completed. No real customer charging enabled.
- A wallet-based x402 checkout does **not** provide ordinary card, Apple Pay, Google Pay, bank EFT or ZAR cashout by itself.

## Removed from new checkout
- New customer checkout API refuses stripe/paystack/demo provider requests and never falls back based on stale keys.
- Web checkout displays one x402 review link when eligible; otherwise an unavailable message.
- WhatsApp produces one x402 review link only, with a clear wallet-review notice; no PSP hosted link.
- Native Android/iOS checkout allows only x402 routes and validates the URL is on its authenticated NOWWW origin.
- The Paystack checkout constructor refuses new charges; Paystack transfers remain disabled independently.

## Historical liabilities — do not erase
Pre-existing Paystack/Stripe payment attempts, signed callbacks, accounting events and refund/reconciliation code are preserved for outstanding real-world transactions. Existing legacy bookings cannot silently migrate to x402 and are not offered a new wallet charge. Do not delete migrations/tables, disable needed receipts or revoke provider keys until an authorised operator has independently reconciled outstanding obligations.

## Release evidence required
- Repository `npm test`, lint, web/mobile typecheck, production candidate build, full CI.
- Testnet signed quote, replay/idempotency, wallet consent, ledger and reconciliation E2E.
- Both native builds and real WhatsApp service window with role/identity checks.
- Verified mainnet merchant/facilitator authorization and funds-flow regulatory review.
- Operational database and runner access restored; prior Neon returned HTTP 402.
- Explicit owner authorization before promoting code that can accept live funds.

**Current decision: NO-GO for live paid pilot.**
