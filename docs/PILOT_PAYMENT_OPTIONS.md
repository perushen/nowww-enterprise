# Pilot payment provider decision

Reviewed 9 October 2026. Yoco has been removed from the pending release at the founder's request. No Yoco account, webhook or payment was created by this work, and the removed migration was not deployed by this work. Existing Noah/cart improvements and the prior Paystack and Stripe integrations remain.

## Recommendation: retain Paystack for the pilot

This is an implementation-effort recommendation for NOWWW, not a claim that Paystack is universally easiest. The existing source already implements ZAR hosted checkout, authenticated provider verification, signed webhooks, persistent payment attempts, refund recovery and ledger handling for web and linked WhatsApp orders. Native/device and actual provider acceptance still require verification. Reusing this adapter avoids adding a new payment integration before the pilot.

| Option available in South Africa | Initial configuration | Work remaining in NOWWW | Decision |
| --- | --- | --- | --- |
| Paystack | Account; test secret key; dashboard test webhook URL | Existing adapter: verify the actual account, signed callbacks, return/retry and refund flows | Preferred shortest route |
| Payfast | Sandbox account/merchant ID, merchant key and passphrase; notification/callback URLs | New adapter, validated ITN, persisted attempts, refunds/reconciliation and device tests | Strong alternative if Paystack account activation is blocked |
| Ozow | Active merchant account; current One API client ID, client secret and site code | New adapter, OAuth token handling, event verification and reconciliation | Consider for bank-payment needs; extra work for this pilot |

Provider onboarding and business/bank verification still apply before accepting real money. Approval timing is controlled by each provider. Hosted payment links alone do not establish automatic NOWWW order settlement. No additional provider has been installed or externally configured by this change.

## Exact Paystack test setup

1. Reuse the existing Paystack business if present; otherwise create one at https://paystack.com/signup. Select the correct South African business entity. Complete real identity/business/bank details privately when activating live payments.
2. In https://dashboard.paystack.com/ open **Settings → API Keys & Webhooks → API Configuration – Test Mode**. Copy the test secret key directly into the intended environment's server-only secret configuration. Do not paste it in chat, issues or source code. No public key is required for NOWWW's existing hosted redirect adapter.
3. Set the following on the intended test deployment:

| Variable | Value |
| --- | --- |
| PAYMENT_PROVIDER | paystack |
| PAYSTACK_SECRET_KEY | The account's actual test secret key |
| PAYSTACK_LIVE_ENABLED | false |
| NEXT_PUBLIC_APP_URL | The exact HTTPS origin of this deployment |

4. Set the dashboard **test webhook URL** to that deployment's origin followed by **/api/webhooks/paystack**. For the production-domain test environment it is https://nowww.co.za/api/webhooks/paystack. An isolated preview must use its own origin, test credentials and isolated migrated database. Paystack signs events with the same secret key; there is no separate webhook signing credential to obtain. NOWWW supplies the return URL when it initializes a transaction.
5. Redeploy after changing environment variables. Verify an approved real merchant order with provider test cards, a matched signed payment event, authenticated return, abandon/retry, duplicate callbacks and refund handling. A return URL or configured key alone is insufficient evidence. Keep live charging disabled until account activation and review of the full customer journey.

The Vercel connector returned 403 for the intended **om3gaholdings-projects** scope on 9 October; external configuration/deployment remains blocked by project access. Repository removal does not change deployed environment variables or cancel any account the founder may have created independently.

## Primary references checked

- Paystack South African payment methods: https://paystack.com/za
- Paystack keys and webhook dashboard instructions: https://support.paystack.com/en/articles/2123458
- Paystack account activation: https://support.paystack.com/en/articles/2125506
- Paystack webhook signature: https://paystack.com/docs/payments/webhooks/
- Payfast custom integration: https://payfast.io/integration/custom-integration/
- Payfast sandbox credentials: https://support.payfast.help/portal/en/kb/articles/why-am-i-getting-a-merchant-id-merchant-key-error-20-9-2022
- Ozow current API quick start: https://hub.ozow.com/getting-started/quick-start/
