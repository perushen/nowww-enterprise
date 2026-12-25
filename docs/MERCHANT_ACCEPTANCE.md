# Merchant acceptance while provider approval is pending

Use this for the named operator and the agreed first merchant. It builds on
[PILOT.md](PILOT.md) and does not approve a business, activate a proposal or
establish TRL 7. Both current public pilot stores were still proposal-only in
the read-only catalogue check on 12 October 2026. Their displayed products and
indicative prices are not evidence of agreement, availability or approved stock.

## Read the current account before changing anything

Run `node --import tsx scripts/merchant-preflight.mts`. It reads only the public
catalogue by default and returns `BLOCKED` until existing merchant and operator
sessions are available. Bind these values in the execution environment, never
in chat, repository files or a committed report:

- `SMOKE_BASE_URL`: the deployed HTTPS origin or a local loopback origin.
- `MERCHANT_ACCEPTANCE_TOKEN`: an existing merchant's Supabase access session.
- `MERCHANT_ACCEPTANCE_OPERATOR_TOKEN`: the named operator's existing access session.
- `NEXT_PUBLIC_SUPABASE_URL`: that deployment's public storage origin.

The script uses GET only. It creates no accounts, changes no stock/prices,
issues no document links, approves no documents and makes no payment requests.
It refuses redirects while carrying sessions. Reports omit owner details,
document names, coordinates, prices, signed links and tokens. Sessions expire;
an HTTP failure is a blocker, not an empty catalogue. Only controlled public
product-image paths are fetched, without bearer credentials. A logo or local
illustration never counts as a merchant upload.

Authenticated checks cover the actual pickup pin and door-verification flag,
application/proposal state, latest required upload records and operator link
receipts, available confirmed prices, the complete public shelf matching the
merchant dashboard, at least one complete, size-bounded JPEG, PNG or WebP container served from the
configured bucket under the current authenticated merchant and product path,
with its declared MIME, extension and container structure agreeing, and
operator/storage role alignment. This does not decode the image or prove that
it depicts the correct product: the real device upload and visual storefront
check remain mandatory. An incomplete public
shelf (including the endpoint's 300-product cap) fails closed. Passing returns
`CHECKS_PASSED_UAT_REQUIRED`; it cannot establish physical activity or prove
an uploaded document is genuine. Opening a document is deliberately left to
the human operator, because the existing link endpoint records a review receipt.

## Execute the human steps against the merchant's own account

1. Record business agreement and name the operator. The business confirms the
   actual catalogue, prices, availability, collection times and pickup address.
   Keep these private records with the operator; do not publish personal data.
2. A proposal owner uses `/onboard/customer`, then the operator links that
   existing account at `/admin/approvals`. Registering the proposal owner as a
   second merchant would create a second store. Other new merchants use
   `/onboard/merchant`.
3. Upload the actual CIPC/business registration, owner identity document and
   bank document at `/merchant/documents`. Confirm each appears on the account's
   checklist. The operator opens each latest file from `/admin/approvals`, checks
   the object is readable, inspects it and records the approval decision. A tick
   or issued link does not establish validity. Licensed services need their
   additional licence review.
4. If upload fails, inspect **Apply Supabase policies → status**. Apply the
   existing reviewed storage policies through its documented workflow only;
   the status must show no product-image/onboarding policy gaps. An existing
   migration file must not be changed to silence an error. Retry the actual
   upload rather than approving an absent document.
5. Save the actual pickup pin in `/merchant`. Someone stands at the shop door;
   the operator confirms it at `/admin/approvals`. A geocode is not door proof.
6. Import the merchant-approved CSV or enter products. New products remain
   hidden until checked. Check name, aisle, price and current availability,
   then publish only the checked items. Confirm proposal prices explicitly;
   the existing go-live action hides every still-unconfirmed product.
7. Upload an actual merchant product photo on a phone. Open that product's
   storefront in light and dark; the photo must show, its aisle/price must match,
   and hidden products must stay hidden. The upload strips photo location data.
8. Rerun the read-only audit. Resolve every failed check without inventing data
   or weakening the existing proposal, document, pricing or approval gates.
   The existing typed store-name activation is performed only by the operator
   after agreement and readiness; this audit never performs that action.
9. Rehearse a staffed preparation and physical collection/delivery using the
   approved test environment. Preserve private timestamps and redacted journey
   references. Record actual handset/storage observations separately from
   automated results. Paystack transaction and payout proof remain separate.

## Acceptance record

The private operator record needs the deployment commit, date/time, participant
roles, business-agreement reference, document-read/decision timestamps,
shop-door pickup confirmation, catalogue version approved by the business,
real photo upload and storefront checks in both themes, redacted staffed
journey reference, observed preparation/handover, incidents and audit result.
Do not store identity documents, names, phone numbers, private addresses,
handover codes, provider credentials or session tokens in a Git issue/report.

Local verification with a disposable `nowww_ci` database:

```bash
node --import tsx --test tests/merchant-readiness.mts
NOWWW_INTEGRATION_TEST=1 node --import tsx --test tests/integration/merchant-readiness-postgres.mts
```

The integration fixture is labelled synthetic and rolls back completely.
It proves PostgreSQL field/readiness behaviour, not live Supabase storage,
merchant agreement, physical handover or provider approval.
