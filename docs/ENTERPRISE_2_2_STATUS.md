# Enterprise 2.2 / Noah Section 17 — implementation and acceptance

Updated 8 October 2026. Review branch: codex/noah-constraints-2-2, PR #34. This is a release candidate, not a completed production solution. Production has not been changed by this increment.

## Evidence and traceability

| ID | Observable behaviour | State | Evidence / environment | Remaining gate |
| --- | --- | --- | --- | --- |
| CORE-001 | Signed quote, immutable lines and idempotent order confirmation | PARTIAL | Unit/WhatsApp tests; existing provider compensation tests; new Postgres confirmation race suite | CI transaction proof and authorised provider rehearsal |
| CORE-002 | Counted inventory is held atomically; unpaid expiry releases once | PARTIAL | Additive InventoryHold migration; row locks, counted decrements and rollback; tests/integration/cart-inventory-postgres.mts | Real Postgres CI and merchant stock operating agreement |
| NOAH-001 | Merchant/budget/dietary constraints survive follow-ups | VERIFIED | Local pure engine/channel tests and N17 parser benchmarks | Native language evaluation remains unverified |
| NOAH-002 | Dietary selection requires current product-specific evidence | VERIFIED | Local negative cases for names, expired/revoked records, vegan/vegetarian, allergen exclusions and unspecified allergies | Authorised operator must review actual sources; fixtures are not certification |
| NOAH-003 | Shared cart versions reject stale web/WhatsApp edits and quotes | PARTIAL | Canonical owned CommerceCart; CAS edits; strict owner route tests; signed cartVersion; Postgres race tests added | CI, staged migration and browser/device rehearsal |
| NOAH-004 | Full-cart budget includes quoted fees and earlier confirmed orders | PARTIAL | Integer-cent cart validator; per-merchant consumption retains remaining items and cumulative commitment | Postgres CI and actual multi-merchant fee/serviceability data |
| NOAH-005 | Truthful customer progress and complete pack quantities | VERIFIED | Removed timer-based stage claims; known inadequate stock or >20 packs produces a visible gap; batch cart addition validates before local mutation | No streamed server stages are claimed; verify actual inventory feed |
| NOAH-006 | Licensed bounded Google research feeds sourced recommendations only | MISSING | Current engine labels recipe knowledge as not checked on the web | Licensed provider scope/budget, isolated adapter, source attribution and injection tests |
| LANG-001 | English/Afrikaans/isiZulu text/voice and code-switching preserve critical meaning | PARTIAL | Bounded English parser and model fallback exist; 10 native-review benchmark requests defined | Consent-based speech flow, typed multilingual extraction and native-speaker evaluation |
| WA-001 | Web and WhatsApp use the same authenticated cart and confirmation policy | PARTIAL | Shared cart wired into current web and linked-account WhatsApp paths; fixture channel tests | Physical device UAT, stale-cart/basket refresh and outbound delivery receipt |
| ADM-001 | Product evidence review requires allowlisted operator and verified MFA | VERIFIED | New evidence write endpoint; AAL2 read only after exact token/auth subject verification; unit adversarial checks; transactional audit writes | Existing unrelated admin routes are not newly covered by this MFA guard |
| PAY-001 | Real provider-signed event proves successful authorised checkout | BLOCKED | Production read-only health 2026-10-08T19:32:14.363Z: Paystack test mode; paystackWebhookProven=false | Authorised sandbox order and matching signed provider event; live activation separately approved |
| OPS-001 | Recovery/push schedulers run continuously | BROKEN | Same production health: recovery last 13:08:38.907Z, push last 13:08:48.738Z; WhatsApp worker 19:30:06.721Z; one failed reply | Repair existing external scheduled jobs and observe repeated heartbeats |
| CUS-001 | Email sign-in works | PARTIAL | Founder reported successful received email/sign-in; production receipt 07:56:03.992Z | Repeat staged new/existing customer UAT |
| CUS-002 | Real signature request reaches editable cart and authorised checkout | BLOCKED | Recipe/cart/quote implementation exists; no authorised real merchant catalogue rehearsal observed | Merchant-supplied availability, current prices and product evidence; complete staged journey |
| UX-001 | NOWWW visual identity stays intact | VERIFIED | No CSS, lockup, typography, palette, imagery or marketing-copy redesign in this increment | Material new cart/voice/language/research UI requires visual preview before implementation |
| EVAL-001 | Representative measurable acceptance scenarios | PARTIAL | 100 scenarios in benchmarks/noah/scenarios.json; 55 exercise actual deterministic parsing | Remaining 45 need authorised E2E/native review; no production accuracy claim |
| MER/GEN/PAY | Merchant fulfilment, General dispatch, reconciliation and refunds | UNVERIFIED | Existing implementation retained; no live operational rehearsal in this increment | Staffed authorised sandbox lifecycle and finance reconciliation |

## Implemented contracts

- Authenticated shared cart: GET/PUT /api/agent/cart. Ownership comes from the verified session. PUT uses expected version; changes increment it. No submitted customer ID or monetary total is trusted. Ordinary edits preserve omitted constraints; explicit new-basket reset clears constraints and cumulative commitment.
- Quote/confirmation: public quotations require cartVersion. Server reloads prices/evidence and checks the complete remaining cart plus quoted fees and previous confirmed-order totals. Each merchant/category remains a separate order and checkout; a globally optimal consolidated checkout is not implemented.
- Confirmed orders consume only their lines. Commitments remain conservative through unpaid cancellation/expiry; explicitly start a new basket to reset the budget cycle after reviewing outstanding orders. No automatic rollback writes over a later customer edit.
- Counted stock means unreserved units, not a gross physical count. Null remains explicitly untracked. Final confirmation locks merchant eligibility and product rows, validates price/name/category/evidence and reserves available units. A hold lasts 30 minutes; recovery cancels an unpaid order before restocking. Paid/refunded orders do not imply a physical return. Existing late-payment-after-cancellation refund/review logic remains the compensation path.
- Product evidence is reviewed source metadata, not an AI or merchant-name certificate. New operator writes require an allowlisted ADMIN and an auth-service-verified AAL2 session; revocation, expiry and private audit history are supported. The public summary excludes operator identity. Halal requests require reviewed evidence for every selected product; missing proof becomes a gap.
- Unknown pack size remains visibly uncertain; the system does not claim sufficient coverage. Known shortages/order quantity limits become gaps. Store selection remains a bounded greedy heuristic; no global cheapest/all-in/serviceability optimum is claimed.
- The response remains one honest pending state until real results arrive. There is no fabricated chain-of-thought or timer-based research/stock-stage claim. Current cart quantities are editable in the existing layout.

## Verification and deployment

Local unit suite and 55 parser benchmark checks run without real provider data. The review PR's CI must prove migrations from empty and from main, real PostgreSQL transactional invariants, full web build and mobile bundle/screen smoke. See PR checks for the exact tested commit. PostgreSQL server binaries are absent locally; no local real-database success is claimed.

Do not apply this migration by prisma db push. Review the additive SQL; rehearse prisma migrate deploy against an isolated staging database and confirm schema agreement. Capture a restore point and compatible application rollback plan. These nullable stock/evidence columns and separate tables preserve old application compatibility, but old writers do not enforce new cart/inventory rules; rollback therefore requires disabling new checkout until reconciled.

Production is still BLOCKED. Repair the existing recovery and push jobs at https://console.cron-job.org/jobs (GET /api/cron/recovery and /api/cron/push every five minutes with the securely stored Production CRON_SECRET). Do not invoke recovery just to manufacture proof: it may retry refunds/payouts. Verify repeated scheduled heartbeats.

Supply an authorised non-preview merchant, confirmed products/pack sizes, counted stock contract, dietary sources and verified pickup/serviceability. Rehearse the Section 17 curry request through explicit customer approval, sandbox payment, signed provider event, merchant acceptance, delivery/collection and reconciliation. Fixture merchants must never be written to production or used to represent an agreement. Production deploy/live financial activation/material design changes retain the founder gates in MASTER_BUILD_DIRECTIVE_2_2.md.
