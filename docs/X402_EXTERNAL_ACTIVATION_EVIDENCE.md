# NOWWW x402 — Required external activation evidence

Date: 2026-10-25. **UNVERIFIED — NO LIVE PAYMENT AUTHORIZATION.**
This register describes evidence to collect, not approvals already obtained.

## 1. Receiving wallet ownership
- Record actual NOWWW legal entity and authorized wallet custodian.
- Confirm the intended **public** Base mainnet USDC receiving address, with approved funds-flow responsibility.
- Issue a nonce-bound, expiring challenge identifying NOWWW, chain 8453, wallet, application origin and purpose. Verify a typed-data signature against that address. Signatures establish key control, not legal authority.
- Independently approve custodian authority and retain immutable evidence digest, reviewer, timestamp, and expiry. Revalidate on wallet rotation. Never request a private key or recovery phrase.

## 2. Facilitator settlement arrangement
- Choose an authorized production x402 v2 provider, and check actual authenticated `/supported` for `exact`, `eip155:8453`, Base USDC contract and specific pricing/terms. Do not assume that the public x402.org testnet facilitator is a mainnet processor.
- Confirm business entity, payment recipient, seller of record, custody/noncustody, merchant and driver payables, refund liabilities, screening/compliance, SLA, fees, limits, incident response, and contractual approval.
- Validate unique proof claims, provider verify/settle responses, original nonce, RPC receipt, reorg conditions and database-ledger posting before any live request.

## 3. Independent ZAR/USDC exchange-rate quotation
- Choose an approved API providing USDC/ZAR or independently sourced USD/ZAR and USDC/USD data. Public indicative quotes are not guaranteed execution rates.
- Record quote time, source, spread, fees, exact rational conversion, base units, customer approval, amount limits and short quote expiry. Refuse missing, future, stale, depegged or inconsistent quotes.
- Freeze exact monetary obligation per payment intent; do not reprice a signed request or silently use USD=USDC.

## 4. Founder / release approvals
- Qualified South African legal/payment review, including applicable crypto-asset-service and AML obligations.
- Approved vendor/driver funds settlement and manual refund process.
- Staging migrations, build/type checks, integration E2E, wallet acceptance and RPC/facilitator reconciliation.
- Separately authorized minimal production mainnet canary and production release.

## Verified evidence matrix
| Requirement | Status |
|---|---|
| Mainnet receiver signature and business mandate | Not supplied |
| Facilitator contract and authenticated capability response | Not supplied |
| Approved merchant/driver settlement arrangement | Not supplied |
| Independent licensed/contracted FX quotation feed | Not supplied |
| Wallet/facilitator/mainnet acceptance transaction | Not executed |
| Mainnet ledger and refund integration | Not completed |
| Production authorization | Not granted |

**Release decision: NO-GO.** Code/configuration flags are not substitutes for these requirements. Never submit live money, deploy production migrations or mark a booking PAID from a signature or HTTP 402.
