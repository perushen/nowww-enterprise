# NOWWW Noah evaluation — pilot readiness

> **Pilot scope update — 11 October 2026:** Halal certification is not a general FreshStop/Food Lover’s pilot or demo gate. Certified halal commerce is DEFERRED until an approved halal butcher is onboarded. The default demonstration is a mutton curry for eight without a halal claim. Earlier requirements for general certification are superseded; evidence remains required for any explicitly requested dietary claim, or Noah must report it as unavailable. Merchant consent, current stock/prices, payment, fulfilment and release evidence remain mandatory. See [scope and acceptance rules](docs/pilot/HALAL_SCOPE_DEFERRAL.md).

## Current candidate assessment — 10 October 2026

**NO-GO — BLOCKERS REMAIN.** Source `f1a13519515ec2c05baee5047125cac2d2be4098` passed [CI38042839420](https://github.com/perushen/nowww-enterprise/actions/runs/38042839420) at2026-10-10T09:55:08Z:1,565 unit tests,82 actual PostgreSQL tests,217 additional database checks,35 fresh/33→35 upgrade/schema agreement,web typecheck/build,lint0 errors/3 existing warnings,mobile typecheck/18 Expo Web screen probes. Zero test failures/skips. Root and independent reviewers retrieved exact job logs and verified checkout merge `d76f4907e3f5f6fe4e05235e1a1c26fbc483e4de` shares source tree `2e8b4def21e676abe8a9ed9acb9e807a5313cecb`. This supersedes earlier candidate/pending-CI statements for source verification only. A subsequent documentation commit records this tested source; it does not claim that its new tree was already tested.

Reviewed pickup and final untracked-cart product validation are implemented; policy workflow safety and private demo capture preparation are implemented. A compatible mobile shell-quote leaf patch removes its reported critical audit entry;22 high/11 moderate mobile entries and9 high/4 moderate root entries remain assessed separately. Deployed/native exposure is not cleared. No SQL/schema or approved visual identity changes in these work packages. See [current CI evidence](docs/evidence/20261010-final-candidate-ci.json), [merchant work package](docs/evidence/20261010-merchant-pickup.md), [mobile assessment](docs/evidence/20261010-mobile-dependency-audit.json) and [demo rehearsal](NOWWW_DEMO_REHEARSAL.md).

Preview is unconfigured; Supabase inspection is blocked at a separate Google sign-in destination awaiting explicit authorisation after automatic approval review rejected access. Hosted catalogue/payment/merchant/delivery/refund/recovery evidence, routine merchant stock/hours/zone controls, staffed operations and security review remain incomplete. No hosted end-to-end demo or video is recorded. No production merge/deployment, hosted migration, live charge, customer message or real-business onboarding occurred. TRL6 VERIFIED,TRL7 PILOT READY andTRL7 DEMONSTRATED remain unestablished. [Required founder actions](NOWWW_FOUNDER_ACTIONS.md) and [gap acceptance criteria](NOWWW_GAP_REGISTER.md) identify remediation and proof.


Engineering candidate: [`58c2705c5c30a460b2e449a36577d5e5dd2abed5`](https://github.com/perushen/nowww-enterprise/commit/58c2705c5c30a460b2e449a36577d5e5dd2abed5); [CI 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) completed successfully at **2026-10-09 09:53:08 UTC**. Actions tested synthetic PR merge `39fdf92ea7f12bcffb6eb94868f835751e6435d5` against base `a29c07e0329371ffe7b92a36780cc0a9fb4ba196`. This is source verification, not a production merge, deployment, provider transaction or TRL certification. The document commit records this tested candidate. Structured results: [CI evidence summary](docs/evidence/20261009-ci-summary.json).

Assessment date: 9 October 2026. Local candidate source audited for PR #34; parent release report records the published commit and deployment. This is source inspection and synthetic test evidence, not a certification of deployed behaviour, culinary adequacy, native-language accuracy or a merchant integration.

## Verdict and scope

**PARTIAL — Noah has a bounded, deterministic catalogue/recipe planner and a separately gated model proposal path. The complete signature interaction against authorised merchant inventory is NOT TESTED.** Neither TRL 6 verification nor TRL 7 demonstration follows from the results below. The first-merchant web pilot can use reviewed English text requests while advanced speech/research is withheld, provided its entire verified transaction and fulfilment journey independently passes.

No model may create an order, set catalogue prices, confirm payment, move a delivery or authorise checkout. Authenticated commerce services remain the authority. No external account operation, customer message, actual supplier retrieval or payment was performed in this assessment.

## Inspected implementation

| Area | Status | Source and evidence | Limitation / release requirement |
| --- | --- | --- | --- |
| Shared web and WhatsApp answering | VERIFIED in synthetic tests | `lib/noah-answer.ts`, `/api/agent/order`, `lib/messaging/whatsapp-noah.ts`, channel parity tests use the same real engine with mocked catalogue/thread persistence | Actual device reply, linked-account context, queue recovery and provider delivery require a separate authorised rehearsal |
| Typed budget, merchant, halal/allergen constraints | VERIFIED for bounded English regression cases | `lib/noah-constraints.ts`; strict/inclusive rand budget, literal merchant identity and explicit supported allergen exclusions | Parser is lexical, not general language understanding; unknown restriction must be clarified |
| Dietary evidence | VERIFIED validation; halal merchant onboarding DEFERRED | `lib/product-evidence.ts` requires current reviewed product-specific evidence; tests deliberately fabricate isolated certificates | Do not infer halal from a name or cuisine; actual certificates/ingredient records require authorised independent review |
| Local recipe/quantity planning | PARTIAL | `lib/recipes.ts`, `lib/meal-plans.ts`: deterministic ingredient lines, servings, pack parsing, preparation/cooking steps and approximate times | General cooking knowledge is labelled unsourced. Yield/spice adequacy, pantry exclusions and real packaging completeness are not fully established |
| Merchant/product selection | PARTIAL | Fresh approved catalogue rows; counted stock, literal merchant constraints, pricing/preview flags and missing-item reasons; greedy store selection | No integrated merchant feed verified here. Null inventory is untracked; pack size is read from names. Greedy selection is not a proof of global cost optimisation |
| Persistent cart / approval handoff | VERIFIED in bounded regression tests | Shared cart routes, version checks, stale selection refresh, proposal expiry/redaction and authenticated quotes | Database proof belongs in integration report; real checkout/fulfilment rehearsal remains separate |
| External model | IMPLEMENTED, provider NOT TESTED in this run | `lib/ai/noah.ts`, `lib/ai/vertex.ts`: operator flag plus Vertex configuration, catalogue IDs and server prices, bounded picks, constraints revalidated; repaired deadline/token cap/redacted errors tested | Mock model tests do not prove current Google authentication or production inference. Independent review and genuine provider failure recovery still required |
| Controlled Google research | MISSING | Prompt explicitly denies web access; no research/search gateway registered | Do not market live research. Add authorised API, source attribution, outbound/query privacy controls and failure/injection tests only after provider/account approval |
| Voice input / playback | MISSING | No microphone/ASR/TTS path in web or mobile Noah; WhatsApp voice notes receive typed-message fallback | Actual consented recordings, editable transcript and critical-entity confirmation required before activation |
| Afrikaans / isiZulu | NOT TESTED externally; deterministic defects confirmed | Recipes/search/constraints are principally English patterns | Do not advertise accurate language support from a model choice alone. Native-speaker review and critical-number/allergen tests are mandatory |
| Personalisation | PARTIAL context; persistent consented preferences MISSING | Last six user messages, 2,000 characters each; WhatsApp inactivity expiry and reset; coarse explicitly named city | Active conversation and transactional cart are not persistent personalisation. No complete inspect/edit/delete preference controls evidenced |

## Reproducible automated evidence

The benchmark registry `benchmarks/noah/scenarios.json` contains **100 distinct scenarios**:

| Gate | Count | What the number means |
| --- | ---: | --- |
| `automated-parser` | 55 | Bounded English task/servings, budget, restriction and merchant parser expectations |
| `authorised-e2e` | 35 | Scenario definitions requiring a separate authorised shopping/provider/operational run; not passed by registry presence |
| `native-review` | 10 | Defined Afrikaans/isiZulu/mixed requests awaiting native review; no reviewer results collected |

Language labels: 90 `en-ZA`, 4 `zu-ZA`, 5 `af-ZA`, 1 `mixed`. These are test definitions, not coverage percentages.

Command executed on 9 October 2026:

```sh
node --import tsx --test tests/noah-signature-benchmarks.mts tests/noah-constraints.mts tests/noah-reasoning.mts tests/noah-search.mts tests/noah-channel-parity.mts tests/whatsapp-noah.mts tests/shared-cart-availability.mts tests/commerce-cart-routes.mts tests/meal-plans.mts tests/product-evidence.mts tests/agent-tools.mts
```

Initial result: **170 tests, 170 passed, 0 failed, 0 skipped**. After the repairs and independent review follow-up below, the same command passed **179 tests, 179 passed, 0 failed, 0 skipped** (1,651.790 ms local run). These include the 55 parser cases and additional deterministic/adversarial regressions. Model/network/database seams in these files use synthetic/mocked dependencies. No production inventory, actual provider call, native-speaker session or audio was evaluated. Parent integration report must distinguish real PostgreSQL fixtures from mocked provider/merchant data.

## Concrete defects reproduced before any changes

Pure deterministic calls to `readMealRequest` and `buildMealPlan` with an empty catalogue on 9 October 2026:

| Request | Actual outcome | Minimum robust remediation |
| --- | --- | --- |
| `Get me everything for a mutton curry for eight people, but I already have rice and oil` | Servings 8; requirements still include Cooking oil and Rice | Parse explicit owned ingredients; exclude them from purchase requirements while preserving recipe steps and disclosing pantry assumptions. Test both initial request and contextual follow-ups |
| `Braai for 100 people` | Silently returns servings 60 | Refuse or request clarification for out-of-range headcounts; never silently reduce a required quantity |
| `Ngicela izinto zokwenza i-curry yabantu abayisishiyagalombili.` | No deterministic meal intent | Gate unsupported fallback, provide honest clarification, then evaluate actual approved multilingual interpretation with native reviewers |
| `Ek soek alles vir n braai vir tien mense.` | Braai, servings 4 (default) | Never accept uncertain group quantities as the signature cart; extract/review language-critical numbers or require clarification |

Other inspected pre-fix risks: the Vertex generation call had no explicit call deadline or maximum output-token budget; failure handler logged raw provider `err.message` to `console.error`. The repairs are recorded below. Platform `NOWWW_ALLOW_EXTERNAL_AI` remains an operator transfer permission, not evidence of informed per-customer consent. Do not enable third-party processing on the strength of that flag alone; review customer disclosure and data processing controls first. Customer free text can itself contain PII even though structured account/phone/address fields are not appended to model context.

This table records the pre-fix baseline. Later fixes and verification must be appended with exact test evidence; do not erase the historical observed outcome.

## Implemented repairs and actual verification

Parent authorised the minimal source fixes after inspecting the baseline. `lib/meal-plans.ts` now recognises explicit owned-ingredient phrases, excludes only exact matching purchase lines, retains cooking instructions, discloses that the customer must have enough, preserves pantry context through meal follow-ups, and resets it on a new meal. A partial quantity such as `100g rice`, negative `don't already have rice`, `tomato paste` versus fresh tomatoes, and ginger versus combined ginger/garlic do not remove the required ingredient. Unknown pantry statements are not a proof of stock, safety or certification.

Unsupported, zero, fractional, over-60 and ambiguous alternative serving counts now produce a clarification and an empty plan rather than a reduced basket. Recognised Afrikaans group phrasing also prompts for a numeric count; this is an uncertainty guard, not multilingual support. A genuinely unspecified count uses four and discloses the assumption. Correcting a previously invalid count restores planning.

`lib/ai/noah.ts` now caps output at 2,048 tokens, sets an 8-second application deadline covering authentication/SDK work, aborts stalled client requests, sets the same SDK HTTP timeout and one total HTTP attempt (no automatic retries), and falls back safely. Abort does not guarantee the external service cancels work or charges. Failures log only one of `timeout`, `provider_auth`, `provider_rate_limit`, `provider_failure`; no raw provider message is printed.

Nine new tests cover pantry exclusion/context/partial ownership, serving clarification/default disclosure, stalled call abort, safe error classification/logging and actual SDK configuration. Independent QA identified Unicode en/em dashes and slash ranges: `8–12`, `8—12`, `8/12` originally produced eight servings. The guard now refuses these ranges in initial and follow-up requests; a valid `for 8 people at 12:00` retains eight without mistaking the cooking time for a range. Targeted command above: **179/179 passing**. Targeted ESLint on the four changed source/test files passed with no output. These repairs are implemented and synthetically verified; provider sandbox and real supplier acceptance remain blocked. Full-suite CI, database integration results and published version are recorded by the parent release report.

## Release metrics and missing proof

No production metric values are asserted for intent accuracy, ingredient completeness, suitable pack quantity, halal compliance, merchant matching, price accuracy, time to actionable cart, clarification frequency, correction rate, actual checkout conversion or satisfaction. Parser elapsed time is not time to actionable cart. Zero observed finite regression failures does not mean 100% real-world accuracy.

For each authorised run record scenario ID, build/deployment SHA, environment, channel/language, consent/role, source authority and freshness, required/owned/missing ingredients, pack counts, explicitly accepted substitutions, confirmed totals/fees, quote/cart versions, provider event reference, fulfilment state, critical customer corrections, elapsed time and actual outcome. Redact identity, addresses, phone numbers, bearer links, recordings and payment secrets.

Current pilot signature acceptance: an actual permitted customer requests mutton curry for eight without a halal claim, Noah matches authorised current product/merchant evidence, quantities and prices, displays an editable reviewable cart with truthful shortages/fees, customer explicitly approves, signed provider proof advances the durable order, merchant/driver fulfilment and reconciliation succeed. Native speakers must separately assess English, Afrikaans, isiZulu and mixed language, including negation, numbers, allergens, regional food terminology and uncertain transcripts. Audio evaluations require explicit consent and controlled retention; no voiceprint or biometric authentication is authorised.

## Evidence clearances

1. Review the repaired pantry/headcount/provider-boundary increment independently and include it in clean-install CI; confirm real pack quantity adequacy with the merchant.
2. Approve and supply an actual merchant catalogue, current price/stock/pack metadata, service eligibility; require authentic product-specific dietary evidence only for explicitly claimed or requested restrictions.
3. Rehearse the staged signature flow with a real provider sandbox signed event and connected fulfilment/dispatch; retain authoritative records.
4. Bound and redact external AI operations; record approved transfer/privacy controls and actual provider failure recovery.
5. Keep research, voice and unvalidated multilingual promises unavailable until their separate integrations and evaluations pass.
6. Collect native-review and authentic audio evidence; persistent personalisation requires consent and usable customer controls.

GO/NO-GO for the overall pilot is owned by the independent release report. This evaluation cannot clear those external or operational gates.

## Final candidate engineering verification — 9 October 2026

Source candidate: [`58c2705c5c30a460b2e449a36577d5e5dd2abed5`](https://github.com/perushen/nowww-enterprise/commit/58c2705c5c30a460b2e449a36577d5e5dd2abed5). [CI run 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) completed successfully; actual job logs were retrieved. Web job 113764692958 passed typecheck, build and 1,458 unit/regression tests (0 failed, 0 skipped); lint had 0 errors and 3 existing navigation warnings. Database job 113764693080 passed 56 disposable-PostgreSQL integration tests, including all five new payment race/crash/refund cases, plus 217 database/policy/onboarding/lifecycle/rate-limit checks. Fresh 34-migration replay and base 33→34 upgrade agreed with the schema. Mobile job 113764693232 passed typecheck and 18/18 Expo web screen probes.

These results supersede pending new-candidate CI/database/mobile statements above. Targeted counts overlap the full suite and must not be added to it. Provider responses remain synthetic in database tests; mobile screen probes are not physical Android/iOS commerce. The candidate is published on PR #34 and is unmerged; its production deployment SHA, external credentials, actual authorised merchant data, provider transaction, physical fulfilment, monitoring/restore and staffed operation remain unverified. Verdict remains **NO-GO — BLOCKERS REMAIN**. No TRL certification or live financial authorisation follows from these checks.

