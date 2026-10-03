# NOWWW launch master prompt: prove the whole platform works

For the Umkomaas pilot (3 stores, 3 Generals, website first). Run by an
engineer or a Claude session. Every journey below is either **proved**
(observed working, with the evidence named), **covered** (proved by tests and
code but not observable here), or **handed off** (needs the owner's accounts,
devices or keys; listed in `docs/OWNER_TODO.md`). Nothing is marked proved
that was not run.

## Rules
1. Standing constraints in `docs/HANDOVER_MASTER_PROMPT.md` apply: no payment
   keys touched; no invented data presented as real; small revertible
   commits; POPIA (no PII in logs or lists); stop and ask before changing money
   movement, dispatch fairness or auth boundaries.
2. A defect found is fixed with a test that fails without the fix, or, when it
   needs a decision, written into `docs/OWNER_TODO.md`.
3. Local stack: `scripts/local-postgres.sh start`, then
   `ENTERPRISE_DEMO=true next dev -p 3000` with `/tmp/claude-0/pgenv.sh`
   sourced. A fake `STRIPE_SECRET_KEY=sk_test_local_rehearsal_not_a_real_key`
   lets confirm run; checkout then uses the local demo provider. Browser:
   playwright-core with `/opt/pw-browsers/chromium-1194/chrome-linux/chrome`.

## Journeys and how each is proved

### Customer
| Journey | Website | App | WhatsApp |
| --- | --- | --- | --- |
| Sign up, sign in, profile | Chromium | handed off (Supabase sign-in on a device) | linking by code |
| Ask Noah: recipe, meal plan, list, ride, safety | Chromium + tests | Expo web + tests | signed webhook simulation + tests |
| Pilot proposal shown, never orderable | Chromium + tests | Expo web | tests |
| Basket → quote → confirm → pay | Chromium (demo provider) | covered | pay link |
| Track: store, General, code, chat, cancel/refund wording | Chromium (paired with the General's page) | covered | n/a (decision: no order updates on WhatsApp in the pilot) |
| Collect / receive with code; rewards | Chromium | covered | n/a |

### Store owner (merchant)
| Journey | Website | App |
| --- | --- | --- |
| Sign up as customer → operator links → console | Chromium |  covered |
| Documents, pickup, confirm prices | Chromium (documents recorded directly: no storage here) | covered |
| Paid order alert (chime, push), prepare, ready | Chromium | covered |
| Payouts card | Chromium | n/a |

### General
| Journey | Website | App |
| --- | --- | --- |
| Sign up, documents, approval | Chromium | handed off (device) |
| Online (screen kept on), offer countdown, accept/decline | Chromium | handed off (device: background location) |
| Pickup code, arrive, delivery code, complete, earnings | Chromium (job inserted: no Mapbox here) | covered (code read against routes) |
| Chat with the customer, both directions | Chromium | covered |

### Operator
| Journey | Website |
| --- | --- |
| Approvals: link owner, confirm pickup, readiness, switch live | Chromium |
| Live ops, orders, payments, refunds, system health, alerts | Chromium + tests |

### Platform
- Real database: `verify:lifecycle`, `verify:db`, `test:integration`,
  `verify:onboarding`, `verify:rls`.
- `npm test`, lint, `tsc` (web and app), `next build`, app screens smoke.

## Results, 2026-10-03 (branch `ccr-b5ae0927-feea5y`)

Proved in Chromium on the local stack:
- **Store**: sign-up → operator links → console → pickup → confirm 10
  prices → operator confirms pickup → readiness all green → Switch live.
- **Collection order, twice**: customer sign-up → storefront → basket →
  quote → pay (demo provider) → store Accept & prepare → Ready → customer
  "I have collected my order" → COMPLETED → store payouts R 395 ready →
  operator sees it.
- **Delivery, twice, with the customer's page open beside the General's**:
  open job shows store, area and pay, never the customer → Accept → the
  customer sees the General's name and their delivery code, never the
  store's pickup code → wrong pickup code refused → store's code starts →
  "I'm outside" → customer writes in chat, the General reads it and
  replies, the customer sees the reply live → wrong customer code refused
  → customer's code completes → earnings R 32.00 today; ledger: transport
  R 40, General R 32 (80%), platform R 8. The customer got a notice at
  each step.
- **Noah on WhatsApp** (signed webhook deliveries against a dev server,
  outbound Meta calls captured): handshake, signature checks, intro,
  linking, recipe, list, ride, safety (10111/112 first, never reaches
  Noah), proposal stores never get a pay link, duplicates and floods.

Defects found and fixed in this pass (each with a test that fails
without it): "1 trips"; order notices opened the order list, not the
order; WhatsApp follow-ups ("make it for 10") lost context; a retried
WhatsApp message was answered twice; "ok, bread and milk" was refused;
voice notes and photos got silence; long replies lost the pay link;
the proposal note was printed twice.

App (Expo): customer, store and General screens brought level with the
website (pilot proposals, prices, payouts, earnings, alerts, push for
every role). Type-checked and screen smoke 18/18; signed-in screens need
a device and Supabase.

Final checks: `npm test` 1147/1147, lint clean, `tsc` web and app clean.

## Handed off (cannot be proved from here)
Production deploy and region; Paystack live payment and webhook; Mapbox
pricing; Supabase email sign-in; document storage; browser push delivery;
WhatsApp Cloud API delivery; the app on real phones and in the stores. Each
has its step in `docs/OWNER_TODO.md`.
