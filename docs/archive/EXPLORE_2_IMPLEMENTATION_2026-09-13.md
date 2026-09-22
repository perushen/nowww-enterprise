# NOWWW Explore refinement — 13 September 2026

This implementation builds on the existing Explore 2.0 release. It preserves the NOWWW logo, navigation, Outfit typography, teal accent and light/dark themes.

## What changed

- Eight broad category entry points are immediately visible, with all 16 available on expansion. Time-of-day shortcuts update on the minute and when returning to the tab.
- Category pages have their own colour, vocabulary, subcategories and listing variants. Business and product/offerings views share search, an Under R100 filter and price/distance sorting. Filters, expanded categories, selected plans and searches persist in the URL and browser history.
- Search crosses the fetched merchant catalogue rather than requiring a merchant first. A merchant-name search also exposes its relevant products. Filtered merchant previews respect the selected product/price constraints.
- An interactive plan composer connects braai, date-night, birthday and car-trouble needs to relevant categories. Steps distinguish listed businesses, pilot previews, missing supply and route/quote actions. Plans do not promise one multi-merchant checkout.
- Merchant presentations adapt to commerce, services, locations and urgent assistance. Logo proportions are preserved; missing imagery has an explicit fallback. Pilot previews cannot add products or open checkout from Explore or their storefront.
- Browse-without-address persists for the browser session. The catalogue cache is address-scoped, short lived and refreshed on focus/retry. Loading, missing-location and unavailable-listing states remain distinct.
- Restored the missing Mapbox address suggestion effect. Picking an address carries its coordinates to Explore and order review; editing the address clears stale coordinates.
- Basket additions require a stable merchant ID and enforce the server's merchant/category/quantity boundaries. Conflicts retain the original basket and show review/clear guidance. Delivery/collection survives the storefront-to-review-to-sign-in handoff.
- Checkout fetches exact selected product IDs instead of searching the globally capped 250-item discovery catalogue. Existing availability, merchant approval, pricing, signature and confirmation rules remain in force.
- Estimated distance/coverage is labelled accordingly, with radius checks performed before display rounding. No invented ETA, rating, opening-hours, promotion or availability claims were added.
- Noah preserves category/mission context through conversation and original request context/budget through retry.

## Main files

- `components/explore/explore-home.tsx`, `category-map.tsx`, `mission-composer.tsx`: entry points and connected plans.
- `components/explore/category-view.tsx`, `use-explore-filters.ts`: category browsing and URL state.
- `components/explore/merchant-object.tsx`, `product-object.tsx`, `merchant-objects.module.css`: adaptive listings and previews.
- `lib/explore/match.ts`, `moment.ts`, `components/explore/use-explore-data.ts`: matching, ranking, timing and cache.
- `components/marketplace/storefront.tsx`, `catalogue.tsx`, `lib/store.ts`, `app/order/page.tsx`: basket and review continuity.
- `app/api/vendors/catalog/route.ts`, `lib/agent-commerce.ts`, `components/map/address-search.tsx`: catalogue coverage, checkout eligibility and addresses.
- `components/agent/use-noah.ts`, `app/globals.css`: conversation continuity and responsive styling.

## Verification

- Final production build, explicit web TypeScript, full ESLint and mobile TypeScript passed.
- Full regression suite: 319 passed, zero failed. Includes new basket-boundary, exact-ID checkout, coverage-boundary and discovery regression tests. Some existing notification tests emit mock-adapter warnings while passing; these are not evidence of real push delivery.
- Production-preview browser checks passed for all-category expansion, plan selection/reload, cross-store milk search, view/price/sort persistence, browser Back, and pilot storefront checkout restrictions.
- No horizontal overflow at 320, 390, 768 or 1440 pixels in the checked category flow; no browser runtime errors were observed.
- Live Mapbox suggestions returned for Umkomaas; explicitly choosing a suggestion updated Explore location.
- Browser-only isolated catalogue fixtures verified that a second merchant is refused visibly while retaining the original basket. No production fixtures or orders were created.
- A final browser-only simulated conversation verified that a Date night mission remains in Noah follow-up context. Final mobile light/dark screens were visually inspected after the contrast fix.
- Noah retry was verified in an isolated real React/browser harness, including matching payloads and history, replacing the last attempt and clearing it on reset.

## Current supply and honest limits

The configured catalogue observed on 13 September contained five proposal-only storefronts and zero active trading merchants. The interface is ready to review; that observation does not establish an operating marketplace or pilot readiness.

- Service-only businesses with no available product rows remain excluded by the current catalogue endpoint. Appointment availability, service-provider scheduling and live service booking need a proper provider/capability model.
- Discovery fetches at most 60 merchants and 300 available products per merchant. Larger supply needs server-side paginated/search queries. Exact checkout IDs no longer inherit the 250-item discovery cap.
- Ratings, opening hours, offers, verified response times and personalised/weather ranking are not supplied by this catalogue and are not invented by the UI.
- Live commerce still needs merchant activation, merchant-confirmed prices/stock/pickup addresses, approved operating coverage, driver readiness and real payment/webhook/fulfilment acceptance tests.
- A mission is a plan across categories; transactions remain separate per merchant and supported commerce type.
- Browser responsive/keyboard checks are targeted verification, not a WCAG certification or real-device transport test.

## Release / continuation

- Source release: `c0d87eb`, pushed to `main` on 13 September 2026.
- Vercel deployment: `dpl_x5C9meMzDUgitKkTBJ1YdKg9UkGF`, READY under `om3gaholdings-projects`.
- Browser-verified interactive Explore on `https://nowww.co.za/explore`, `https://www.nowww.co.za/explore` and `https://nowww-enterprise.vercel.app/explore`: 200, all 16 categories expand, no runtime errors observed.
- Post-release health: database up, configured integrations present, Stripe test mode, enterprise readiness `NOT_VERIFIED`. These health flags do not substitute for real provider/device acceptance.

No database schema migration or merchant activation is required by this change. No remote data cleanup was performed. Deploy through the existing `nowww-enterprise` Vercel project under `om3gaholdings` and verify `/explore`, a category route, merchant preview, both custom domains and `/api/health` afterward. Preserve the existing live transport/payment gates.

Next: onboard and approve the first genuine merchant, confirm catalogue prices and pickup location, complete test checkout/webhook and real-device fulfilment acceptance, then extend service supply and appointment capabilities against an explicit data model. See the current operational handovers for the separate platform release gates.
