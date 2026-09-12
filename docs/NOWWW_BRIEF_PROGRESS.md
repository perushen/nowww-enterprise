# NOWWW agentic commerce brief — progress and handover

State as of 12 September 2026, `main` at the commit that adds this file. Every item below marked
shipped is deployed to https://nowww-enterprise.vercel.app and covered by the test suite
(`npm run ci`: typecheck, lint, tests, build).

## Shipped in this pass

| Brief section | What exists now |
|---|---|
| 3. First-page redirect bug | Fixed. Typing on the home page no longer navigates. The panel becomes the conversation in place; heading steps back; composer stays for follow-ups. Home and `/agent` share one engine (`components/agent/use-noah.ts`, `noah-thread.tsx`). |
| 3. Regex hijack | Removed. Rides were diverted to `/ride` by a pattern match before Noah read them, which is why "the airport tomorrow at 6am" landed in a destination box. |
| 4 / 31A. Noah reasoning | Live on Vertex AI (`gemini-2.5-flash`), authenticated by Workload Identity Federation with no stored key. Reasons across products, rides and parcels; resolves "the airport" by region (King Shaka from KZN, O.R. Tambo from Gauteng); refuses to guess allergens; server validates every product id and sets every price. Broad requests now return options plus one narrowing question. |
| 6 / 7. Context engine | `lib/context.ts`. Time of day in Africa/Johannesburg drives greeting and 4–6 intent chips; South African public holidays per the Act (Easter-derived dates, Sunday observed Monday) and Valentine's, Mother's and Father's Day lead the suggestions when near. |
| 14 / 31E. Safety | `lib/safety.ts`. Checked before the catalogue and before any model. Emergency and unsafe intents get SAPS 10111, EMS 10177, 112, and share-my-location; never products; never a claim that help was sent. Everyday idioms ("emergency plumber", "firelighters") stay normal. |
| 19. Motion | Thinking states in words ("Understanding your request", "Checking what's available nearby", "Choosing what fits"), stopping at the last step; `prefers-reduced-motion` respected. |
| 26. Location | Device location on every address field where standing here answers the question (delivery, ride pickup, merchant door, browse area); opt-out on ride destination; manual entry always available; coarse fixes flagged. |
| 8–11 (partial) | Aisle-based storefronts, featured merchant, proposal storefronts that can never take a card, server-priced review-and-pay for the marketplace basket. |

## Not yet built, and why

These are real gaps, not oversights. Several need data or partners that do not exist yet, and the
brief itself (sections 17 and 29) rules out faking them.

| Brief section | Blocker | Honest path |
|---|---|---|
| 8 / 9. Ratings, "Popular", "Trending", delivery ETA on cards | No reviews, order history or live courier data exist. Showing them would be fabricated social proof. | Slots can be added now and fill from real orders once the pilot runs. ETA can come from the real route at quote time. |
| 12. Flights and hotels | No flight or hotel inventory, no GDS or booking partner. | UI in the NOWWW language with clearly labelled demo inventory, or a real partner API (e.g. an OTA affiliate feed). Needs a decision on which. |
| 6. Weather | Needs a forecast source. Open-Meteo is free and keyless and would work; not wired yet. | Small addition to `lib/context.ts`, called only when a location is known. |
| 6. Sports fixtures | Needs a fixtures feed. Hardcoding "Springboks tonight" would be wrong most days. | Licensed fixtures API, or an operator-maintained events table. |
| 13. Control Panel | Not started. Orders, profile and addresses exist as separate pages. | Consolidate under one account area; memory controls (16) belong here. |
| 14. Private security / trusted contacts | No armed-response partner; no stored contacts. | Partner integration; contacts table with explicit consent. Until then the UI says NOWWW cannot dispatch. |
| 17. Recognised brand assets | Using KFC, Engen and similar marks on a public site needs permission. FreshStop imagery is referenced from their CDN, not copied. | Written permission per brand before any public demo beyond a private pitch. |
| 21 / 22. Formal accessibility and performance audits | Not run end to end. | Axe and Lighthouse passes on home, storefront, review and Noah. |

## Operational items still open

1. **Merchant and driver accounts.** Registration works; the password rule is now stated correctly (8 characters). Register a merchant and a driver on different emails, then run `scripts/wire-pilot-accounts.mts`. Decide first whether the merchant account is your own business or the FreshStop demo login — the script re-points FreshStop and should not be used for an unrelated merchant.
2. **Pickup pins.** All five pilot stores sit on unconfirmed coordinates (`pickupVerified: false`). A merchant pressing "Use my location" at their own door is the cleanest fix.
3. **Recovery sweep cadence.** Vercel Hobby limits cron to daily. Either upgrade to Pro, or add GitHub repository secrets `NOWWW_APP_URL` and `NOWWW_CRON_SECRET` so the committed workflow runs every five minutes.
4. **Vertex project.** Runs on `project-fb33b41f-e2ec-4b41-93f` under `trade247.intelligence@gmail.com`. The org project `nowww-508209` exists but has no billing account. Move before real customer volume.
5. **Stripe** is on test keys. Switching to live also requires `NOWWW_LIVE_TRANSPORT=true`, or every delivery and ride quote will refuse; health reports this.

## Working on this without the development laptop

The code is all on GitHub (`main`). What stays on the laptop: `.env` (database URL and secrets),
the authenticated `gcloud` and Vercel CLIs, and the browser session. Reading, reviewing and writing
code can happen anywhere with the repository; deploying, running migrations or seeding needs those
credentials, which should not be copied around casually.
