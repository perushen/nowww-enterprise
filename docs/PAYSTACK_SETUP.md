# NOWWW South African payments — Paystack

Owner-approved provider: Paystack, for OM3GA HOLDINGS (PTY) LTD, South Africa.
Account email: om3gaholdings@gmail.com. Business representative: Perushen Moodley.

## Implemented

- ZAR hosted checkout from Noah baskets, Explore orders, rides, delivery and Orders retries.
- A dedicated PaystackAttempt row reserves a unique reference for each booking and persists its checkout URL and refund state. Existing Stripe columns and transactions remain separate.
- Callback confirmation requires an authenticated booking owner and a fresh server-side provider verification. Charge webhooks require HMAC SHA-512 verification of the exact body, then the provider API confirms amount, currency, reference, owner metadata and test/live domain.
- Idempotent booking settlement and existing ledger posting; no card details are collected by NOWWW.
- Cancellations, late payments after cancellation, and scheduled refund recovery use the same stored Paystack refund. Unknown refund responses are reconciled, never blindly resubmitted. Partial/mismatched refunds require operator review. Only provider status processed marks a refund complete.
- Checkout is disabled when Paystack is selected without credentials. Live checkout additionally requires PAYSTACK_LIVE_ENABLED=true. This switch gates new charging; verified historical payment/refund handling remains available with the configured key.
- Legacy Stripe callbacks, webhooks and refunds remain for existing Stripe transactions.

## Account and credentials — still required

Account activation and production credentials were not verified during the 5 October source review. Use https://dashboard.paystack.com/ and complete the provider's verification with the real South African company and its bank account. Paystack decides eligibility and activation. Enter documents and banking information directly in Paystack, never in source control or chat.

Configure these server-only Vercel variables on the existing om3gaholdings-projects/nowww-enterprise project:

| Variable | Initial setup |
| --- | --- |
| PAYMENT_PROVIDER | paystack |
| PAYSTACK_SECRET_KEY | The account's test secret key, stored privately |
| PAYSTACK_LIVE_ENABLED | false |
| PAYSTACK_WEBHOOK_CONFIGURED | Optional legacy configuration assertion; it never sets paystackWebhookProven |
| NEXT_PUBLIC_APP_URL | https://nowww.co.za |

No public Paystack key is needed for this hosted redirect integration. Never reuse STRIPE_SECRET_KEY as a Paystack key; their prefixes look similar but the providers are separate.

Configure the Paystack test webhook URL:

https://nowww.co.za/api/webhooks/paystack

The checkout initializer supplies this callback URL:

https://nowww.co.za/checkout/success?provider=paystack

Paystack appends reference/trxref; the app checks the transaction independently. The webhook secret is the Paystack account secret key, not a separate Stripe signing secret. Keep Stripe secrets configured for historical transactions.

Test: a real provider test checkout, failure/abandon/retry, browser callback, signed charge.success webhook, webhook replay, cancellation/refund, partial refund review and payment after cancellation. Confirm the actual response formats against the account before live activation. Isolated mocks cannot certify provider integration or email receipt.

After account approval and successful test checks, configure the live key and live webhook privately, enable PAYSTACK_LIVE_ENABLED, and redeploy. Verify approved pilot operations and NOWWW_LIVE_TRANSPORT separately before enabling live rides/delivery. Use an explicitly approved low-value live payment/refund as the final financial acceptance check. A single deployment key serves one provider mode: reconcile outstanding test transactions before switching or use a separate test environment.

## Database migration

20260913_paystack_attempts adds only PaystackAttempt, its unique indexes and a foreign key to Booking. It has been applied to the configured Neon database and recorded in _prisma_migrations. scripts/apply-paystack-migration.mjs applies only this migration and checks its checksum. It does not replay 0_init or reset tables.

## Evidence and remaining limits

Use the current CI run and `npm test` results for automated evidence, rather than historical test counts. The suites cover amount/owner/mode integrity, replay, signature tampering, pending and uncertain refunds, cancellation races and redirects. Mocked provider responses cannot certify the real account. Health now reports a configuration assertion separately from signed-delivery proof and always reads the receipt timestamp, even with the override set. Verify the current provider mode; a historical test receipt does not certify a live webhook.

The platform records merchant/driver payables and implements manual payouts and guarded Paystack transfers. Enable transfers only after actual provider permission and owner authorisation. Reconcile gross charges, provider fees and bank settlement net; fee allocation remains a commercial decision and must not be inferred from gross ledger entries. Subaccount splits, dispute handling and merchant subscriptions need separate implementation/policy. Web checks do not certify native Expo payment/browser-return behaviour. Supabase magic-link setup and device verification are in `docs/CUSTOMER_LOGIN.md`.

Official references:
- https://paystack.com/stripe/south-africa
- https://paystack.com/docs/api/transaction/
- https://paystack.com/docs/payments/webhooks/
- https://paystack.com/docs/api/refund/

Release approval: the owner explicitly approved committing and pushing this release to main and deploying it under om3gaholdings to both NOWWW domains. The Neon migration is complete and production selection variables are prepared. Paystack account activation and private credentials remain outstanding; live charging stays disabled.

Final local browser checks passed: a pending order resumes at the Paystack hosted checkout (mocked provider response), Paystack test confirmation displays no-real-charge messaging without mobile horizontal overflow, missing keys return no available provider, and an unconfigured webhook returns 503. No Paystack payment was taken.
