# Noah signature acceptance — Section 17

One request. One intelligent plan. One actionable cart. Completion means an actual authorised customer can request everything for a halal mutton curry for eight, review an editable cart built from actual merchant inventory/current prices/current evidence, explicitly approve it and successfully proceed through authorised checkout. A fixture test, configuration flag or DNS verification is not this acceptance proof.

## Required journey and evidence

1. Record request/channel/chosen language with minimal customer data; preserve serving count, dietary requirements, spending limit, destination and merchant preference. Disclose safe defaults. Ask only material clarifications.
2. Derive recipe requirements and sufficient pack quantities. Label unsourced recipe knowledge. Licensed Google research, when implemented and enabled, must be isolated from stock/price/financial tools; retain truthful source references and follow provider attribution terms.
3. Query an authorised merchant integration for current product IDs, prices, availability, pack sizes, dietary evidence, delivery coverage and provider estimates. Missing proof is a gap. Unknown fees/serviceability prohibit an all-in or delivery-time promise.
4. Match all required ingredients, disclose shortages/substitutions and explain merchant selections. Measure total costs in integer cents. The existing heuristic does not prove a global optimum.
5. Build/edit the authenticated, durable versioned cart. Web and linked WhatsApp must refer to the same items/version/constraints. A concurrent edit invalidates approval; prompt review, do not silently overwrite it.
6. Revalidate prices, evidence, inventory, fees and constraints. Display the exact signed total and fulfilment terms. Customer confirmation is independent of model text or voice interpretation.
7. Reserve counted stock and write immutable order lines atomically. Begin approved hosted checkout once. Verify the matching provider-signed event; unknown outcomes remain pending/review, not fabricated success.
8. Rehearse payment expiry/retry/cancellation, merchant readiness, collection/delivery, failed handover, late-payment compensation and reconciliation. Keep original lockup/copy/3D identity. Preview material UI additions before implementation and review the whole staged journey before production deployment.

## Benchmark contract

benchmarks/noah/scenarios.json contains 100 distinct representative requests/failure scenarios. N17-001–055 are automated bounded English parser checks, not complete shopping benchmarks. N17-056–100 require authorised E2E or native-review evidence. Every real acceptance run needs a scenario ID, build SHA, environment, consent/role, fixture or authorised source label, expected/actual outcome, source timestamps, total and fees, critical-entity corrections and provider receipt reference. Redact customer identity, addresses, tokens and media.

| Metric | Definition | Current evidence |
| --- | --- | --- |
| Intent accuracy | Correct typed task/servings/constraints divided by evaluated requests | Parser subset only; no general or native-language accuracy percentage |
| Ingredient completeness | Correctly represented required ingredients / recipe-required ingredients; missing lines count as incomplete | Production unmeasured |
| Quantity completeness | Required portions covered by verified purchased pack quantities | Unknown packaging and capped shortages count as gaps |
| Dietary compliance | All selected products have current evidence for every hard restriction | Adversarial fixture tests; actual source review pending |
| Matching accuracy | Merchant/product satisfies task, literal preferences and coverage | Production unmeasured |
| Price accuracy | Approved total matches authoritative line prices + verified fees | Server validation and DB tests; provider rehearsal pending |
| Time to actionable cart | Monotonic request start to fully reviewable verified cart; include failed/timeout runs | Production unmeasured; never substitute parser milliseconds |
| Clarification frequency | Material clarification turns / requests | Production unmeasured |
| Checkout completion | Successful matching signed payment and order / authorised checkout attempts | Production unmeasured |
| Correction rate | Customer corrections to critical entities or selected products / tasks | Production unmeasured |
| Satisfaction | Consented task-completion rating with sample size and scale | Not collected |

Native speakers must review English, Afrikaans, isiZulu, colloquial regional food names and mixed-language requests, including unclear numbers, negation and allergens. Evaluate real recordings with consent; offer transcript editing and accessible text fallback. Voice recognition never grants payment authority. Persistent preferences require explicit consent and customer controls; a current transactional cart is not evidence that personalisation is complete.

## Product evidence and stock operator inputs

The following are API contracts for an approved staging operator; examples contain placeholders and create no proof by themselves.

Stock: PATCH /api/vendors/products/stock, authenticated merchant session. Fields: productId, expectedRemaining, remaining. Counts are unreserved units from 0 to 1,000,000; null is untracked. A stale expectedRemaining is refused. Active holds prevent switching to untracked. Each write is audited.

Evidence: POST /api/admin/products/evidence, allowlisted ADMIN with verified MFA. Fields: productId and evidence. evidence contains reference (the actual reviewed source), claims (halal/vegan/vegetarian), freeFrom (supported specific allergens), expiresAt (actual validity within one year). verifiedAt/reviewedBy are server-controlled. Explicit evidence:null revokes the claim. Do not upload a fabricated certificate or infer a claim from a name. No automatic legal, medical or certification determination is implied.

## Remaining acceptance gates

Authorised inventory/current price feed and actual evidence; native-speaker multilingual/voice evaluation; licensed controlled research; material UI preview; live device WhatsApp parity/reply; continuous recovery/push; authorised sandbox checkout and signed provider proof; staffed fulfilment/reconciliation. Keep the full solution marked incomplete until these pass.
