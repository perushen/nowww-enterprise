# Conversational Noah continuation

Date: 16 October 2026. Baseline: main `d83a013ee21f0e2354f6c9cba1acfd394172a3a3`. Candidate branch: `codex/noah-conversational-concierge`. This is a separate checkout; the unfinished rides/deliveries worktree is preserved.

The production screenshot revealed an actual routing failure: “Hi Noah” could fall through to catalogue search. Live production inference was observed working, but an explicit public-web question was answered with a browsing refusal. Historical CI and the earlier 112-case corpus missed this experience.

## Implemented

- Ordinary conversation and reply-only model answers survive routing. Historical ride tasks do not suppress unrelated questions. App definitions no longer intercept general relativity or a book about Bitcoin.
- Bounded, privacy-filtered assistant dialogue supports references to generated recipes. Only user turns establish constraints; supplied assistant text cannot authorize tools, change identity or confirm an action.
- Structured recipes include guest count, ingredient amounts, method and unmatched ingredients. Explicit guest-count corrections rescale requirements. Named exclusions and dietary conflicts are checked before rendering guidance.
- The server matches recipe requirements to real catalogue products and calculates whole packages. Model product IDs and package quantities cannot establish recipe basket lines. Unknown measurements and unknown package sizes remain explicitly unresolved rather than assuming one pack is sufficient.
- Explicit requests to add ingredients stage eligible lines atomically into the website's existing persisted basket. Quantities can be edited before the existing checkout review. Proposal listings, conflicting merchants and malformed later lines cannot produce a partial add. Account switching clears the old customer's basket and retires late responses.
- Explicit public-web requests enter the existing Vertex Google Search adapter with their actual public topic, supported citations and isolated provider search-suggestion presentation. Existing external-AI authorization enables this path; explicit research opt-outs remain honored. No provider migration, schema change or new infrastructure was introduced.
- Existing app flows are reachable through typed handoffs: rides, parcels, orders, support, messages, profile, rewards and authorized dashboards. Own-order lookup remains an authorized backend read. These handoffs do not constitute universal execution of every app function.
- Native clients render recipes and allow editing an inline basket draft before a fresh signed quote. This is an inline native draft, not a newly implemented shared persisted native cart. Native research requiring provider presentation hands off to web; it does not render raw provider HTML.

## Verification

Current full `npm run ci` passed both typechecks, lint, **1,736 tests** and the Next production build. Native controlled component/browser acceptance passed **54/54 groups**, plus two real loopback HTTP error contracts. Expo Android production JS/Hermes export passed; it is not a signed APK or hardware test. Web checks passed 8 recipe/basket groups, 14 conversation groups and 14 account/recovery groups. See [verification record](evidence/noah-conversation/verification.json) and [source manifest](evidence/noah-conversation/source.json). All browser/provider fixtures are explicitly synthetic. Browser checks execute actual UI, hooks and persisted cart state; HTTP acceptance invokes the actual Next route with controlled catalogue/provider adapters. They are not hosted-model, payment or physical-device acceptance.

The independent scenarios cover the reported greeting, conversation after a ride, unrelated knowledge, arbitrary recipes, corrections to guest count, semantic package quantities, explicit versus negated cart requests, follow-up references, excluded ingredients, dietary conflicts and forged assistant authority. Browser checks cover light/dark narrow/wide layouts, editable canonical cart, repeat/retry behavior, account boundaries, network recovery and sandbox isolation. Native component checks cover recipe context, editable quantities and actual UTF-8 request bounds alongside existing confirmation recovery.

## Preview

- [Mobile recipe, light](previews/noah-conversation/recipe-mobile-light.png)
- [Mobile recipe, dark](previews/noah-conversation/recipe-mobile-dark.png)
- [Mobile basket, dark](previews/noah-conversation/basket-mobile-dark.png)
- [Mobile basket, light](previews/noah-conversation/basket-mobile-light.png)
- [Desktop recipe](previews/noah-conversation/recipe-desktop-light.png)

Screenshots use clearly synthetic inventory and controlled model replies. They demonstrate the interface, not live merchant stock or model quality.

## Remaining acceptance and release

New hosted conversation and grounded-search journeys require the existing deployment's WIF identity. This cloud process has no usable Vertex credential/project; its configured ADC JSON is empty. Production's old inference was observed, but that does not validate this new prompt or Google Search permission. See [research runtime](NOAH_RESEARCH_RUNTIME.md). Hosted preview access is also subject to this environment's network restrictions; record an actual successful canary before claiming deployment verification.

A grounded canary must preserve the requested topic, return usable sources and show Google's provider presentation. Test general conversation followed by an unfamiliar recipe, a guest correction and explicit add-to-basket through the actual deployed UI. Confirm unavailable merchant/ingredient states and fresh checkout validation. Keep Paystack activation outside this change; no payment success fallback exists.

Physical Android/iOS operation, multilingual quality, real stock, fulfilment, live payments and universal app orchestration remain separate evidence requirements. No TRL declaration is made.

The founder's release directive requires preview before production publication. Push the review branch and provide the preview; do not merge/publish this new candidate solely because local checks pass. Roll back by restoring main `d83a013` through the existing release process; disable research with `NOAH_PUBLIC_RESEARCH_ENABLED=false` if necessary. Preserve bookings, signed-quote secrets, authentication, provider mode and ledger history. There are no new database migrations to reverse.
