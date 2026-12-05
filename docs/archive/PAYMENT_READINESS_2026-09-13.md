> Superseded for the selected provider by [Paystack setup](../PAYSTACK_SETUP.md). The owner has confirmed the entity is South African and approved Paystack; historical Stripe diagnostics below remain valid for the earlier configuration.

# Payment readiness — 13 September 2026

## Implemented

Stripe remains the checkout provider. Checkout uses the stored integer-cent total, and settlement verifies the same amount. All booking types now use idempotent session creation. Retries verify the previous session and stop on uncertainty, completed payment, or a mismatched amount/currency/customer. Only an expired session can be replaced. Legacy sessions now use Stripe's default expiry so retries have stable creation parameters.

Malformed checkout bodies return 400. Provider names are normalized. Collection quotes and Stripe confirmation expose test mode, with explicit customer messaging that no real money was charged. Proposal merchant safeguards remain in place.

## Verified

- 322 automated tests passed, including new regressions for retry uncertainty, completed sessions, mismatches, expired sessions, stored cents and malformed inputs.
- TypeScript, lint of changed files, and the production build passed.
- The locally configured Stripe test key successfully created a ZAR 1,700 diagnostic Checkout Session. It was immediately expired. No payment was attempted and no booking was created.
- Read-only account inspection of that local key reported country US, charges_enabled false, payouts_enabled false, details_submitted false, and USD default settlement currency.
- Its configured webhook is enabled in test mode at https://nowww-enterprise.vercel.app/api/webhooks/stripe, with checkout completion, expiry, asynchronous success/failure, payment failure and refund events.

## Live pilot blocker

This is not a live-payment certification. The configured account is unactivated and test-only. The locally inspected account has not been independently matched to the production secret.

Stripe lists South Africa through its Paystack extended network. ZAR presentment currency does not establish eligibility for a direct US Stripe account. OM3GA HOLDINGS (PTY) LTD needs either an eligible, activated Stripe entity/account in a supported country or an activated South African Paystack account and a separate Paystack integration. The provider choice is pending the owner's response; no switch or live activation was performed.

Before accepting real orders: resolve provider/account eligibility, complete onboarding and bank verification, configure live credentials and the matching webhook secret privately, validate signed live webhook delivery and reconciliation, and perform an explicitly approved low-value payment/refund. Confirm real merchant onboarding and fulfillment readiness separately.

Official references:
- https://stripe.com/global
- https://paystack.com/stripe/south-africa
- https://support.stripe.com/questions/requirements-to-open-a-stripe-account-in-another-country
- https://docs.stripe.com/currencies
