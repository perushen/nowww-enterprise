# Enterprise 2.2 execution state

Evidence collected 8 October 2026. This is a continuation record, not launch approval.
Baseline: `main` at `a29c07e0329371ffe7b92a36780cc0a9fb4ba196`.
All 97 locally changed/untracked implementation files matched that remote tree before this increment.
The local Git HEAD is an older snapshot: publish only the reviewed file allowlist on a branch based on current remote main. Never push/reset the entire snapshot.

## Requirement traceability

| ID | Observable behaviour | State | Evidence and environment | Dependency | Release gate |
| --- | --- | --- | --- | --- | --- |
| CUS-001 | Email sign-in completes a round trip | VERIFIED | Production health has `emailSignInProven=true`, last receipt `2026-10-08T07:56:03.992Z`; founder reported receiving email and signing in | Repeat new/existing customer UAT for pilot | Customer UAT |
| CUS-002 | Customer discovers, quotes, confirms and pays for an authorised branch | PARTIAL | `lib/agent-commerce.ts`, quote/confirmation tests and hosted checkout adapters exist; no authorised paid merchant journey observed in this cycle | Authorised, non-preview merchant and confirmed catalogue | E2E-01 |
| MER-001 | Merchant processes branch orders | PARTIAL | `lib/merchant-orders.ts`, `/api/vendors/orders/ack` and merchant portal exist; no staffed merchant rehearsal observed | Merchant/operator availability | E2E-02 |
| GEN-001 | General accepts, picks up and delivers once | PARTIAL | `lib/dispatch.ts`, `lib/dispatch-offers.ts` and driver portal exist; provider/device lifecycle not rehearsed here | Approved General and dispatcher | E2E-03 |
| ADM-001 | Admin access is locked and sensitive operations are scoped | PARTIAL | Production health `adminLocked=true`; existing permission tests. Privileged MFA and operator UAT not verified here | Approved operator and MFA evidence | E2E-04, E2E-13 |
| CORE-001 | Quote changes and retries cannot silently rewrite an approved order | PARTIAL | Existing signed quotes, fresh catalogue checks and immutable order lines in `lib/agent-commerce.ts`; not a stock-reservation proof | Real PostgreSQL/provider rehearsal | Financial safety |
| CORE-002 | Concurrent buyers cannot consume the last tracked unit twice | MISSING | Product schema inspected: boolean availability; no counted-stock reservation contract found | Stock model, merchant operating contract and concurrency/compensation tests | E2E-11 |
| PAY-001 | Signed Paystack events confirm the matching payment | BLOCKED | Production health at `2026-10-08T18:11:30.413Z`: `paystackWebhookProven=false`; `/api/checkout` reports Paystack test mode | Sandbox payment and signed webhook; separate live activation approval | E2E-01, E2E-10 |
| PAY-002 | Ledger, refunds and settlements reconcile | PARTIAL | Existing ledger/refund/payout implementation and tests; no complete branch/General reconciliation rehearsal in this cycle | Sandbox lifecycle and finance operator | E2E-04, E2E-16 |
| NOAH-001 | Named merchant and spending limits survive meal adjustments | VERIFIED | Local tests in `tests/noah-constraints.mts`; Sunday Braai remains a literal meat merchant, never a second recipe; unknown merchant yields a gap | Production deployment approval | Discovery safety |
| NOAH-002 | Model, meal, shopping-list and search paths cannot offer an already over-budget draft | VERIFIED | Local shared-engine route/channel tests; model quantities checked against catalogue cents; zero limit enforced; blocked plans produce no review link | Production deployment approval | Discovery safety |
| NOAH-003 | Full checkout including fees remains bound to the requested budget after edits | PARTIAL | Draft item totals are constrained; notes explicitly leave fees unverified. Existing basket/quote flow does not persist this discovery budget | Carry constraints through draft version and signed quote; renewed approval on change | E2E-12 |
| NOAH-004 | Licensed, bounded public research is isolated from inventory/authority | MISSING | Shared engine explicitly says live web information is unavailable; no licensed research adapter found | Provider product/account/budget decision and source-injection tests | E2E-14, E2E-15 |
| NOAH-005 | Product-specific dietary/certification evidence controls matching | PARTIAL | Existing labelled-product halal rule is a merchant claim, not verified certification. Full vegan/allergen enforcement in deterministic recipes remains unverified | Product-specific evidence model and hard-constraint validator | E2E-05, E2E-06 |
| LANG-001 | English/Afrikaans/isiZulu speech and code-switching preserve critical entities | MISSING | Current WhatsApp voice-note test exercises a text fallback, not transcription. No commerce ASR/native-review evidence collected | Speech adapter, consent, real recordings and native reviewers | E2E-07, E2E-08 |
| WA-001 | Production API token and selected phone are accepted by Meta | VERIFIED | Read-only protected diagnostic after production redeploy: both probes HTTP 200, 8 October 2026 | No claim of token expiry or end-to-end delivery follows | Provider access only |
| WA-002 | Signed inbound messages reach durable processing and replies reach a device | PARTIAL | Production signed-inbound receipt `2026-10-08T17:46:31.783Z`; worker heartbeat `2026-10-08T18:10:04.985Z`; one failed reply remains. Physical current-token reply not reported | Customer device test and failed-reply review | E2E-09 |
| WA-003 | Web/chat share cart versions and voice orders | PARTIAL | Shared discovery, expiring review selections and linked WhatsApp checkout exist. Web/chat use separate editable drafts; voice remains missing | Canonical versioned cart and ASR | E2E-09 |
| SEC-001 | No authority comes from model prose, phone matching or public proposal URLs | PARTIAL | Existing identity/signature/permission tests; new model budget/merchant adversarial tests. No full threat-model completion claim | Role, tenant, media, audio and research adversarial review | E2E-13, E2E-14 |
| OPS-001 | Recovery and push run continuously | BROKEN | Recovery last ran `2026-10-08T13:08:38.907Z`; push scheduler heartbeat `2026-10-08T13:08:48.738Z`; both stale at fresh production check. WhatsApp worker is recent | Repair existing external scheduler jobs, then observe repeated heartbeats | Pilot operations |
| OPS-002 | Recovery/rollback/capacity are demonstrated | UNVERIFIED | No new restore or load rehearsal performed. Existing health's milestone percentage is configuration inventory, not release evidence | Disposable environment and representative workloads | E2E-17 |
| UX-001 | Approved lockup, copy and 3D assets remain intact | VERIFIED | This increment changes backend discovery logic, tests and docs only; no component/CSS/image/layout changes | Future functional UI requires isolated preview | Founder visual approval |

## Architecture and dependency map

Next.js 16.2.10 / React 19 / Prisma 7.8 / Postgres / Supabase Auth; existing Vertex adapter; Paystack/Stripe hosted payment adapters; durable WhatsApp inbox and external scheduled workers.

Customer discovery uses `lib/noah-answer.ts` for web and WhatsApp. Pure recipe/list matching and catalogue-grounded model suggestions feed read-only drafts. Identity, quoted prices and explicit confirmation are enforced in separate commerce services. A provider-signed payment event advances payment state and ledger/receipt work. Merchant state feeds dispatch offers; driver evidence and finalisation feed earnings/payout records. This is a code map, not proof that every real-world step has passed.

The first operational dependency chain is: authorised merchant/catalogue + customer sign-in → deterministic quote → sandbox provider receipt → merchant acknowledgement → eligible General/manual dispatch → delivery proof → reconciled finance. Continuous recovery/push scheduling is required throughout. Voice/research additionally require provider/consent/native-review decisions; they cannot certify stock or payment authority.

## Risk register

| Severity | Finding | Immediate containment / next action |
| --- | --- | --- |
| P1 | Recovery/push scheduling stale | Keep pilot blocked. Inspect existing jobs at `https://console.cron-job.org/jobs`: GET `https://nowww.co.za/api/cron/recovery` and `/api/cron/push`, every five minutes, `Authorization: Bearer <CRON_SECRET from the Production Vercel project>`. Match the currently deployed secret securely; do not paste it into chat. Confirm repeated fresh heartbeats, not just one successful test run. |
| P1 | No signed Paystack proof, test keys | Configure the test webhook at `https://nowww.co.za/api/webhooks/paystack`; perform an authorised sandbox checkout. Do not bypass the proof flag or turn on live money to make health green. |
| P1 | No counted-stock concurrency/compensation contract | Define tracked/untracked stock honestly; implement reservations and payment/merchant rejection compensation before declaring E2E-11 passed. |
| P1 | Dietary labels are not verified product evidence | Do not call certification verified or consider a disclaimer a completed allergy/halal requirement. Add evidence-backed matching and negative cases. |
| P2 | Draft constraints do not travel through every later cart/quote edit | This increment refuses unsafe discovery selections; add canonical cart/version and quote budget invariants next. |
| P2 | Voice/research/native language evaluation missing | Build adapters and isolated UI preview after provider/consent decisions; authenticate consequential actions separately. |

## Decision record

Use pure, bounded English constraint extraction and deterministic catalogue validation rather than introducing a new model/provider or trusting prompt obedience. Merchant names match literally after Unicode/case/whitespace normalisation; similar stores are not substitutes. A merchant named Braai is removed from dish parsing. Meat-specific merchant requests leave other ingredients available at other stores. Consecutive recognised meal adjustments retain existing constraints; explicit limits replace earlier ones. Strict `under` excludes equality; inclusive limits permit equality. Currency/unsafe amounts are not silently ignored. Duplicate model picks collapse to the displayed quantity.

An over-budget selection keeps recipes as labelled knowledge but emits no actionable meal/list plan, selected products, or proposal link. Under-budget partial matches are not declared complete/all-in: missing ingredients and unknown fees remain visible. No stock, certification, serviceability, optimal package/global-budget solution, price-stability or multilingual parsing claims are added. Supported grammar is bounded; quotation/negation, complex multi-merchant clauses and additional languages need typed-intent clarification/validation, not a claim of complete natural-language understanding.

No dependencies, schema, migrations, production keys, paid commitments, public visual assets or live messages changed. Revisit the parser when adding multilingual typed intents, canonical carts and product evidence; retain these adversarial cases as regressions.

## Checks and continuation

Baseline: `npm test` — 1,314 passed, zero failed/skipped.
After the increment: `npm test` — 1,327 passed, zero failed/skipped; `npm run typecheck`, `npm run lint`, `npm run build` passed locally. Model tests use a stub, route/channel tests use fixture catalogue/database seams: they verify server behaviour, not a live Vertex/Meta/payment transaction. Current PR CI results must be checked separately, including its actual Postgres job.

Changed code: `lib/noah-constraints.ts`, `lib/meal-plans.ts`, `lib/noah-answer.ts`, `lib/ai/noah.ts`, `lib/noah-review.ts`, `lib/messaging/whatsapp-noah.ts`; tests: `tests/noah-constraints.mts`, `tests/noah-reasoning.mts`, `tests/noah-channel-parity.mts`.

Production remains the previously approved WhatsApp checkout release. The new discovery safeguards stay on a review branch until founder approval for production deployment. No migration is needed; before release, record the current production deployment and verify rollback to that compatible build. Full directive status: **PARTIAL; pilot BLOCKED; enterprise capacity UNVERIFIED**.

Next safe engineering increment: product-evidence-backed dietary constraints and canonical versioned draft/quote propagation of budget and merchant constraints. In parallel, the founder/operator repairs recovery/push jobs, verifies a physical WhatsApp reply, supplies an authorised non-preview merchant and completes the sandbox order lifecycle. Never write fixture merchants to production or approve a prospective partner without authority.
