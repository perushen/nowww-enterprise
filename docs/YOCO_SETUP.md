# Yoco hosted checkout

Yoco is integrated as an optional payment provider in the existing approved-order checkout. This change does not switch the deployed provider, register an external webhook, deploy the migration or enable live payments. Existing Stripe and Paystack attempts retain their original provider.

## Exact setup inputs

1. Apply the additive `20261009_yoco_attempt` migration to the intended environment with `npx prisma migrate deploy` before running the new server code. Test the upgrade in a disposable database first; never use `db push` or `migrate dev` on production.
2. Get the **Test secret key** from [Yoco → Checkout API integration → How to connect → Test keys](https://app.yoco.com/manage/yoco-connect/integration?name=checkout_api). Do not paste credentials into chat, issues or source files.
3. Set the following server environment variables in [NOWWW's Vercel environment settings](https://vercel.com/om3gaholdings-projects/nowww-enterprise/settings/environment-variables), initially for the approved test environment:

| Name | Value / source |
| --- | --- |
| `PAYMENT_PROVIDER` | `yoco` |
| `YOCO_SECRET_KEY` | Actual Yoco **Test secret key**, beginning `sk_test_` |
| `YOCO_WEBHOOK_SECRET` | Actual `whsec_...` secret returned when registering this Checkout API webhook |
| `YOCO_LIVE_ENABLED` | `false` |
| `NEXT_PUBLIC_APP_URL` | The environment's exact HTTPS origin; production is `https://nowww.co.za` |

4. Once the route is deployed, [register a Checkout API webhook](https://developer.yoco.com/api-reference/checkout-api/webhooks/register-webhook) using the same account's API key. Endpoint: `POST https://payments.yoco.com/api/webhooks`, bearer authentication. For production, the **request body** is:

```json
{
  "name": "nowww-checkout",
  "url": "https://nowww.co.za/api/webhooks/yoco"
}
```

For staging, use that deployed HTTPS origin followed by `/api/webhooks/yoco`. Save the response's `secret` directly in `YOCO_WEBHOOK_SECRET`; it is shown only once. The API secret and webhook signing secret are different credentials. Register only the intended endpoint; check existing webhooks before creating duplicates. Redeploy after setting secrets.

5. Complete a Yoco-hosted test payment for an explicitly approved, actual merchant order and confirm that the matched signed event reaches NOWWW. Credential presence or a successful return URL is not proof. Health must report `paymentProvider: "yoco"`, `paymentMode: "test"`, `yocoWebhookProven: true` and a receipt timestamp. Other readiness gaps still block the demo.

## Customer and channel behaviour

- Order amounts and approved reward discounts come from stored integer ZAR cents. Yoco refuses payments below **R2.00**. Proposal or unapproved merchants cannot be charged.
- Web, mobile and Noah's linked WhatsApp flow use the same persistent attempt and existing explicit order approval. Card details are entered only on Yoco's hosted page.
- Links go through an opaque `https://nowww.co.za/pay/yoco/...` capability. The page exposes no customer/order details, creates no transaction on GET, refuses closed orders, and forwards only to `https://c.yoco.com`. It serves a real HTML document with `strict-origin-when-cross-origin`, rather than an HTTP redirect, so Yoco sees the verified website origin. Native/WhatsApp customers can open this page without a web sign-in; receipt status still requires the owning account.
- The return screen reads `/api/checkout/yoco/confirm?booking_id=...` as the signed webhook settles the order. It never trusts `success=true`, checkout status or a query string as proof of payment. Refunds are shown separately from paid orders. Mobile reads the authenticated order state after return.
- A `webhook:yoco:test` heartbeat cannot establish live readiness. Unknown checkouts, invalid signatures, mismatched amounts/modes and unrelated events cannot prove this integration is ready.
- Test money is excluded from real rewards and merchant/General payouts. Yoco integration does not add automated transfers, marketplace split payments or merchant payout APIs. Settlement obligations remain in the existing ledger and must be reconciled to approved payout operations.

## Retry and refund boundaries

Yoco expires idempotency keys after **24 hours**. NOWWW persists a random request key, original amount, callback origin and account-key fingerprint before POSTing. It retries an uncertain checkout/refund only with the same payload/key and stops after **23 hours**, leaving time for clock/network differences. Expired or mismatched outcomes go to the payment review queue; never create a second order/payment to work around them. A saved checkout is reused without opening another checkout.

Key/account changes, even in the same mode, block financial retries of existing attempts. Reconcile those attempts with Yoco before rotating or switching accounts. Preserve access to the account and signing secret that owns outstanding payments and refunds.

Full refunds use the original checkout and full charged cents. An API response accepting a refund remains pending until the signed full refund event matches the amount, currency, mode and checkout. Partial, failed or mismatched refunds require operator review. Signed payment after cancellation retains cancelled fulfilment and requests the original amount back; it never reopens dispatch.

**Yoco does not support refunds for test-mode transactions.** A test cancellation records this limitation for review; it does not claim money was refunded. Synthetic refund events in automated tests verify NOWWW's state/ledger handling only. Real refund proof requires a separately approved small live payment and actual refund. Therefore Yoco sandbox alone cannot satisfy the full refund evidence gate or an operational TRL 7 demonstration.

The Checkout API has no documented checkout-status GET endpoint. Missing payment callbacks require Yoco/provider reconciliation and delivery troubleshooting, rather than an invented polling API or automatic recharging. The webhook returns retryable failures for database/transient processing errors, and permanently mismatched signed events enter operator review.

## Review before release

Run the unit suite, web/mobile checks, build and disposable-Postgres migration/integration CI. Then demonstrate on the exact candidate deployment:

1. Real authorised merchant/inventory → editable Noah cart → explicit approved quote → one Yoco hosted checkout.
2. Test success and decline; lost return connection; reload/retry; wrong account cannot read the receipt.
3. Signed confirmation for the same order, exact amount and current mode; repeat callback and simultaneous checkout clicks cannot duplicate the ledger or provider checkout.
4. Open the forwarded link from a physical phone and WhatsApp, then verify merchant preparation, collection/delivery and customer receipt using the existing journey.
5. Before live activation, verify `nowww.co.za` under Yoco **How to connect → Verified Domains** and confirm account eligibility, funds settlement and commercial terms with Yoco. Obtain founder approval for production deployment, live charging and any small live refund test. Only then configure live credentials and set `YOCO_LIVE_ENABLED=true`.

Use [END_TO_END_DEMO.md](END_TO_END_DEMO.md) and its evidence manifest for the full solution. Engineering tests and DNS/credential configuration do not establish a successful live checkout, operational readiness or TRL certification.

## Authoritative contracts checked 9 October 2026

- [Accepting payments](https://developer.yoco.com/guides/online-payments/accepting-a-payment)
- [Checkout creation](https://developer.yoco.com/api-reference/checkout-api/checkout/create-checkout)
- [Checkout refunds](https://developer.yoco.com/api-reference/checkout-api/checkout/refund-checkout)
- [Webhook signatures](https://developer.yoco.com/guides/online-payments/webhooks/verifying-the-events)
- [Authentication and test refund limitation](https://developer.yoco.com/docs/checkout-api/authentication)
- [Sharing checkout links from WhatsApp/email](https://developer.yoco.com/docs/checkout-api/sharing-checkout-links)
- [24-hour idempotency retention](https://developer.yoco.com/docs/checkout-api/idempotency)
- [Testing and R2.00 minimum](https://developer.yoco.com/docs/checkout-api/testing)
