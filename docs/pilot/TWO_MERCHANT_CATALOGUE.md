# FreshStop and Food Lover's Market pilot proposal

> **Pilot scope update — 11 October 2026:** Halal certification is not a general FreshStop/Food Lover’s pilot or demo gate. Certified halal commerce is DEFERRED until an approved halal butcher is onboarded. The default demonstration is a mutton curry for eight without a halal claim. Earlier requirements for general certification are superseded; evidence remains required for any explicitly requested dietary claim, or Noah must report it as unavailable. Merchant consent, current stock/prices, payment, fulfilment and release evidence remain mandatory. See [scope and acceptance rules](HALAL_SCOPE_DEFERRAL.md).

Scope: FreshStop (`vendor_freshstop_umkomaas`) and Food Lover's Market (`vendor_foodlovers_proposal`) only. Public browse, individual storefronts, Noah product selection and WhatsApp use this default scope. Other vendors and historical orders are retained. `NOWWW_PILOT_MERCHANT_SCOPE=all` explicitly restores wider discovery; it is used by legacy synthetic CI fixtures. Dedicated scope tests unset it and verify the production default.

## Catalogue provenance

FreshStop's existing proposal uses chain menu prices, not merchant-confirmed branch pricing. Food Lover's existing 200+ item range is **invented illustrative proposal data**, not the merchant's catalogue. Every seeded price remains unconfirmed. Neither proposal may accept orders or payments. A proposal demonstration must introduce this limitation before showing products. It is not an end-to-end commerce or TRL demonstration.

Official review sources, checked 10 October 2026:

- Food Lover's store-specific specials: https://foodloversmarket.co.za/specials/ . Requires a selected store; public promotions do not prove branch stock or fulfilment availability.
- FreshStop Umkomaas Fuel N All: https://freshstop.co.za/store/umkomaas-fuel-n-all/ . Public branch information does not approve merchant participation or verify inventory.

No current merchant-authorised Food Lover's catalogue was available during this change. No public prices were scraped or represented as verified inventory. Supplier halal certification is not established by the illustrative product names.

## Prepare the Food Lover's proposal

`node --import tsx scripts/seed-foodlovers-store.mts` is a dry run by default and requires no database credentials. It reports the illustrative range and leaves an unspecified branch unlocated. Address/latitude/longitude must be supplied together when a real branch is selected; pickup remains unverified.

After the database target and release are approved, an authorised operator can apply with `NOWWW_PROPOSAL_SEED_CONFIRM=vendor_foodlovers_proposal node --import tsx scripts/seed-foodlovers-store.mts --apply` using private environment configuration. Do not put credentials in the command line or chat. Applying is one serializable transaction and refuses operational vendors, confirmed products, product IDs belonging to another merchant and non-merchant user identities. Only orphaned `fl_` proposal rows are withdrawn. No application of this seed was performed in this work package.

## Replace illustration with the merchant's actual catalogue

Give the chosen branch `foodlovers-merchant-template.csv`. It deliberately contains no invented products or prices. The branch supplies exact SKU/pack names, ZAR prices, supported category (`Grocery` or `Food`), availability, description and shared aisle. Keep the source file, branch, confirmation date, merchant consent as evidence; require dietary certificates only for claimed or explicitly requested restrictions. Stock counts require the existing stock controls separately; CSV availability is not an inventory reservation.

An authorised merchant signs in at `/merchant` and uses the existing catalogue import. `POST /api/vendors/products/import?dryRun=true` validates before writing. The API rejects malformed rows and duplicate names and commits all new products in one transaction. Existing proposal names cannot silently be overwritten by this add-only API: explicitly review/update or withdraw those proposal rows before adding colliding real names. Confirmed pricing and dietary evidence must be reviewed using existing merchant/admin controls, not inferred from CSV text.

Keep `proposalOnly` enabled until merchant approval, real branch pickup, catalogue pricing/inventory, sandbox lifecycle, operational review and release gates pass. Paystack account verification remains an external pending dependency; no payment provider was replaced in this change.

## Official website acquisition — 11 October 2026

The public-source research is now completed: see [official website evidence](OFFICIAL_MERCHANT_WEBSITE_EVIDENCE_20261011.md), [structured offers](public-merchant-offers-20261011.json) and [review CSV](public-merchant-offers-review-20261011.csv). Captured 57 Food Lover's KZN advertised offers for 12–18 October, 32 Arbour Crossing offers for 5–11 October (including six already-expired single-day deals), and 34 FreshStop historical offers whose printed validity ended 20 September. Date/region/bundle conditions are retained. This supersedes only the earlier statement that no public prices were obtained; public promotions still do not prove branch stock, merchant consent, certified halal status or purchasable inventory. All 123 rows remain excluded from checkout. The 215-item illustrative seed and hosted database remain unchanged. This review CSV intentionally cannot be used as the six-column operational import.
