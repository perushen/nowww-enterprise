# Official merchant website evidence — 11 October 2026

> **Pilot scope update — 11 October 2026:** Halal certification is not a general FreshStop/Food Lover’s pilot or demo gate. Certified halal commerce is DEFERRED until an approved halal butcher is onboarded. The default demonstration is a mutton curry for eight without a halal claim. Earlier requirements for general certification are superseded; evidence remains required for any explicitly requested dietary claim, or Noah must report it as unavailable. Merchant consent, current stock/prices, payment, fulfilment and release evidence remain mandatory. See [scope and acceptance rules](HALAL_SCOPE_DEFERRAL.md).

## Result

Obtained **123 public promotional offer records** from four official assets, with exact source links, SHA-256 hashes, page references, pack descriptions, integer ZAR cents, deal quantities and validity windows. These are a partial published promotions set, not a complete SKU catalogue or stock feed.

| Source | Captured offers | Validity | Status on 11 October |
| --- | ---: | --- | --- |
| Food Lover's KZN regional leaflet, pages 1–3 of 8 | 57 | 12–18 October 2026 | Future advertised offers |
| Food Lover's Arbour Crossing leaflet, pages 1–2 of 2 | 32 | 5–11 October; six rows have narrower single-day windows | 26 in-date advertisements; six expired |
| FreshStop KZN image 1 | 17 | 31 August–20 September 2026 | Expired |
| FreshStop KZN image 2 | 17 | 31 August–20 September 2026 | Expired |

Files: public-merchant-offers-20261011.json contains provenance and structured records; public-merchant-offers-review-20261011.csv is a review export. **Do not feed this CSV into the operational product importer.** It intentionally keeps bundles, mixed offers and weighed products intact instead of inventing single SKU prices. No runtime module loads these files.

## Retrieval and verification

Used official pages https://foodloversmarket.co.za/specials/ and https://freshstop.co.za/fresh-deals/ plus their own published frontend display requests. Food Lover's public specials display returned regional/store promotional assets including the next-week KZN PDF. FreshStop's public KZN display returned two images; visual inspection of their printed footer established that both expired on 20 September. Public display requests are not an authorised merchant stock, order or payment integration. No login, private endpoint, tracking API, bypass, signup or message was used.

Downloaded the four linked assets. Visually checked all five captured Food Lover's PDF pages using Poppler PNG rendering and both FreshStop images. The Food Lover's Arbour PDF is image-only, so text extraction alone could not establish its offers. Neither PDF is republished here; source URLs and hashes preserve auditability. Source metadata timestamps or URL upload dates were not substituted for printed promotional validity.

Validated all 123 JSON/CSV rows: unique IDs; strictly positive integer cents and offer quantities; valid ISO dates; per-offer windows inside source windows; correct future/in-date/expired classification at the capture date; exact JSON-to-CSV amount/quantity agreement; and **zero eligible checkout rows**. All rows retain merchantSku=null, stockQuantity=null, branchPriceConfirmed=false, merchantApproval=false, halalStatus=NOT_VERIFIED and checkoutEligible=false. This validation is data integrity evidence, not operational integration evidence.

## Official branch facts

- FreshStop Umkomaas Fuel N All: https://freshstop.co.za/store/umkomaas-fuel-n-all/ lists 117 Craigieburn, Umkomaas and 24-hour opening. Its official map link publishes latitude -30.2097546 / longitude 30.7607598. These are published listing coordinates, not a reviewed pickup pin. This listing did not establish that Crispy Chicken or other chain hot-food menus operate at this branch.
- Food Lover's Arbour Crossing: https://foodloversmarket.co.za/stores/kwazulu-natal/food-lovers-market-arbour-crossing/ lists Shop 38, Arbour Crossing Retail Centre, Arbour Road, Umbogintwini, eManzimtoti, KwaZulu-Natal 4126; phone 031 904 2228; email arborcrossing@fnv.co.za; Monday–Saturday 08:00–18:00 and Sunday 08:00–17:00. This is a candidate local branch source, not founder-approved pilot selection or merchant onboarding.

No listed trading hours establish NOWWW service hours or delivery coverage. No public map coordinate automatically grants collection access.

## Safe use in Noah and the proposal

Use the 57 next-week regional rows as publicly sourced planning references for 12–18 October, with the advertised bundle and scope clearly stated. The retailer specifies selected KZN stores; regional publication does not prove the offer applies to a chosen branch. Page 3 butchery offers exclude Malvern. Branch-specific Arbour offers are only valid through their exact window; its Monday, Thursday and Friday deals had already expired at capture. Do not flatten a multi-buy into a single-item price or imply a mixed offer's variants are interchangeably stocked.

Next week's packet includes produce, chicken, lamb, beef and some pantry products. It does **not** establish a complete mutton curry basket, a mutton SKU, spices, current pack weights, certified halal meat, or all missing ingredients. Lamb must not silently replace mutton. Ground beef packaging on the two leaflets indicates soya; preserve that distinction and seek complete allergen evidence before dietary claims.

All FreshStop extracted amounts are historical references. Even though the website currently serves these assets, their printed September expiry prevents presenting them as current October specials.

Food Lover's official FAQ https://foodloversmarket.co.za/faqs/ lists Access Park and Lenasia as halal-certified butcheries. It does not establish halal certification for Arbour Crossing or every KZN product. It also says the chain does not itself provide delivery and identifies limited OneCart branches; that statement does not establish NOWWW delivery permission, coverage or fulfilment.

## What remains before an actionable pilot cart

1. Select and obtain participation approval from the actual branch, including catalogue reuse/collection arrangements.
2. Obtain its SKU/variant catalogue and current prices, weights, stock and reservation/refresh process. Public promotions can support price research but cannot set transactional truth.
3. Verify allergen information, approved substitutions and collection/service-area details. Dietary certificates are required only for explicitly claimed or requested restrictions; halal-certified commerce is deferred until butcher onboarding.
4. Map reviewed merchant data into the existing catalogue using a dry-run import, then explicitly confirm pricing/stock through authorised controls.
5. Keep proposalOnly enabled until the integration and operational release gates pass; the existing illustrative 215-item Food Lover's seed has not been converted into verified merchant data by this evidence collection.
6. Complete hosted authentication/schema checks, sandbox payment/webhook/reconciliation, merchant/driver delivery rehearsal, recovery/monitoring and independent release review. Paystack remains pending; no provider changes.

No application code, design, production settings, database/catalogue record, price confirmation, merchant approval, charge, customer message, hosted migration or deployment was changed by this research package. TRL 6 VERIFIED, TRL 7 PILOT READY and TRL 7 DEMONSTRATED remain unestablished.
