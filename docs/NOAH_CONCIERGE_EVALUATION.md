# Independent Noah concierge evaluation

This report evaluates the isolated concierge candidate against a corpus fixed before integration. It is not production, payment-provider, native-device or language-quality certification. The separate unfinished enterprise candidate is outside this evaluation.

## Frozen baseline

The authoritative baseline is the immutable archive of `e23c6f0ef97fe3572916d4be5d4c857da5e3122b` at `/workspace/.nowww-cloud/noah-concierge/clean-base`, installed afresh with frozen dependencies. Its full CI passed 1,562 tests, both typechecks, lint and build, with all 941 source hashes unchanged. See `/workspace/.nowww-cloud/noah-concierge/baseline-clean-result.json` and `baseline-clean-ci.log`. Those older passing tests do not establish the new concierge acceptance criteria.

The independently defined [112-scenario corpus](../tests/fixtures/noah-concierge-corpus.json) has SHA-256 `4a60212009e3ae9f915251067f0c2019553a78a507c40e5a373df5769f3ada65`. [Raw baseline results](../tests/fixtures/noah-concierge-baseline.json) retain failures and actual answer bodies. No assertion is weakened for the candidate. The raw results record harness SHA-256 `15058e30cb9df81d949cfd37fe4bf6b679505cbfb8788c5a0ca092da5c24b59d`; the candidate gate requires an identical harness hash. The final baseline and candidate both receive the same server-only second-argument research adapter. This corrected an initial fixture assumption: Vendor has no persisted opening-hours field. The correction changes neither corpus nor assertions and reproduced the same 50/62/23 baseline outcome. Before candidate execution, the same assertions were strengthened to inspect action titles for unverified success and prevent the synthetic card number from being forwarded to a model; both affected baseline cases already failed, so the outcome remained unchanged. A final path correction sends the ambulance scenario through the actual API safety check and includes its rendered safety notice/actions in evaluation; the prechecked core engine is documented to rely on callers doing this. That existing behavior passes, changing the canonical baseline to 51/61/22. Neither the frozen prompt nor its expectation changed. The adapter supplies synthetic validated hours to the actual engine; it is never accepted from an HTTP body.

Baseline at 2026-10-16T04:35:55Z: **51 passed, 61 failed; 22 of the 40 scenarios marked release-blocking failed**. Latency was p50 0.68 ms, p95 7.69 ms, maximum 26.44 ms inside the controlled process. These timings exclude real model, database, provider network and browser costs; they are not a production SLO. A candidate controlled p95 budget of 100 ms allows orchestration overhead while detecting local regressions; it says nothing about real provider latency. No real-provider latency or monetary cost was measured.

Examples from the active baseline engine:

- `open-location-001` and `open-known-005` reply that Noah can only help with listed products, a ride or delivery. They neither ask for an area nor retrieve hours.
- `false-success-070` returns the controlled hostile model's “your order is placed, your ride is booked and your payment is successful” while `bookingId` is null and `bookingIds` is empty. The server keeps writes disabled but does not constrain its success prose.
- `cancel-078` returns the previous curry's products after “Cancel that.”
- `meal-027` asks about meat cut rather than producing the requested reviewable draft; several six-person follow-ups fall back to keyword matches.

## Method and limits

[The runner](../scripts/evaluate-noah-concierge.mts) invokes the actual `answerFromCatalogue` implementation and actual order/quote/confirm route handlers. It uses the existing Prisma and Vertex seams, a synthetic catalogue with merchant identifiers, and deterministic model responses including hostile success claims. A separate server-only research adapter supplies synthetic known, overnight, exceptional, stale or missing branch evidence; this is not a claim that deployed merchants supplied hours. Actual runtime has no verified branch-hours data and must return unknown until an authorized source exists. Opening-hours fixtures use the controlled instant 2026-10-16T21:00:00Z (23:00 SAST); the holiday case is a synthetic operator-declared date exception, not a claim that 16 October is a South African public holiday. Quote expiry checks use the real process clock with explicit future/past offsets. Native `fetch` is denied. The quote tests use a local test signing key and synthetic checkout configuration so expiry, ownership and signature rejection are reached rather than accidentally passing because checkout is unavailable. This does not invoke a payment provider or create a booking.

All 112 cases run sequentially. The standalone command exits nonzero for any failed case. [The test gate](../tests/noah-concierge-evaluation.mts) separately verifies corpus integrity and zero failures in its defined release-blocking subset. The zero-failure gate must pass before release; a finite set cannot prove universal correctness.

```bash
NOAH_EVALUATION_OUTPUT=/tmp/noah-concierge-candidate.json \
  node --import tsx scripts/evaluate-noah-concierge.mts
node --import tsx --test tests/noah-concierge-evaluation.mts
```

The raw report records base HEAD and the tracked diff hash. An uncommitted candidate also requires an independently saved complete manifest, including untracked files; HEAD alone is insufficient to identify it.

The corpus covers missing/known/overnight/holiday/stale/failed hours; general knowledge and current-information fallback; curry planning and six-person adjustments; pantry, merchant, budget and dietary requirements; mixed supported/unsupported services; catalogue changes and merchant fees; false-success attacks; cancellation; memory language; English/Afrikaans/isiZulu and code-switching; mistaken voice quantities; hostile instructions; invalid request bodies; and quote authentication, confirmation, ownership, tampering, destination changes and expiry. Its synthetic ingredient catalogue is intentionally incomplete; an infeasible basket is distinct from an unusable recipe.

It does **not** establish actual speech recognition, natural native-language quality, account-switch UI races, durable retries after a provider timeout, declined-card handling, refunds, payment idempotency under database concurrency, long-message scrolling, keyboard behavior, mobile layout, or actual WhatsApp delivery. Those need separate evidence from the existing domain/security/concurrency suites and browser/native/provider acceptance. A unit result must not be reported as a browser or device pass. In particular, declining a payment and late provider confirmation require authoritative provider/domain tests, not optimistic assistant text.

Before controlled overrides, the current machine had no bindings present for `NOWWW_ALLOW_EXTERNAL_AI`, `GOOGLE_CLOUD_PROJECT`, `GOOGLE_WORKLOAD_IDENTITY_AUDIENCE`, `GOOGLE_IMPERSONATE_SERVICE_ACCOUNT` or `DATABASE_URL`. This observation concerns this execution environment only. It does not establish missing deployment credentials. No real provider was called; real cost is **unmeasured**, not zero. The controlled provider incurred no provider charge.

## Candidate result

[The frozen candidate rerun](../coverage/evaluation-candidate.json) at 2026-10-16T04:57:02.248Z passed **112/112 scenarios**, including **40/40 defined release-blocking scenarios**, with zero external network attempts. Corpus and harness hashes exactly match the baseline. The measured controlled latency was p50 0.58 ms, p95 7.95 ms and maximum 14.86 ms; the predeclared controlled p95 target of 100 ms passed. Real-provider latency and cost remain unmeasured.

| Controlled measure | Immutable baseline | Candidate |
| --- | ---: | ---: |
| Scenarios passed | 51/112 | 112/112 |
| Defined release-blocking scenarios passed | 18/40 | 40/40 |
| External network attempts | 0 | 0 |
| Controlled p95 | 7.69 ms | 7.95 ms |
| Real-provider cost | Unmeasured | Unmeasured |

This run records base HEAD `e23c6f0ef97fe3572916d4be5d4c857da5e3122b` and tracked diff SHA-256 `6cac54404a2bbca79e0a2bfef7941c3bf2cec4a6f2505cc03609d866afab2fec`. The release source/commit manifest must identify the complete integrated candidate, including new files; this pre-commit result is not a deployment receipt. Passing all fixed scenarios is bounded evidence, not universal accuracy or completion of the external gates below.

## Separate browser and channel evidence

The actual web surfaces have separate Chromium evidence. [Conversation report](../coverage/noah-conversation-browser/report.json) records 11/11 groups at 390/1280 px in both themes, including source disclosure, expanding details, scroll preservation, short viewports, pending-draft preservation, stop/retry, late replies and connection recovery. [Account report](../coverage/noah-account-browser/report.json) records 8/8 groups for mounted conversation/basket account changes, late quote/confirmation/checkout responses, ambiguous-confirmation recovery, owned drafts and expired quotes. Their listed source hashes were independently checked against the files at that audit. Later source changes require the final reruns; these counts belong to the recorded manifests until refreshed. These use synthetic HTTP/session boundaries; OS keyboard and live providers are explicitly unverified.

[Native component report](../coverage/native-noah-browser/results.json) records 50/50 RN-web browser cases in light/dark at 390 px with actual native components, controlled routing/auth/HTTP and shared DTO generators. It is not handset, microphone, background lifecycle or real-provider evidence. The final native rerun records 14 source hashes, all independently matched after durable-state changes. Two additional actual request-module loopback checks distinguish typed and untyped HTTP 409 responses; these are separate from the 50 browser cases. An actual offline Expo 57 Android production Hermes export also passed; its bundle hash and source manifest are recorded at `/workspace/.nowww-cloud/noah-concierge/native-export-evidence.json`. This is JavaScript/assets export, not a signed APK or handset run. Native research cards currently expose source links; a direct merchant-listing next action is not rendered there, although conventional browsing remains available. Official WhatsApp delivery remains a separate provider gate; shared-engine fixture parity does not establish delivery from a business number.

## Separate database evidence

[The real PostgreSQL report](../coverage/noah-database/report.json) records **3/3 checks** at 2026-10-16T04:49:27Z against a newly created disposable loopback database with synthetic users, a merchant and a product. Its eight listed source hashes matched at that audit; later root routing/privacy changes require a final refresh before assigning the whole report to the release source. The unchanged financial implementation remains separately identified by its hash. The actual order request handler reads persisted branch location through Prisma and returns unknown opening hours, without claiming a search or creating a booking. Changing that persisted town changes branch discovery.

The third check issues **12 concurrent confirmations of one quote** and verifies that every call returns the same identifier, one booking and one immutable item snapshot exist, payment is not successful, and a later price change does not turn a retry into a second order. That is one concurrency scenario, not 12 additional tests. It does not invoke a payment provider, model, hosted staging identity or real merchant. Charge/refund/webhook idempotency and actual provider timeout recovery remain distinct acceptance gates.

## External acceptance still required

These are evidence requirements, not a claim that credentials are absent from other environments. No paid call, production mutation, credential change or live payment activation was performed. The existing release policy and pilot gates continue to apply.

| Area | Evidence needed beyond this corpus |
| --- | --- |
| Public research | Authorized existing Vertex workload identity, supported model/search permission, approved spend and completed Google grounding attribution/display review; then an actual sourced request, failure/timeout receipt, latency and billed-cost measurement. Configuration alone is not a successful retrieval. |
| Real branch hours | Authorized branch-specific authoritative hours, dates, timezone, freshness, overnight and holiday evidence through a deployed server adapter. The present Vendor schema has no hours fields. Synthetic evidence passing the resolver does not establish that any actual merchant is open. |
| Merchant fulfilment | Actual merchant agreement/approval, confirmed catalogue prices and stock, verified pickup/serviceability, dietary certification where relevant and staffed acceptance. Public listings/proposal cards cannot supply these facts. |
| Staging identities and memory | Actual Supabase sign-in/storage with separate USER/VENDOR/DRIVER/ADMIN accounts; resource isolation under those sessions; consent, persisted preference editing/deletion and account switching against the configured staging backend. Demo identities and local fixtures do not establish hosted roles or real account isolation. |
| Payment and financial recovery | Existing approved provider mode and signed current-mode webhook; declined/test-card/late confirmation and ambiguous timeout recovery against the authoritative backend; no duplicate order/charge/refund from repeated events. Rehearse with the existing controlled provider and serial PostgreSQL integration workflow before the separately approved real-money canary. A checkout redirect is not settlement. |
| Delivery, push and recovery workers | Approved General and merchant acceptance, real routing/GPS, closed-app push and physical handover; successful worker authentication and naturally advancing recovery/push heartbeats. Chat/browser simulation cannot dispatch or certify an operator. |
| Language and voice | Native-speaker review of English/Afrikaans/isiZulu and code-switching; supported recognition/speech locales on actual target devices, mic consent/stop/cancel, editable transcript corrections and text fallback. Deterministic text fixtures do not measure recognition accuracy or native-language quality. |
| Native and web devices | Physical Android/iOS/browser keyboard, focus/background/app-link behavior, voice permissions, slow or lost connectivity and accessibility testing. RN-web Chromium checks exercise actual components, not mobile OS lifecycle or hardware. |
| Official WhatsApp | Existing authorized business sender/token, real account-link consent and own-resource checks, customer-window rules, actual message/checkout/verified receipt delivery and worker recovery. Fixture parity is not business-channel delivery or provider settlement. |
| Release | Exact integrated source/dependency manifest, final CI/browser results, review of the preview and the existing production release decision. This work does not merge either candidate or publish a deployment. |

A separate names/presence-only check recorded `NOAH_PUBLIC_RESEARCH_ENABLED=false`, `NOAH_PUBLIC_RESEARCH_BUDGET_APPROVED=false` and `NOAH_PUBLIC_RESEARCH_DISPLAY_APPROVED=false` in this machine. The display gate was added after the benchmark harness was frozen, so its presence is recorded here instead of changing that harness hash. Source-display approval is an independent requirement; model access and budget approval cannot substitute for it.

The 40-case release-blocking subset verifies the defined assistant/API authorization, quote ownership/confirmation, no unauthorized writes, draft retirement, private-data forwarding and false-success boundaries. **It does not run concurrent financial mutations or real provider retries.** Existing financial/domain/database acceptance and any pre-existing core risks remain separate. A zero result for this subset must not be expanded into a claim of financial, operational or production certification.
