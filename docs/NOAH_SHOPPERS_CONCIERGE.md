# Noah | Shopper’s Concierge: product and build plan

## Product decision

Make Noah the primary front door to NOWWW, not a chat box that returns product links. The experience starts with an outcome, makes the brief editable, proposes a small number of explainable choices, and follows through to a real merchant checkout and fulfilment. Browse and search remain shortcuts. The web, mobile and WhatsApp surfaces should render the same task and evidence rather than maintaining separate recommendation logic.

## What the deck actually shows

- Pages 2–7 separate the interface agent from research and retrieval. An open-ended request first becomes useful categories; a search component generates multiple targeted queries and retrieves a candidate set. The final answer is selected from the catalogue, not invented by the conversational model.
- Pages 8–9 use a shopper-provided reference photo and candidate product images and descriptions together. The model selects identified candidates using relevance to the brief. For NOWWW, use declared visual preferences and observable product traits; do not infer identity, income, dietary safety or other sensitive attributes from an image.
- Pages 11–17 show distinct search tools: text/image retrieval, exact keyword or identifier retrieval, and hybrid recall. These are not interchangeable with a synonym list.
- Pages 18–23 illustrate that a relevant answer can be worded nothing like its question. Encode the shopping query and merchant product documents for retrieval roles, not merely generic similarity. Start with an existing retrieval model; build labelled query–product examples and evaluate before considering custom training.
- The kit, provider stack, query counts, assortment size and timing on the slides are examples, not NOWWW requirements or measurements. The existing repo, auth, catalogue and deployment architecture remain the starting point.

## Target journey

“I need takeaway for four from FreshStop, under R200 delivered. Drinks optional.”

1. **Brief:** show four servings, takeaway (not raw ingredients), FreshStop Umkomaas, delivered budget, optional drinks, and any unresolved timing or address. One material question at a time. A revision such as “skip drinks” only changes that field.
2. **Shortlist:** like-for-like matches first, then a small number of separately labelled alternatives. Explain why each fits using product evidence. If only a full chicken with chips and rolls is signed off, show exactly that. Keep drinks and burgers separate and optional; never guess their prices or infer serving count from the photo.
3. **Review:** expose wanted versus supplied quantities, serving sufficiency if verified, missing items, optional add-ons, timestamp/scope of shelf evidence, delivery and total. R99.99 + R35 = R134.99 is the agreed test scenario, not a current sale claim. “Under R200 delivered” is not confirmed until the final quote includes delivery. If there is a gap or the quote changes, explain it and request fresh approval.
4. **Fulfil:** send the approved order to the scoped merchant and General, show real status and recovery, then receipt. A ride requested in the same conversation is a distinct proposal with its own review, expiry, approval and result. Never book, charge or retry one because the other succeeds.

## How to build it

**1. Brief, planner and evidence.** Extend the existing task state rather than replacing it. Keep pantry, guests, budget scope, dietary evidence, outlet, timing, modalities and revision sequence typed. Research may suggest categories, recipes and buying criteria, with a source and time where appropriate. Merchant data alone determines stock, shelf price, verified ingredients and pickup information. For a precise SKU, skip research and do exact lookup.

**2. Search and rank.** Keep the exact path deterministic for identifiers, brands, pack units and variants. For ambiguous needs produce a bounded set of category queries. Retrieve exact/lexical and task-aware text vectors from the same approved catalogue, merge and deduplicate, then apply the server’s hard outlet, inventory, budget and dietary constraints. Rerank survivors on fit, merchant evidence, quantity/pack economics and fulfilment feasibility. The reranker can choose only candidate IDs; it can’t mint product facts. Store model/index versions and catalogue revisions; index stable descriptive data off the request path and re-read volatile availability and price at review. If semantic search is down, use exact/lexical choices and label any gap.

**3. Multimodal curation, then channel rollout.** First add one optional shelf-pack or meal photo: extract observable cues, let the shopper confirm them, and use merchant-authorised catalogue imagery to rerank only eligible results. Retain a text-only fallback and short-lived image processing; never ask for or retain sensitive documents for discovery. Add voice after text and photo serve the same task reliably. Start web, then reuse results on Android and iOS; bring WhatsApp only after an actual inbound reply and a safe authenticated checkout handoff are proven. Live video and screen interaction are later experiments, not pilot blockers.

**4. Separate execution.** Research and catalogue tools read only. Quote and submit are separate typed operations. Require server authorization, quote expiry, idempotency and explicit consent to the current amounts and operation. Reject any instructions embedded in web pages, catalogue text or images. Keep linked receipts and audit traces redacted, and preserve clear manual recovery when stock, cash, routing or notification delivery fails.

## Build order and evidence

- **Next release slice:** one editable FreshStop family brief with a mandatory meal and separately editable optional drinks/add-ons, visible missing or unverified items, and a delivered-budget check at review. Run the exact R134.99 scenario and a revision in isolated staging through customer, merchant, General and Ops. No production intake change is part of this slice.
- **Then true hybrid:** evaluate exact/lexical versus hybrid and reranked results on a labelled, redacted set. Include SKU and variant traps, local phrasing, “I need something for…” queries, absent stock, under-budget requests, and relevant items with different wording. Measure exact-match accuracy, relevant-item recall, first-page ranking, hard-constraint errors, time to a useful shortlist and complete verified baskets. Capture the baseline before setting performance goals; any false safety claim or unapproved charge is a release blocker.
- **Then photo:** compare the same labelled tasks with and without imagery. Keep image input only where it improves relevance without increasing variant or safety errors. Afterwards add voice and WhatsApp separately, and validate accessibility and low-bandwidth recovery.

## Walkthrough reference: the shopper's screen, not just the architecture

Page 4 of the deck links the [standalone Shopper’s Concierge demo](https://www.youtube.com/watch?v=LwHPYyw7u6U). The [Google for Developers walkthrough opens its demo chapter at 11:13](https://www.youtube.com/watch?v=UIntXBP--gI&t=673s). Pages 17 and 24 link companion search demos. These are references, not assets to copy.

- **Keep context and results together.** The page 4 demo frame places shopper context and conversation beside a catalogue gallery. NOWWW should use two panes on larger screens: editable brief, context and conversation in one; the current reviewable shortlist in the other. On Android-sized screens, keep a compact brief summary and let people move between conversation and shortlist without losing their place. The latest plan is editable; older plans are read-only.
- **Make a shortlist, not a wall of results.** The images-and-descriptions example on pages 8–9 reduces a broader set to relevant picks. Group a handful of options by the shopper’s job, with concise reasons, missing evidence and optional items. Distinguish exact matches, alternatives and unavailable lines. Keep the official NOWWW lockup and visual identity.
- **Let images inform fit, not facts.** Add an optional reference photo with a visible preview, remove control and text-only fallback. Convert observations to editable preferences or item clues. Only an eligible catalogue match or explicit shopper selection can become a proposed line. A photo, model or web result can’t prove pack size, stock, dietary suitability, delivery or price.
- **Make progress truthful.** Reflect actual task phases: brief ready, finding matches, shortlist ready, review required, confirmed. Allow stop, partial results and recovery if the connection drops. No fake catalogue activity or booking status. Use the same revision and approval model across channels; real-time camera and voice are later experiments.
- **Verify use, not resemblance.** Test 320px and 390px, desktop split view, keyboard and screen-reader order, dark mode, reduced motion and slow network. Record a brief edit, exact-versus-related labels, photo removal, no-match recovery and separate verified confirmation. Checkout and fulfilment are NOWWW’s extension, not features claimed for the demo.

### Observed video beats

Sampled timestamped player frames from the exact page 4 video (visual evidence, not an audio transcript).

| Walkthrough | Implication for NOWWW |
| --- | --- |
| [0:12](https://www.youtube.com/watch?v=LwHPYyw7u6U&t=12s): one roomy prompt plus example chips. | Put a single goal composer first. Example prompts should start real tasks, not fill the front page with features. |
| [0:30–0:42](https://www.youtube.com/watch?v=LwHPYyw7u6U&t=30s): shortlist opens a focused item detail while context stays visible. | Add a compact detail drawer for match reason, actual product data and selection. Keep conversation, brief and choices intact when it closes. |
| [0:48–1:24](https://www.youtube.com/watch?v=LwHPYyw7u6U&t=48s): a reference photo stays beside refinements; the walkthrough later shows a synthesized in-room preview. | Carry the optional photo across refinements. Use clearly labelled illustrative previews only for later visual-fit categories, never to represent a food product, ingredients or stock. |
| [1:48–2:30](https://www.youtube.com/watch?v=LwHPYyw7u6U&t=108s): an open-ended gift brief yields category groups, optional explanation, and a lead pick beside alternatives. | Reveal genuine results grouped by the brief. Surface one lead choice only when there is good evidence, preserve alternatives, and keep reasons available without interrupting the main flow. |

### Delivery tracks

1. **Product and design:** one reusable brief–shortlist–review interaction. Preserve brand, accessibility and visible evidence. Test the phone flow first.
2. **Discovery engineering:** typed planner, bounded research, lexical plus query/document-aware embeddings, and visual reranking only with useful authorised images.
3. **Commerce, dispatch and QA:** use authoritative quotes and existing identities. Prove revisions, stock loss and stale quotes cannot bypass review. Then verify the merchant, General, Ops and receipt against the same test order.

The editable FreshStop takeaway brief is the first web slice on the QA branch. It separates the meal from optional drinks and burgers, preserves headcount across supported edits, withholds unverified items, and quotes delivery later. Full hybrid retrieval, two-pane design, image curation and hosted checkout proof are not shipped yet.


### FreshStop handoff: isolated acceptance check

Verified against web source `e229d0e9430b29dde490103635997bd4d1b213f3` on 4 December 2026 (SAST): actual local HTTP routes and an empty disposable PostgreSQL database with the 43 repository migrations. This is synthetic QA, not a merchant order or a statement of production stock or pricing.

- A zero-stock chicken combo disappeared from orderable results and the missing main remained visible.
- Removing optional drinks kept the brief at four people with a R200 delivered budget. The checkout quote used the server catalogue, not browser prices.
- The synthetic R99.99 combo and a 3.538 km routing fixture yielded R35.00 delivery and a R134.99 signed quote. Actual delivery is route-priced; R35.00 is not a flat live fee.
- The quote created no order. Wrong account, missing explicit approval and a changed shelf price were refused. Retrying an approved current quote produced one booking, one order line, no payment event and no eligible dispatch.

To repeat, use a fresh **local-only** PostgreSQL database named `nowww_noah_handoff` on loopback port 59443, with schema migrated by `npx prisma migrate deploy`. Run Next in development on loopback port 36843 with these synthetic-only settings (do not use a production dotenv file):

```sh
export DATABASE_URL='postgresql://postgres@127.0.0.1:59443/nowww_noah_handoff'
export ENTERPRISE_DEMO=true ADMIN_REQUIRE_AUTH=false NODE_ENV=development
export NOWWW_PILOT_MERCHANT_SCOPE=all NOWWW_LIVE_TRANSPORT=false NOWWW_ALLOW_EXTERNAL_AI=false NOAH_PUBLIC_RESEARCH_ENABLED=false
export PAYMENT_PROVIDER=paystack PAYSTACK_LIVE_ENABLED=false PAYSTACK_SECRET_KEY=sk_test_fixture_only
export NOAH_QUOTE_SECRET='synthetic-only-freshstop-handoff-test-not-a-credential'
export NEXT_PUBLIC_MAPBOX_TOKEN=pk.synthetic_no_network NEXT_PUBLIC_APP_URL=http://127.0.0.1:36843
NODE_OPTIONS="--import=$PWD/scripts/noah-freshstop-routing-fixture.mjs" npx next dev --webpack --hostname 127.0.0.1 --port 36843
# In another terminal with the same synthetic environment:
node --import tsx scripts/verify-noah-freshstop-handoff.mts
```

The fixture serves Mapbox-shaped responses from memory and blocks outbound fetches. The verifier refuses hosted execution, non-test payment settings, a non-loopback database and a database with existing users or bookings. Do not reuse its synthetic inventory in hosted or production environments; this check does not validate a live delivery price, real payment, or staffed fulfilment.


### Four-role cashier handoff evidence (4 December 2026, SAST)

Using the checkout described above, one `R134.99` synthetic order was carried through the actual Next.js customer tracking, merchant, General and Ops screens at 390 px. All four used separate browser sessions and signed cookies from a loopback authentication fixture, not production identities. PostgreSQL was a fresh disposable loopback database with all 43 migrations.

| Role | Verified result |
| --- | --- |
| Customer | Selected exact test cash; order remained unpaid before handover; early delivery PIN hidden. Anonymous access, a different origin and an out-of-scope order were denied. |
| Merchant | Prepared and readied the same order; merchant saw the pickup PIN. |
| General | Accepted, verified merchant pickup, arrived, and recorded the exact test amount with the customer's PIN. Short cash was refused. |
| Ops | Reconciled the same R134.99 against the delivered test order. Customer tracking then said no real money was collected. |

The database contained the eight expected scoped rehearsal events; no payment events, Paystack attempts, ledger entries, notifications or eligible dispatch. A second synthetic order in the same database stayed unchanged. The live receipt implementation was not exercised against a live payment. Cash rehearsals must not expose a financial receipt action even though their internal synthetic state is marked paid.

Protected hosted staging remains unchanged: the workflow endpoint returns 404 for the new Noah preview and its limited role cannot INSERT orders, order lines or payment events. The next hosted run needs a separate approved writable synthetic environment, not elevated permissions in the current preview. This does not qualify merchant, payment or staffed launch readiness.


### Shopper workspace: brief beside results

The next web slice makes the active FreshStop brief a separate surface beside the conversation on desktop and a one-tap, collapsible strip on phones. One set of controls serves both layouts. The brief keeps the outlet, headcount, budget and optional items visible, while the result card holds the matched products and basket action. Headcount revisions use the existing validated Noah request; controls are disabled while that request is pending. An unrelated reply clears the brief rather than leaving an old plan actionable. The brief lasts for the active conversation, not across reloads or accounts.

Verified in 320 px, 390 px and 1440 px Chromium using synthetic catalogue responses: invalid headcount rejected, revised headcount and budget retained, drinks removed without losing the brief, reviewed goods placed in the browser basket, unrelated reply clears the editor, and no booking or payment was requested. The tested handoff also keeps a visible Review basket link after adding. The existing HTTP and catalogue regressions remain separate. This slice does not add embeddings, photo or voice ranking, or expose synthetic catalogue records to live customers.


### Counted shelf stock: acceptance candidate

FreshStop now records a whole-number count while confirming each shelf item and price. Zero marks it sold out. A changed shelf snapshot or out-of-outlet product rejects the whole batch; the ordinary product editor cannot reactivate a hidden FreshStop item without a recount. The standard FreshStop quote re-reads the selected counts before quoting and again on confirmation. The separately release-gated cash quote checks counts within its existing locked shelf read at both stages. Neither path treats unknown counts as in stock. A count check is not an inventory reservation or a guarantee against concurrent sales.

Verified on 4 December 2026, SAST:
- Actual merchant web UI at 390 px and local Next API against 43 migrations: blank count refused, 5 → 0 persisted, zero kept the item unavailable.
- Local R134.99 customer quote and confirmation: cross-outlet update and stale stock/price refused, wrong account and missing consent refused, retry wrote one order and one line, zero payment events or live dispatch.
- 33 cash core groups in a disposable PostgreSQL database, including unknown, insufficient, and changed counts, idempotency, receipt, returns and reconciliation. Live cash remained disabled. 22 focused Noah/receipt checks also passed.
- The existing hosted preview remains readable. Its app role cannot create orders or lines or update stock; no writable staging branch was present. Do not grant extra access to that shared preview. Next: provision a separate authorized writable sandbox with a synthetic outlet and signed-in customer, merchant, General, and Ops; rerun the current candidate with payments and live dispatch disabled.

A staffed real-order rehearsal, verified outlet stock and pricing, approved cash custody or provider settlement, and Android/iOS distribution and handset validation are still separate release gates.


### Cash checkout: reserve counted units on confirmation

The gated cash-quote path now reserves stock in the same transaction that creates the confirmed unpaid order. Checkout locks product rows in a consistent order and subtracts all active holds before accepting a quote or confirmation. A quote alone reserves nothing. Confirmation retries reuse the existing order and hold. A verified cancellation before prep releases the hold; after kitchen acceptance the units are not added back automatically. Verified pickup consumes the counted units once, and an after-pickup return does not restock prepared food. Merchants should count physical units still on hand, including those set aside before handover.

Verified with 35 cash core test groups on a fresh disposable PostgreSQL database. Two signed-in fixture customers quoted the last counted unit, only one confirmation won, and a retry did not duplicate it. Pre-prep cancellation made the unit available to the other shopper; cancellation after preparation did not restore stock. A pickup retry did not consume twice. No real money, deployment or live change.

This covers the new cash quote-to-confirm lane, not cross-rail reservations or card checkout. Holds never reopen on an age timer: an operator must verify a safe closure. Add monitored expiry/recovery handling before broadening intake, and prove the lifecycle on a separate writable hosted rehearsal before enabling any live route.


### Google Cloud / Vertex: exact + semantic retrieval evaluation

**What exists already:** Noah's generation uses the Google Gen AI SDK with the Vertex API and a server-side project/location. The existing client supports Vercel OIDC → Google Workload Identity Federation, so the preferred deployment uses short-lived credentials rather than a new service-account key. That code is not evidence that a particular hosted deployment is authenticated or making paid model calls. This change does not move NOWWW's web or database onto Google Cloud.

**New:** a server-side retrieval prototype plus a reproducible synthetic comparison. Treat lexical and vector candidates as separate evidence, fuse rankings only for discovery, and bypass embeddings for explicit SKU/pack lookups. Only candidates in the caller's allowed outlet and product set can appear; confirmed price, counted stock, budget and caller-supplied dietary approvals remain hard gates. Indexed products are fingerprinted against current catalogue text. Stale, ambiguous or malformed index rows are discarded; timeout/failure falls back to lexical. Vectors never carry price, availability or authorization. There is no new customer endpoint or production model flag.

```sh
node --import tsx --test tests/noah-vertex-hybrid.mts
node --import tsx scripts/evaluate-noah-hybrid.mts
```

4 December 2026: all seven tests passed, including no substitution after an exact pack miss, hard-filter enforcement, provider timeout, and the guarded Vertex SDK request shape. In seven deliberately synthetic fixture scenarios, the lexical lane found 1/6 expected top-three results and the hybrid lane 6/6, with zero exact-query failures or hard-filter errors. The hand-authored vectors were designed to exercise the ranking logic. This is **not** a real Vertex quality, latency or cost benchmark.

**Next approved evaluation:** use an authorized non-production GCP project with Vertex access and a defined call budget. The synthetic CLI can run the same comparison with `--vertex` only when `NOAH_VERTEX_EVAL_APPROVED=true` and `NOAH_VERTEX_EVAL_PROJECT` exactly matches the configured Google Cloud project. It uses one document per provider call, at most 22 calls for the built-in corpus, explicit document/query task types, 256 dimensions, disabled truncation and no retries. Application code caps attempts; aborting a request does not guarantee avoidance of provider charges.

After the synthetic provider check, build an offline index using only an owner-approved catalogue, assemble a representative labelled relevance set, then compare against lexical search for top-k relevance, failure cases, delay, and cost. Wire that into protected web discovery only after those checks. Photos and voice are separate work; this slice is text only. [Google retrieval task types](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/embeddings/task-types).

### 5 December: takeaway budget guard and wider search fixtures

Noah's FreshStop family brief no longer suggests an individual extra if the confirmed main plus that extra already exceeds the shopper's budget, before any fees. This respects "under" versus an inclusive cap, skips extras when the main is missing or the brief cannot form a basket, and does not imply that all shown extras combined or the delivered total will fit. The final checkout quote remains authoritative.

The two added family tests failed on the previous implementation and passed with the fix. All six family tests and seven retrieval tests passed locally. The independent retrieval fixture CLI now compares ten scenarios across twelve records, adding bread-roll and handheld-meal intent, a tight budget, and an uncounted-stock decoy. It also records provider latency percentiles only if explicitly run against the approved provider. Local fixture output: lexical 1/8, hybrid 8/8 expected top-three results, with no hard-filter errors or exact-lookup failures. These are hand-authored vectors, not proof of real Vertex relevance or latency. No provider calls, deployment, checkout or production change.

### 5 December: explain the shortlist in place

The [PDF’s embedded demo at 0:30–0:42](https://www.youtube.com/watch?v=LwHPYyw7u6U&t=30s) opens a focused item detail without losing the shopping context. The web takeaway card now does that with an expandable, keyboard-operable **Why this matches** panel. It separates the requested outlet and exact hot combo contents from the listing’s checked price and counted stock, and flags unverified serving size, no reservation, and the checkout recheck. Old plan details describe the earlier review, not live inventory. The panel only appears for the server-selected, orderable row.

When several eligible whole-combo listings qualify, the lead pick is the lowest-priced one (stable ID tie-break). Extras removed by the shopper, extras that exceed the cap with the main, and no eligible extras are distinct states. A missing main or an incomplete brief is not presented as an extras stock problem, and unknown dietary evidence is not converted to a substitute.

Scope: QA web takeaway slice. No image ranking, live Vertex call, change to checkout permissions, or automatic order.

Local verification: eight family-plan tests and two rendering tests passed. The real meal-plan component was rendered with disposable fixture data and tested in Chromium at 320, 390, and 1440 px. Enter opened the explanation, Space closed it, the tight-budget burger reason was visible, and an uncounted main showed no explanation or add-to-basket control. This was not a full hosted checkout or handset test.

### 5 December: opt-in reference-photo rehearsal

The [embedded clip’s reference step at 0:48–1:24](https://www.youtube.com/watch?v=LwHPYyw7u6U&t=48s) uses an image to refine a request without replacing the brief. The offline rehearsal starts from confirmed observable packaging cues (pack form and label colour) and a current, pre-ranked text shortlist. It may promote a matching reviewed listing for discovery only; no additional item can enter the results. Exact lookups preserve text order. Removed, denied, malformed, out-of-scope or oversize input falls back to eligible text results. Unknown stock, unconfirmed price, wrong outlet, unapproved product and over-budget results remain excluded.

Only enumerated cues are accepted. No image bytes or URLs, product identity inference, allergen claim, new checkout capability, or provider call. These are hand-authored fixture cues, not an evaluation of a vision model. Before connecting to the UI, add consent and expiry, clear-on-removal controls, then compare photo and text-only paths on approved actual images. The private staging preview remains text only.

Run `node --import tsx --test tests/noah-photo-cue-rehearsal.mts`. All seven offline cases and targeted TypeScript check passed. No checkout, network request or deployment was made.

### 5 December: local reference next to the brief

The protected web preview flag `NOWWW_REFERENCE_PHOTO_PREVIEW=true` renders a one-photo reference panel in the FreshStop brief only in the dedicated private Vercel project. Production and ordinary preview projects are excluded. The shopper selects one JPEG or PNG (up to 5 MB), and the browser checks the raster header before decoding, then re-encodes a 768px thumbnail without source metadata. There is no upload, persistent storage, original filename display, analysis request or search change. The thumbnail and object URL expire after ten minutes and clear on removal, account change, navigation, new brief, or a new unrelated request. Explicit takeaway revisions retain the reference while the same brief remains in focus.

Local: six fixture tests passed, and Chromium at 320, 390 and 1440px verified thumbnail sizing, headcount continuity, removal, expiry, new-brief cleanup, rejected non-image data and zero outgoing requests. Photo-assisted ranking will require a separately approved cue extraction and catalogue comparison. The UI explicitly says images do not affect ranked results yet.

### 5 December: edit a delivered or goods budget in place

The active takeaway brief now exposes a rand budget editor with explicit **Under** versus **At most** semantics. It keeps the outlet, headcount, delivery scope, optional items and local photo anchor through validated revisions. The server still determines catalogue eligibility and the final delivery quote; revising the brief neither changes a basket automatically nor places an order. Fourteen focused tests passed; local Chromium at 320, 390 and 1440 px verified malformed amount rejection and the canonical inclusive update. No provider calls.

### 5 December: carry the spending limit into checkout

Noah now hands the selected rand cap to the web basket, including whether the cap allows equality and whether delivery counts. Adding more goods does not silently discard an existing cap. Changing the cap invalidates the old review. The standard and gated cash quote handlers validate the preference, compare it to the current server-priced quote and do not sign an over-limit result. The same rule is checked from the signed quote before any order write. No limit is imposed on an unrelated checkout that has none. The shopper can deliberately remove the limit before requesting a fresh quote. This preserves a shopper preference, not an authorization to charge.

Focused offline tests cover goods versus delivered scope, the exact cent boundary and malformed requests. The disposable database HTTP rehearsal now includes an R134.99 strict rejection, inclusive success, R129 rejection and goods-only control. That database rehearsal is separate from the protected build because the current hosted app role cannot create new test orders. Cash remains disabled on production.
