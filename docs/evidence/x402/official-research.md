# x402 official research and NOWWW integration boundary

Research performed in the connected cloud workspace; source baseline `2723c3888c290746b60a2bbc4cf7dff06553800d`. This is retrieved documentation and source review, **not** a payment, testnet transaction, account approval, live provider acceptance or implemented end-to-end checkout.

The founder reports Payfast pending and explicitly requests interim x402. That later direction supersedes the uploaded master directive's optional-future-only description of x402. Card/Apple Pay/Google Pay and approved merchant/General funds flow remain separate requirements. No wallet, exchange rate, paid account, financial activation or production deployment was created.

## Retrieved sources

Actual requests succeeded through the configured proxy/TLS path. The network-policy file reports restricted HTTP and no VPN. Runtime connectivity is connected; the runtime tool still reports network/credential readiness as unknown. Successful public documentation requests establish only those operations.

- [CDP payment flow](https://docs.cdp.coinbase.com/x402/how-it-works.md).
- [CDP facilitator networks, authentication and published pricing](https://docs.cdp.coinbase.com/x402/seller/facilitator.md). Published pricing is not a NOWWW commercial contract or spending authorization.
- [CDP seller quickstart](https://docs.cdp.coinbase.com/x402/seller/quickstart.md).
- [CDP FAQ: irreversibility, refunds and fiat conversion](https://docs.cdp.coinbase.com/x402/support/faq.md).
- [Foundation protocol v2](https://raw.githubusercontent.com/x402-foundation/x402/main/specs/x402-specification-v2.md).
- [Foundation HTTP transport v2](https://raw.githubusercontent.com/x402-foundation/x402/main/specs/transports-v2/http.md).
- [Pinned Foundation HTTP client](https://github.com/x402-foundation/x402/blob/4241d56cae2fb7ed06cd18e3a9ff2a3457b1ce54/typescript/packages/core/src/http/httpFacilitatorClient.ts).
- [Pinned payment-identifier extension](https://github.com/x402-foundation/x402/blob/4241d56cae2fb7ed06cd18e3a9ff2a3457b1ce54/docs/extensions/payment-identifier.mdx).
- [Pinned exact EVM scheme](https://github.com/x402-foundation/x402/blob/4241d56cae2fb7ed06cd18e3a9ff2a3457b1ce54/typescript/packages/mechanisms/evm/src/exact/server/scheme.ts).
- [Pinned Next package instructions](https://github.com/x402-foundation/x402/blob/4241d56cae2fb7ed06cd18e3a9ff2a3457b1ce54/typescript/packages/http/next/README.md).
- [npm core metadata](https://registry.npmjs.org/@x402%2fcore/latest), [npm Next metadata](https://registry.npmjs.org/@x402%2fnext/latest).
- [Public facilitator supported capabilities](https://x402.org/facilitator/supported), successful read-only GET. No verify or settle call was made.

GitHub tree API returned non-truncated tree SHA `4241d56cae2fb7ed06cd18e3a9ff2a3457b1ce54`. Registry latest for both `@x402/core` and `@x402/next` was `2.28.0`. Next package requires `next >=16.2.6`, compatible with installed `16.2.10`; adding a dependency still requires lockfile/integrity verification and actual tests. No package was installed by this research.

One exploratory source URL ending `http/facilitatorClient.ts` returned 404; the tree located the actual `http/httpFacilitatorClient.ts`. This was a path correction, not a network denial. An initial HTML documentation extraction included scripts and was replaced by the official `.md` representation.

## Protocol facts that affect money integrity

1. `PAYMENT-REQUIRED`, `PAYMENT-SIGNATURE` and `PAYMENT-RESPONSE` carry base64 JSON in HTTP v2. Validate schema/version, input/header byte limits and strict field projections. Never log the signature, full proof or private customer request.
2. `verify` is read-only. `isValid: true` proves an authorization is valid at verification time, **not** settlement, fulfilment or payout.
3. `settle` commits value. A success response includes transaction and CAIP-2 network, optionally payer/amount; it is a server-obtained facilitator result, never a browser assertion. Preserve immutable requirements and validate network, hash, payer and amount where returned. Reconciliation must establish the expected asset, recipient and amount against authoritative chain/provider evidence before uncertain money is resolved.
4. Explicit `paymentFlow: upfront` is supported by the pinned exact EVM implementation. It advertises settlement before the protected resource action. The default flow verifies, executes a handler, then settles. Do not copy a generic paywall wrapper around a mutation that marks a booking paid or dispatches it before settlement. The Next wrapper's own README says keyed-route mismatch can run a handler without payment protection; existing route authorization and paid-state checks remain mandatory.
5. The SDK default facilitator is `https://x402.org/facilitator`. The actual public supported response advertises exact Base Sepolia `eip155:84532` and other test networks; it did **not** advertise Base mainnet. Public testnet access is not CDP authenticated/mainnet access. CDP docs require API key ID and secret for their hosted facilitator; exact approved endpoint/account remains a live-activation dependency.
6. The protocol example uses Base Sepolia USDC `0x036CbD53842c5426634e7929541eC2318f3dCF7e` with EIP-712 domain name `USDC`, version `2`. A safe first implementation may restrict to exact EIP-3009 Base Sepolia; it must not advertise arbitrary assets/chains/Permit2. Confirm token decimals/domain from the chosen pinned SDK/token source before use. No example recipient is a NOWWW wallet.
7. Exact EVM EIP-3009 authorization signs sender, recipient, amount, validity window and 32-byte nonce under the network/token domain. Blockchain nonce uniqueness prevents another onchain use, but does not itself prevent two NOWWW bookings crediting one settlement. Persist a globally unique `(network, asset, payer, nonce)`/proof reference and settled transaction allocation, not only a booking-scoped key. Request resource/owner/attempt binding and server-side authentication remain required.
8. The SDK client defaults to 90-second timeouts and supports bounded `timeoutMs`. A settle timeout is explicitly indeterminate. `settlement_pending` is nonterminal and must include a nonempty broadcast hash/network. Hold the original claim, expose recovery, and reconcile; do not offer another provider, create a new authorization or treat expiry as proof no charge happened.
9. `payment-identifier` is an optional protocol extension. It does not implement a durable database, account isolation, request fingerprinting or transaction locking for the application. An in-memory response cache alone is insufficient for serverless NOWWW. Changed requirements/owner/route under one ID must conflict. Cache expiry must not erase an unresolved financial obligation.
10. Exact/upto settlements are irreversible. The official FAQ describes refunds as separate transfers to the settlement payer, not card reversals or an x402 `/refund`. Refund denomination/FX/fees, recipient verification, custody/signing authority and ZAR settlement require explicit approved policy. USD/token receipt does not prove ZAR bank settlement, merchant payout or General payout.

## Existing NOWWW integration hazards

- `lib/payment-provider-routing.ts`, `lib/env.ts`, `lib/payments.ts` and `/api/checkout` currently understand only Stripe, Paystack and restricted demo. Their ownership locks must be extended coherently; adding a parallel endpoint must not allow competing attempts.
- `markBookingPaid` has specific charged-amount ownership revalidation for Stripe/Paystack inside its transaction. Merely adding x402 to its mode/provider union would leave a provider-evidence gap. Verify a persisted owned x402 attempt/settlement in the same lock/transaction before using existing balanced ledger, inventory/reward reservation, handover, event and outbox work.
- `lib/recovery.ts` treats Paystack explicitly and otherwise follows Stripe. `partial-refunds.ts`, cancellation and finance views similarly need explicit x402 exceptions/recovery rather than accidental Stripe processing.
- `paidInTestMode` recognizes Paystack attempt mode or top-level `aiAgentLog.testMode`. A testnet payment must be classified from durable attempt facts and excluded from all live payout/payable cohorts. A global environment flag or client token label is insufficient.
- Existing provider-owned late legacy callbacks/refunds must continue after x402 is configured. Legacy unresolved ownership may never be overwritten by a new x402 attempt.

## Recommended coherent increment

Implement a dedicated authenticated, owner-scoped payment review/attempt endpoint and recovery view using existing Next/Prisma infrastructure. Keep x402 disabled by default, restrict initial runnable mode to exact Base Sepolia, and keep production mainnet unavailable until the financial/configuration candidate is reviewed. Return honest disabled/unconfigured states; a functioning boundary is not proof of a paid pilot.

Persist one immutable attempt per booking, exact integer ZAR amount/credit snapshot, explicit token atomic amount as decimal-string/BigInt, configured recipient/network/asset/domain, rate-source/time/rational conversion snapshot, expiry, normalized terms fingerprint, proof/nonce claim and state. Bind explicit review/confirmation to those terms. Do not convert ZAR to `$` syntax: the SDK's default money parser assumes token-dollar pricing; a real ZAR order needs a reviewed conversion policy.

Keep database transactions short; never hold a booking transaction open over network settlement. Atomically claim attempt/proof and payment provider, then perform server-side settle, persist the exact response/recovery facts, and finalize paid-state/ledger/outbox atomically. A crash after onchain success before the local commit must remain recoverable on the same reference. A claimed proof cannot be processed simultaneously in another booking. A replay of an already-finalized owned attempt returns its current state/receipt without another settle. Cancellation races retain their existing obligation and no-dispatch contract; an already received payment remains accounted for and refund-needed, never silently undone.

Use a real client signer only after an editable explicit review and wallet permission. No server-funded autonomous wallet, fake success, seed phrase or required wallet creation. A browser without a supported wallet gets a clear non-actionable state and existing conventional options where genuinely enabled. The protocol implementation must not monetize unrelated app endpoints just to demonstrate HTTP402.

Meaningful acceptance: exact real ephemeral EIP-712 signature and domain checks; duplicate/cross-owner proof and changed-term rejection; concurrent claims against disposable PG; settlement false/pending/timeout/unknown/crash recovery; cancellation/legacy-provider races; no paid-state or outbox on verify alone; balanced ledger exactly once after verified settlement; testnet exclusion from live payables; refund failure visible; owner-scoped original-reference GET; account switching; mobile/light/dark wallet-unavailable and interrupted-confirmation browser recovery. Label mocked facilitator results separately from real cryptographic tests, testnet onchain settlement and actual device wallet evidence.

## Actual external dependencies

Chosen merchant-approved receiving wallet, chain/asset/facilitator arrangement, ZAR conversion source/rate policy, refund/funds-flow/custody/settlement policy, current account/method eligibility, isolated staging identities/schema and actual customer wallet/device access. None were supplied to this research. The public supported read does not close these gates.

## Retrieved-content hashes

Raw material is retained in the execution workspace `/tmp/nowww-x402-*` for this session. Hashes below describe retrieved files, not implemented application source. Temporary raw files are not assumed to survive another environment.

| Material | Bytes | SHA-256 |
| --- | ---: | --- |
| `how-it-works` | 3337 | `a60389fedf8188c699483ab323dc0dc0399e2252c61ba74acbc7c4fc1081254e` |
| `cdp-facilitator` | 6045 | `8aae7b1ab68696d4ecdd77df1463784ba5d8c1aa1d932d6d244493b13ad30885` |
| `cdp-seller-quickstart` | 12114 | `fd4e71226b07e396180be02e786434c90739597451561b1467bb5f283886a78b` |
| `protocol-v2` | 38468 | `55a86e49a2fc14fd1c94240cd7f74c2950b9ab61d3d577173defd39ae2eaaa44` |
| `http-v2` | 10919 | `7f8b046916e78ba02b986a6738c63d757613fa45e2746c8382c5b51e3aad506c` |
| `cdp-faq` | 29669 | `0ddb1ed66dfbc1b70232fb080c525516e4c9757d629136e41cc8a1dd468601a2` |
| `sdk-http-client` | 22561 | `14065079b7d11c22726fcb96bbbee9d333e2430965f4a447f6ca832661eb5cca` |
| `payment-identifier` | 26287 | `8495dfb23cd899c2039b311bc5c24966ce844f305a0e73f13d19a742a5108066` |
| `evm-exact-server` | 5974 | `cea5140935d3ff58efff69f14ae3b05b03b0c818fbccb6486d07d2ef1afdb670` |
| `next-readme` | 9220 | `a58fc30b5359cc88a7f3a8d77a3bba605486023c4847714f2b36d22571c547a0` |
| `public-supported` | 1801 | `ff310d048728e7e5feadb6ec3a7859ce0432cbfbcfc6eb67c9540dac066f5d3e` |
| `npm-core` | 4299 | `c7d0c60a230ea4423adcf2219bed545b38b37fc7fbec600734e1fe4660fbcb0f` |
| `npm-next` | 2849 | `91304d978fde426de00f3efc599497f82c58802d825668955073f3b4707426bb` |

Research timestamp: 2026-10-25T00:41:31.386801+02:00 (Africa/Johannesburg).
