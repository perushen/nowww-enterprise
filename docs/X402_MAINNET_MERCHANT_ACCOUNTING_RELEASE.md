# NOWWW Mainnet USDC — Merchant Accounting and Release Evidence

**Status: unreleased and not authorised to collect customer money.** PR #59 targets PR #58 and is not merged into production.

## Commercial model
Customers authorise a fixed USDC amount on Base mainnet to NOWWW's separately verified business treasury. The order remains denominated in ZAR cents. NOWWW assumes the USDC/ZAR conversion risk between quote lock and actual conversion; neither merchants nor drivers are presumed to hold or receive USDC. There is no automatic merchant payout or fiat conversion simply because USDC landed in treasury.

## Money movement and accounting
- Validate signed payer, nonce, chain 8453, Circle native USDC and exact recipient, amount and transaction.
- Independently check canonical block, transfer, EIP-3009 AuthorizationUsed and confirmations.
- Commit the payment attempt, provider event, booking paid status, customer charge and balancing merchant/platform allocation in a booking-locked database transaction; no duplicate charge/event.
- Goods value is held as ZAR merchant payable. Transport stays held until service completion; only then are driver earnings and NOWWW's share posted.
- Refunds reverse the ZAR allocation. Actual USDC return is not automated: staff must reconcile the original chain transaction, decide rate/fees and record a separate return. Cancellation and unverified transfer block payout.
- Existing payout ledger separately records RECORDED bank transfers and PENDING transfers. Pending disbursements reduce **ready**, not **owed**. Customer-funded USDC is not equivalent to available ZAR liquidity.

## Additions
- `lib/payouts.ts`: Base USDC payment provider explicitly treated as live; stale quote `testMode` cannot hide merchant liability.
- `tests/pay-test-mode-payouts.mts`: live USDC obligations, reward eligibility, cancellation/refund offsets, transfer pending and recorded balances.
- `lib/x402-mainnet-merchant-report.ts` and tests: compare frozen intent, uniquely recorded settlement event, balanced ZAR ledger and merchant/driver liabilities.
- `app/api/admin/x402-mainnet/reconciliation/route.ts`: admin-only view and manual original-transaction-only chain retry; **never** resubmits facilitator payment.
- `lib/x402-mainnet-checkout-service.ts`: GET status attempts no-new-payment reconciliation for stored tx references.
- TypeScript target raised ES2017→ES2020 due to verified Vercel compiler rejection of BigInt literals.

## Remaining independent evidence
1. Successful CI and Vercel preview build for the exact final commit; no valid passed run established.
2. Database migration successfully applied to isolated staging, then replay/concurrency tests against actual Postgres, including refund and cancelled booking.
3. Cryptographic wallet-control signature from the owner, reviewed treasury beneficiary, merchant/driver contracts and South African compliance assessment.
4. Provider account provisioned and supported endpoints authenticated, expiry/nonce behavior and failure handling tested against service.
5. Independently reviewed FX quote/custody policy, deposit withdrawal/off-ramp, USDC treasury reconciliation, payout liquidity and refund procedure.
6. Explicit owner-approved capped canary and evidence of **one** settled payment, paid booking, balanced ZAR ledger, no duplicate on replay.
7. Independent production change approval and removal of readiness's **permanent fail-closed blocker** only after prior gates pass.

Do not set activation flags to bypass readiness or deploy this PR to production. Never send a private key to an integration.
