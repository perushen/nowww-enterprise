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

**3. Multimodal curation, then channel rollout.** First add one optional shelf-pack or meal photo: extract observable cues, let the shopper confirm them, and use author-authorized catalogue imagery to rerank only eligible results. Retain a text-only fallback and short-lived image processing; never ask for or retain sensitive documents for discovery. Add voice after text and photo serve the same task reliably. Start web, then reuse results on Android and iOS; bring WhatsApp only after an actual inbound reply and a safe authenticated checkout handoff are proven. Live video and screen interaction are later experiments, not pilot blockers.

**4. Separate execution.** Research and catalogue tools read only. Quote and submit are separate typed operations. Require server authorization, quote expiry, idempotency and explicit consent to the current amounts and operation. Reject any instructions embedded in web pages, catalogue text or images. Keep linked receipts and audit traces redacted, and preserve clear manual recovery when stock, cash, routing or notification delivery fails.

## Build order and evidence

- **Next release slice:** one editable FreshStop family brief with a mandatory meal and separately editable optional drinks/add-ons, visible missing or unverified items, and a delivered-budget check at review. Run the exact R134.99 scenario and a revision in isolated staging through customer, merchant, General and Ops. No production intake change is part of this slice.
- **Then true hybrid:** evaluate exact/lexical versus hybrid and reranked results on a labelled, redacted set. Include SKU and variant traps, local phrasing, “I need something for…” queries, absent stock, under-budget requests, and relevant items with different wording. Measure exact-match accuracy, relevant-item recall, first-page ranking, hard-constraint errors, time to a useful shortlist and complete verified baskets. Capture the baseline before setting performance goals; any false safety claim or unapproved charge is a release blocker.
- **Then photo:** compare the same labelled tasks with and without imagery. Keep image input only where it improves relevance without increasing variant or safety errors. Afterwards add voice and WhatsApp separately, and validate accessibility and low-bandwidth recovery.

The current Git branch contains exact/variant preservation and limited local phrase matching, plus the Christmas lunch regression. It does not yet implement the full vector, multimodal or staffed live service described above.
