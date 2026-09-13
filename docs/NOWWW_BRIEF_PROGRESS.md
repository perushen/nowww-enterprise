# NOWWW agentic commerce brief — progress and handover

State as of 13 September 2026, `main` at the commit that updates this file. Every item below marked
shipped is deployed to https://nowww.co.za and covered by the test suite
(`npm run ci`: typecheck, lint, 301 tests, build).

## Shipped

| Brief section | What exists now |
|---|---|
| Explore 2.0 | `/explore` replaces the old marketplace list (`/feed` and `/category/*` redirect). 16 categories with subcategories (`lib/explore/taxonomy.ts`), placed from what merchants actually stock, never assigned by hand. Five time-of-day shortcuts with the full map behind "More" (`lib/explore/moment.ts`). |
| Explore 2.0 · search | One box searches every nearby shelf for products, plus store names, categories and described problems ("my car won't start" → Battery, Roadside, Tow Truck, Mechanics). Every word must match as a word, so "chips" never finds microchips (`lib/explore/match.ts`). |
| Explore 2.0 · intents and missions | "I need…" entry points and four multi-store plans (braai, date night, birthday, car trouble). Each step shows whether anything is listed near the customer; "Plan with Noah" opens the conversation in place (`lib/explore/missions.ts`). |
| Explore 2.0 · category pages | `/explore/[slug]` with section chips (`?sub=` in the address), the category's own search prompt, regulated-goods notices (pharmacy: no scheduled or prescription medicines), direct journeys for Mobility, and honest empty states with Ask Noah and "List your business". |
| Explore 2.0 · merchant object | One adaptive listing with four emphases: commerce, service, location, urgent. The reason line is only ever measured or counted ("Featured on NOWWW", "Closest to you", "3 items in Fast Food"). No ratings, popularity or ETAs. |
| Explore 2.0 · safety | Official emergency numbers (10111, 10177, 112) in their own panel, visibly separate from private providers, which are labelled commercial services, not emergency response. |
| Noah in Explore | The same engine as home and `/agent` (`use-noah.ts`), not a second assistant. Explore passes context (the category or plan the customer chose) with each message. |
| Location listings | Listings show only stores that can deliver to the customer's point: estimated road distance within the pilot's 50 km trip limit, the same limit the quote enforces. Device location, manual address, or "browse every store". |
| Brand logos | Every logo converted to white-on-black monochrome (`scripts/build-mono-logos.mts`) and contained in its tile without clipping. Brand use is on the owner's instruction. |
| Proposal storefronts | Labelled "Proposal storefront for 6 month pilot." on listings, storefronts and Noah's basket. They can never take a card or post to the ledger. |
| 3. First-page redirect bug | Fixed. Typing on the home page no longer navigates. The panel becomes the conversation in place; home and `/agent` share one engine (`components/agent/use-noah.ts`, `noah-thread.tsx`). |
| 3. Regex hijack | Removed. Rides were diverted to `/ride` by a pattern match before Noah read them. |
| 4 / 31A. Noah reasoning | Live on Vertex AI (`gemini-2.5-flash`), authenticated by Workload Identity Federation with no stored key. Reasons across products, rides and parcels; resolves "the airport" by region; refuses to guess allergens; the server validates every product id and sets every price. |
| 6 / 7. Context engine | `lib/context.ts`. Time of day in Africa/Johannesburg drives greetings, intent chips and Explore shortcuts; South African public holidays and key occasions lead the suggestions when near. |
| 14 / 31E. Safety | `lib/safety.ts`. Checked before the catalogue and before any model. Emergency and unsafe intents get SAPS 10111, EMS 10177, 112, and share-my-location; never products; never a claim that help was sent. |
| 19. Motion | Thinking states in words, stopping at the last step; `prefers-reduced-motion` respected. |
| 26. Location | Device location wherever standing here answers the question; manual entry always available; coarse fixes flagged. |
| 8–11 (partial) | Aisle-based storefronts, featured merchant (FreshStop at Astron Umkomaas), server-priced review-and-pay for the marketplace basket. |

## Not yet built, and why

These are real gaps, not oversights. Several need data or partners that do not exist yet, and the
brief rules out faking them.

| Brief section | Blocker | Honest path |
|---|---|---|
| Explore categories without merchants | Only Food & Drink, Grocery, Fresh Produce, Pharmacy and Home (firelighters) have listings. Automotive, Services, Beauty, Travel and the rest show honest empty states. | Onboard real merchants per category; the structure, pages and matching are ready for them. |
| Explore search at scale | Search runs in the browser over every nearby shelf, fine at pilot size (a few hundred products). | Move to a server search endpoint once catalogues reach thousands of items. `components/explore/use-explore-data.ts` is the seam. |
| 8 / 9. Ratings, "Popular", "Trending", delivery ETA on cards | No reviews, order history or live courier data exist. Showing them would be fabricated social proof. | Fill from real orders once the pilot runs; ETA from the real route at quote time. |
| 12. Flights and hotels | No inventory or booking partner. Noah gives suggestions only. | A partner API (for example Duffel in test mode) once a key is provided. |
| 6. Weather | Needs a forecast source. Open-Meteo is free and keyless. | Small addition to `lib/context.ts`, called only when a location is known. |
| 6. Sports fixtures | Needs a fixtures feed. | Licensed fixtures API, or an operator-maintained events table. |
| 13. Control Panel | Not started. Orders, profile and addresses are separate pages. | Consolidate under one account area; memory controls (16) belong here. |
| 14. Private security / trusted contacts | No armed-response partner; no stored contacts. | Partner integration; contacts table with explicit consent. The UI says NOWWW cannot dispatch. |
| 21 / 22. Formal accessibility and performance audits | Not run end to end. | Axe and Lighthouse passes on home, Explore, storefront, review and Noah. |

## Operational items still open

1. **Merchant and driver accounts.** Register a merchant and a driver on different emails, then run `scripts/wire-pilot-accounts.mts`. The script re-points FreshStop, so do not run `--merchant` against an unrelated business account.
2. **Pickup pins.** All five pilot stores sit on unconfirmed coordinates (`pickupVerified: false`). A merchant pressing "Use my location" at their own door is the cleanest fix. Listing distances depend on these.
3. **Recovery sweep cadence.** Vercel Hobby limits cron to daily. Either upgrade to Pro, or add GitHub repository secrets `NOWWW_APP_URL` and `NOWWW_CRON_SECRET` so the committed workflow runs every five minutes.
4. **Vertex project.** Runs on `project-fb33b41f-e2ec-4b41-93f`. The org project `nowww-508209` has no billing account. Move before real customer volume.
5. **Stripe** is on test keys. Switching to live also requires `NOWWW_LIVE_TRANSPORT=true`, or every delivery and ride quote will refuse; health reports this.
6. **Local development logos.** The local dev server's catalogue returns no logos while production does. Likely a stale local Prisma client or a different local database; run `npx prisma generate` and check the local `DATABASE_URL`.

## Working on this without the development laptop

The code is all on GitHub (`main`). What stays on the laptop: `.env` (database URL and secrets),
the authenticated `gcloud` and Vercel CLIs, and the browser session. Reading, reviewing and writing
code can happen anywhere with the repository; deploying, running migrations or seeding needs those
credentials, which should not be copied around casually.
