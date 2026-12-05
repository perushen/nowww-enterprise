# NOWWW — handover master prompt

Paste this whole file as the first message to whoever or whatever continues
this build. It is written to be read cold, by someone with none of the
context, and it tells the truth about what is proven and what is not.

---

## Who you are and what this is

You are continuing work on **NOWWW**, an agentic commerce platform for South
Africa: rides, food, groceries and deliveries, with an assistant called Noah
that places real orders rather than describing them.

Stack: Next.js 16 (App Router), Prisma 7, Supabase (auth + storage), Paystack
(payments and payouts), Mapbox, Expo SDK 57 for mobile.

Live at **https://nowww.co.za**. Repository `perushen/nowww-enterprise`.

**Read `AGENTS.md` before writing any Next.js code** — this is not the Next.js
in your training data, and the versioned docs are in
`node_modules/next/dist/docs/`. For mobile, read
https://docs.expo.dev/versions/v57.0.0/.

---

## Standing constraints — these are not negotiable

1. **Never touch payment credentials, keys, or payment environment
   variables.** The owner handles Paystack keys. Write payment *code paths*,
   never secrets.
2. **Never fabricate merchant, product, driver or pricing data and present it
   as real.** All demo data lives in an explicitly labelled seed with a `DEMO`
   flag. A fabricated discount is a promise about money made to somebody who
   will act on it.
3. **No mass refactors.** Small, reviewable, independently revertible commits.
4. **Never mark something done that you have not executed and observed
   working.** "It should work" is a failure. Run it.
5. **Do not delete or rewrite existing migrations.** Additive only.
6. **Respect POPIA**: no PII in logs, no OTPs or tokens in list responses, no
   PII in error traces.
7. **If a change would alter money movement, dispatch fairness, or auth
   boundaries, stop and ask.**

### The working method that found every real bug here

**Verify a guard by breaking the thing it guards.** Every test and tripwire in
this codebase was confirmed by deliberately introducing the fault it exists to
catch, watching it fail, and restoring. This is not ceremony. It caught:

- a screen smoke that passed a screen I had deliberately broken, because Metro
  had served a cached bundle — the harness looked trustworthy while testing
  nothing;
- a handover-OTP tripwire with two holes, found only by deleting the stripper
  it guarded;
- an importer that would have grown its own price rules.

**Prefer evidence over assertion.** `readinessStatus` is derived, never
hardcoded. `paystackWebhookProven` is a row written when a signed webhook
arrived. `emailSignInProven` is a row written when somebody completed an email
round trip. A permanently-green claim reads as verified and is worse than no
claim; this codebase has removed one already.

---

## 12 October: combined storefront, merchant, General and ride build

### Latest continuation checkpoint

The [completion record](BUILD_COMPLETION_STATUS.md) is the authoritative next
checkpoint. PR #45 adds native link adaptation, production association and actual
APK tooling. Source `790f905` installed and launched on Android35 in
[run 38374326601](https://github.com/perushen/nowww-enterprise/actions/runs/38374326601),
with light/dark palettes, anonymous dashboard/rider guards and cold/warm tracking
links verified. Application source matches the release. Required CI and 1,497
unit tests passed. Emulator proof is separate from handset, signed-in storage/
GPS/push, real providers and staffed acceptance. Disk capacity caused the initial
emulator failure; freeing unused disposable-runner SDKs resolved it. Do not
restart completed builds or retry mismatched cron credentials unchanged.

PR #44 is merged as `8bfe6e1` and both Vercel deployment statuses succeeded.
Its release passed 1,486 unit tests, web/mobile typechecks, lint, production
build, 46 PostgreSQL integration checks and the existing domain/RLS suites.
The rebuilt local web passed 31 browser journeys; deployed read-only smoke
passed 9/9. Native ride 26/26 and dashboard 20/20 checks exercise synthetic
boundaries, not physical journeys.

The separate non-payment operations worker preserves existing paid dispatch
selection and records its own heartbeat. It never runs financial recovery.
The source scheduler selects operations plus push; recurring calls are currently
blocked by a confirmed `token_mismatch` against the canonical production origin.
See [OPS.md](OPS.md) for the actual run evidence and secure binding repair.
The production Actions provider diagnostic found its eleven selected management,
Expo and Firebase bindings unavailable. It does not prove those accounts do not
exist. See [PROVIDER_ACCESS_CHECK.md](PROVIDER_ACCESS_CHECK.md).

The internal Android builder validates the deployed public auth configuration
and upstream auth service, preserves production signing, and builds a separate
`co.za.nowww.app.pilot` APK. Its original copied-config import failure is fixed
and local Expo prebuild passes. PR #45's successful actual emulator check and
artifact are linked in the completion record above. See
[INTERNAL_ANDROID_PILOT.md](INTERNAL_ANDROID_PILOT.md).

The fresh GET-only merchant audit still reports two stores and two proposals,
with merchant/operator sessions unavailable. The hosted live preflight remains
`BLOCKED`. Keep real merchant agreement, document validity, stock/photos,
shop-door pin, approved General, handset UAT, staffed journey, signed provider
verification and settlement evidence separate. Paystack approval is pending.
Earlier dated evidence below is historical; do not restart completed work or
claim that code, simulator or browser results establish TRL 7.

### Subsequent non-payment swarm

The current build adds native merchant/General cancellation and serial polling,
bounded session/token initialization, independent action/update errors and
account-scoped location/push followups. Native rider routes invalidate late
quotes and GPS fixes, lock during confirmation, retain the same signed token
on retry, and use the existing server-priced ride tiers with explicit review.
Client fixes preserve the server auth, approval, dispatch, money and handover
rules.

Repeatable commands now include `verify:native:ride:browser`,
`verify:native:dashboards`, `merchant:preflight`, `scheduler:check` and
`verify:scheduler`. Read README for the native dashboard's explicitly synthetic
loopback Metro bindings. CI exports Android bytecode and retains labelled
native browser evidence. The merchant audit is GET-only and requires existing
sessions; it never approves records, fetches identity documents or publishes
inventory. See [MERCHANT_ACCEPTANCE.md](MERCHANT_ACCEPTANCE.md).

The actual GitHub scheduler `mode=check` run **38207648492** succeeded, proving
existing Actions bindings and public health access. It did not send a cron
credential or invoke a worker; matching and regular cadence remain unproven.
Both production pilot stores remain proposals. The cloud workspace has no
authenticated Expo account/project binding; remote EAS configuration is unknown.
Do not equate an Android export with an APK, or synthetic GPS/push checks with
handset proof. See [MOBILE_BUILD.md](MOBILE_BUILD.md), [OPS.md](OPS.md) and the
dated pilot checklist for the remaining access/participant gates.

The owner requested the storefront update to ship, light/dark polish and a
working pilot within four days. The dated acceptance checklist is
[PILOT_BUILD_2026-10-16.md](PILOT_BUILD_2026-10-16.md); it uses PILOT.md's
staffed first-merchant canary before expansion. Paystack approval remains pending.

- The two storefront commits from PR #41 are integrated. Product provenance,
  photo precedence, proposal ordering guards and indicative prices remain intact.
  Empty image panels and badges follow the theme; mobile controls remain legible.
- Explore loads its catalogue without the removed delivery-address card.
- Merchant and General dashboards serialize polls, abort superseded reads after
  an action and ignore unmounted/account-replaced responses. Individual endpoint
  failures are visible without dropping successful panels. A 15-second timeout
  and retry prevent a stuck read from stopping all future updates. Polling never
  clears failed-action messages. Merchant identity, paid-order attention and
  metrics are near the top; the product editor is locked during a save.
- General code entry mirrors the existing server contract: six-digit pickup
  verification, a recipient code for delivery completion, no recipient code
  for ending a ride. Pending approval cannot enable online/accept controls.
- A route edit cancels a slow ride quote; an old response cannot restore a
  signed review or comparison fares. Confirmation locks the route. Account
  changes reset the form, and failed checkout retries the same created request.
  Server payment, auth, dispatch, pricing and handover rules are unchanged.

Observed against the rebuilt local production application: both typechecks,
lint, **1,419 unit tests**, production build; all PostgreSQL verification
(44 integration tests, 107 domain, 22 lifecycle, 32 onboarding, 14 rate-limit,
42 RLS checks); smoke **9/9** and platform API checks **45/45**. Browser evidence
covers **6 onboarding**, **8 storefront**, and **16 merchant/General/rider
theme/viewport journeys plus one delayed-poll regression**. The previous build
failed the retained merchant error, retained General action error and stale
quote regressions; the corrected build passed them.

The new browser commands are `verify:storefront:browser` and
`verify:pilot:browser`. CI runs all browser commands against the built application
and uploads labelled synthetic evidence. The fixtures never contact providers
or write real accounts/payments. Their reports distinguish a complete run from
partial results and explicitly say live providers were not verified.

The hosted read-only preflight still passes only **4/9**: configuration,
Paystack webhook proof, live payment mode, recovery and push scheduling are
blocked. Actual phone, inbox, storage, Mapbox, provider and physical handover
UAT remain required. Do not call this TRL 7 or enable live payments from local
test evidence. Cloud setup requirements now include staging Supabase/Mapbox
public bindings and their required network access; the owner supplies bindings
in environment settings, not chat.

## 12 October: onboarding correction and local end-to-end verification

The owner reports that business documents have been submitted to Paystack and
approval is pending. No live payment credentials, controls or production
merchant records were changed for this work.

- Customer, merchant and General onboarding now allow **Back from review**.
  Details and declarations survive correction; the previous submission error
  clears; Back and Finish remain disabled while registration is pending.
- The merchant introduction no longer names the wrong payment provider, and
  the General document step explains when to upload without exposing demo-mode
  implementation language.
- `npm test` applies the GitHub CI fixture configuration in its child process,
  so `npm run ci` works without extra shell exports. Test settings do not flow
  into the build or application.
- `npm run smoke` is GET-only, checks real database health and public catalogue
  responses, and recognises protected tracking. It no longer tries retired
  client-priced booking creation or expects an unconfigured admin page to open.
- `npm run verify:onboarding:browser` exercises the actual built onboarding
  screens at phone and desktop widths, with synthetic duplicate-contact and
  unavailable-service responses. It failed on all six journeys before the UI
  fix and passed all six afterwards, including correction, retained values,
  pending navigation guards and retry. No real account or payment is created.
  The web CI job runs it after the production build and retains labelled
  synthetic screenshots and a report.

Executed locally: `npm run ci` passed (both typechecks, lint, **1,410 unit tests**,
zero failures/skips, production build); `npm run verify:all` passed (44 integration
tests, 107 domain, 22 lifecycle, 32 onboarding, 14 rate-limit and 42 RLS checks).
After restarting the rebuilt production server, smoke passed 9/9, platform API
checks passed 45/45, all six onboarding browser journeys passed, and real page,
self-hosted font and protected-API checks passed. The three smoke regression
tests observed two failures before the smoke fix and passed all three after it.

These are local and synthetic-provider results. Actual phone/inbox/storage UAT,
current-mode signed provider payment, merchant participation and real
collection/delivery remain operational pilot gates. No hosted deployment or
Paystack approval was claimed.

## Earlier measured baseline

- **1062 tests pass** on 3 October, after PR #20 and the work below (1025 when
  this line was last written; 963 on `main` after #19 merged on 23 September),
  plus the PostgreSQL integration tests.
  `npm test`
- **Lint: silent — 0 warnings, 0 errors.** Keep it that way. Standing
  warnings are things a reader learns to scroll past, and the real one
  scrolls past with them.
- **Build clean.** `npm run build`
- **Mobile: 16/16 screens render.** `cd mobile && npm run smoke:screens`
  (needs `npx expo start --web --port 8081 --clear` running in another shell).
  **Point the app away from production when you run it:** start the bundler
  with `EXPO_PUBLIC_API_URL=http://127.0.0.1:59999` (a closed port) or a local
  API. The app's default is `https://nowww.co.za`, so without this the feed
  screen passes or fails on whether production answers — a sandbox that
  cannot reach it reports 15/16 for a tree that is 16/16. CI does this now.
  Run `npm ci` in `mobile/` first if `npm ls expo` reports "invalid": a stale
  `node_modules` tests versions the lockfile no longer names.
- **No schema drift.**

### Production readiness right now

    curl -s https://nowww.co.za/api/health | python3 -m json.tool

Measured from the owner's phone at 20:31 UTC on 22 September, after #16
deployed and the seven pending migrations were applied:
`readinessStatus: BLOCKED`, for two reasons, both setup rather than code:

1. **The recovery sweep has never run.** `CRON_SECRET` is set in production,
   but no scheduler calls the workers yet. The owner's external scheduler
   (cron-job.org) got 401 all evening; the likeliest cause is that the
   deployment predates the secret's last change. PR #18 makes the 401 say
   which of four causes it is.
2. **No signed Paystack webhook has ever arrived.** Clears itself on the
   first one; a test-mode payment proves it before live keys.

Advisory, not blocking: no OTP channel, a test Paystack key (correct until
Paystack activates the account), and no email sign-in ever completed.

**Two Vercel projects deploy this repository.** `nowww-enterprise` serves
`nowww.co.za` and is the only one that matters. `nowww-enterprise-aj6e` is an
accidental second import that serves nothing and doubles every push against
the free plan's 100-deployments-a-day limit. The owner was advised to
disconnect its Git integration, compare its variables with the live project,
and delete it once nothing is missing. Set variables on the live project,
and **redeploy after every change** — a variable takes effect only on a new
deployment.

---

## 3 October: onboarding verified in a browser, Noah's recipes and lists

`docs/POLISH_PROMPT.md` is the prompt for the production polish that
follows: phases, acceptance checks, and the first-store checklist for the
week of 5 October. In short:

- **Sign-up verified in Chromium** for customer, merchant and General, end
  to end against a local server; `verify:onboarding` 32/32 against
  PostgreSQL. Two real faults fixed: Umkomaas was not in the city list
  (pilot stores were labelled Durban), and a grocer's CSV import failed
  outright on the aisle "Dairy" (Butchery, Deli and Dairy & eggs added;
  common aisle words mapped).
- **Noah plans 20 dishes with their method** (`lib/recipes.ts`), several
  dishes in one message, and reads shopping lists line by line. Live stores
  are chosen before proposal storefronts, which are labelled "Pilot
  proposal" with no basket button. That one name is now used for every
  proposal merchant on every screen and channel (`lib/pilot-proposal.ts`).
- **Discovery loads 3000 products, not 250**, and the model sees what the
  customer named first.
- **A Food Lover's Market proposal storefront**
  (`scripts/seed-foodlovers-store.mts`): 215 invented products, every price
  marked unconfirmed, no card can be charged. Not seeded in production by
  this session.

Not verified: email sign-up with Supabase configured, document upload to
real storage, anything on a device, Noah against the live model.

## 3 October, later: four pilot audits, and what was fixed

PR #21 (recipes, design, go-live switch, Noah tab) was merged. Four
read-only audits then traced the pilot's journeys end to end:
1. a customer's order to payment;
2. a General's first delivery;
3. the store owner and the operator on day one;
4. the mobile app's release.
Their verified defects were fixed on branch `ccr-b5ae0927-feea5y`, each in
its own commit with a test that was seen to fail without the fix.

Fixed:
- **A pilot proposal can no longer become an order.** Checkout used to
  "settle" a demonstration: marked paid with no money, the store told, and
  Generals offered the job. Confirm, checkout and the store's ready step now
  refuse it. Confirm also refuses an unconfirmed price.
- **Push alerts are sent as soon as they are queued** (`after()` in
  `lib/notifications.ts`). Before, they waited for the daily cron.
- **The store owner, day one:**
  - linking keeps their profile, so they reach `/merchant`;
  - the script requires `--vendor` and refuses to take a store from a real
    owner;
  - the console shows the pilot-proposal state and finds its own role;
  - prices are confirmed in bulk;
  - new orders chime;
  - a payout card shows what is owed and paid;
  - operators are told when a live store moves its pin.
- **The General:**
  - the screen is kept on while online (a locked phone fell out of dispatch
    in 90 seconds);
  - offers show a countdown and Decline;
  - earnings show the ledger's share, not 80% of the basket;
  - the General is told when a customer cancels;
  - a fresh GPS fix is sent before acting on a job;
  - "today" means today in South Africa.
- **Recovery:** the store and operators are told when a ready order is
  cancelled for want of a General. Operators and the customer are told when
  a store sits on a paid order.
- **Mobile:**
  - a real iOS icon;
  - no camera, microphone or motion permissions;
  - background task and notification handlers registered at launch;
  - the ride screen is no longer prefilled with Umhlanga;
  - the build preflight refuses a build with no sign-in config;
  - a background-location disclosure.
- `scripts/generate-vapid-keys.mts` prints browser-push keys in the PEM
  form the server reads (`npx web-push` output does not work here).

An independent review of the branch then found six more issues, all fixed:
- magic-link and OAuth sign-in skipped the merchant/General landing;
- Accept waited on a GPS fix while the offer clock ran;
- every notification started its own push flush;
- the chime announced orders that were already waiting;
- the cancel notice named the wrong party and repeated on retry;
- a test passed for the wrong reason.
Real-database checks after the changes: `verify:lifecycle` 22,
`verify:db` 107, `test:integration` 23, `verify:onboarding` 32, all passing.

**Held back for the owner** (they change refunds, settlement, dispatch or
account data): self-cancel after preparing, operator cancel/refund/reassign
buttons, test-mode settlement, Paystack fees in the ledger, the
accept-vs-location-update race, and account deletion. They are listed in
`docs/OWNER_TODO.md` with everything else only the owner can do.

## What was fixed in this session, and why it matters

1. **The mobile app could not start at all.** `expo-router` was pinned to the
   old `6.x` line against SDK 57, which wants `~57.0.22`; Metro died before
   bundling. Every "mobile typecheck clean" was true and beside the point. CI
   now bundles the app and opens every screen, so this class of failure cannot
   recur silently.
2. **Email sign-in is now provable** (`emailSignInProven`), recorded on the
   round trip rather than the send. An OAuth code deliberately does not count.
3. **A catalogue importer**, reusing `validateProduct` — the server's own
   function, not a copy — with all-or-nothing writes.
4. **Both mobile build profiles pointed at the wrong host** (`*.vercel.app`
   rather than `nowww.co.za`), and Android app links omitted the apex, so the
   links customers actually receive opened a browser. Both fixed.
5. **DNS diagnosed by measurement** (`docs/DNS.md`): the domain is on
   Cloudflare, already serves, and carries live Zoho Mail — so the nameserver
   change Vercel keeps nudging for would take email down for no gain.

---

## The immediate goal: a 3+3 pilot

Three merchants and three drivers, real cards, real payouts, before a UNISA
event. Scaling to 20+20 afterwards.

**`docs/PILOT.md` is the runbook. Read it before touching anything
operational.** It is dependency-ordered and every step has a check, because
each one can fail silently.

The two gates that matter:

- **Gate A** (blocks merchant #2): a real paid order that confirmed *by
  itself*. Proves the money-in rail. Needs nobody's bank account.
- **Gate B** (does not block orders, but has a deadline): the payout lands in
  a real bank account. Until it does, the platform is holding other people's
  money — survivable for days, corrosive for weeks, and far worse for a driver
  than a merchant.

---

## Blocked on the owner — not solvable in code

| What | Why it matters | Lead time |
|---|---|---|
| **Paystack Transfers on the live account** | Separate approval from accepting payments; often off by default. Without it nobody gets paid. | **Days — start first** |
| Live Paystack keys + webhook URL `https://nowww.co.za/api/webhooks/paystack` | Clears `readinessStatus: BLOCKED` | Minutes |
| **Custom SMTP in Supabase** | The built-in sender is rate limited to a few an hour and not for production. Failure is silent. Zoho's free plan likely has no SMTP; Resend's free tier works with DNS records on `send.` and `resend._domainkey.` that do not touch the Zoho MX. | Under an hour |
| **Apply Supabase migration 005** (Actions → Apply Supabase policies, `apply`) | Creates the `product-images` bucket; until then "Add photo" fails at the upload. Needs `SUPABASE_DB_URL` in the `production` environment. `docs/PILOT.md` step 6. | Minutes |
| Supabase email templates → `token_hash` | `docs/CUSTOMER_LOGIN.md` has the change and the reason | Minutes |
| **An external scheduler** calling `/api/cron/recovery` and `/api/cron/push` every 5 minutes with `Authorization: Bearer <CRON_SECRET>` | The sweep recovers stuck transfers and lapsed offers. **Not** the GitHub workflow: the repository is private, and five-minute runs cost ~8,600 Actions minutes a month against ~2,000 included, which would stop CI too. `docs/PILOT.md` step 4. | Minutes — in progress 22 Sep |
| ~~Database migrations~~ | **Done 22 Sep, 20:26 UTC**, through the migration workflow: seven additive migrations, schema matches the datamodel. `docs/MIGRATION_BASELINE.md`. | — |
| `ADMIN_EMAILS` — a named operator | Somebody must approve documents and create payout recipients daily | Decision |
| Expo account (`eas init`) | No device build without it. `cd mobile && npm run preflight:build` reports it. | Minutes |
| Control Room: responder organisations, their fees, the terms sign-off, Twilio (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `NOWWW_VOICE_NUMBER`), then `NOWWW_CONTROL_ROOM_ENABLED=true` | `docs/CONTROL_ROOM.md`, "What the owner supplies". Charging the fee is decided and built first | Per region |
| Meta Business verification, then four `WHATSAPP_*` variables and the webhook URL | Noah answers on WhatsApp once they are set: `docs/PILOT.md`, "Switching on Noah on WhatsApp". Nothing in the pilot depends on it. | Weeks — start anyway |

---

## The product direction

`docs/PRODUCT_DIRECTIVE.md` is the owner's directive for where nowww is going:
design system, Noah's intelligence and memory, multi-merchant orchestration,
role portals, and a Control Room safety layer. It is filed unaltered, with an
editor's note recording four things it assumes that the code does not yet do.

**It is not this document and does not replace it.** That one says what to
build; this one says what is true. A successor needs both, and needs to know
which is which — building from a direction while believing it describes the
tree is how a plan gets reported as progress.

**Sequencing matters more than either.** The directive is months of work. The
nearer commitment is a 3+3 pilot with real money and real people, and
`docs/PILOT.md` is its runbook. They only conflict if the directive is started
first.

One item in it deserves naming here rather than being met as a surprise:
**Control Room is a regulated safety service**, not a feature. Paid emergency
coordination, ID verification, dispatch. The directive handles the important
part well — official emergency services stay reachable without payment or
onboarding — and that separation is not a detail to compress under deadline.
Getting it wrong is not a UX defect; it is somebody in danger being misled.

### Directive progress (`docs/PRODUCT_DIRECTIVE.md`)

The four items that change money movement, collect special personal
information or depend on an unchosen partner — the multi-merchant basket,
customer memory, Control Room and web search — are set out for the owner's
decision in `docs/DIRECTIVE_DECISIONS.md`, with a recommendation each. Do not
start them before that is answered.

Worked in the order the directive's sequencing note allows: items that do not
change money movement, dispatch rules or auth first, each proven in a browser.

- **§8 time-aware greeting — done on Noah's screen.** `lib/noah-welcome.ts`
  greets by the Johannesburg hour ("Good morning. What can I help you get done
  today?" … "It's getting late. Do you need food, a ride home or help right
  now?") with three starters from `momentFor`. Late at night one starter is
  "I need help now", which Noah's safety check answers with the emergency
  numbers on the phone, with no request. The home page already greeted by
  time. Returning-user greetings ("your previous order is complete") need a
  signed-in orders read and are not built.
- **§13 "General" explained on first exposure — done.** `lib/terms.ts` holds
  the directive's wording ("an independent driver and delivery partner"),
  shown on `/ride`, on the tracking page's driver card (assigned and not), and
  in the home page's recruitment link, now "Drive or deliver as a General".
  `components/home/offerings-grid.tsx` has a tab labelled "General" meaning
  everyday items — a collision with the role — but is imported by nothing.
- **§12 precise actions — the basket's pay button names the amount.** "Confirm
  & continue to payment" is now "Place order and pay R 18.50", from the signed
  quote's total, still disabled until the "I have reviewed" tick. The tracking
  page's pay button deliberately does **not** show an amount: reward credit can
  be applied just above it, so the order total may not be the charge there.
  Walking the basket locally needs `NOAH_QUOTE_SECRET` (≥32 chars) set on the
  dev server; without it every quote answers "We could not price that basket".
- **§15 merchant priorities — incoming orders first.** A paid order waiting
  for the merchant looked like every other row ("GROCERY · PENDING", "PAID ·
  cmue5…") in a list below the product editor, with nothing in the browser
  tab. Now a banner leads `/merchant` ("A paid order is waiting for you", the
  items, total, how long ago, and Accept there), the tab reads "(1) Order
  waiting", and each order is named in words from `lib/merchant-orders.ts`
  ("Paid — waiting for you to accept", "Not paid yet — do not prepare",
  "Ready — waiting for the General"). Proven in Chromium with a local store
  and a paid order, including accepting from the banner. **The app's merchant
  screen** had the same raw labels, offered "Start preparing" on unpaid orders
  (which the server refuses), and never refreshed on its own — a merchant
  watching it never saw a new order arrive. It now polls every 10 s while
  open, lists waiting orders first under "A paid order is waiting for you",
  uses the same wording through `mobile/src/merchant-orders.ts` (a
  byte-for-byte copy the tests hold equal), and starts only paid orders.
  Proven by typecheck, tests and the screen smoke only — the app cannot be
  signed into here.
- **§8/§10/§15 a returning customer sees their order first.** The home page
  said nothing about an order in progress. A line above Noah now reads, for
  example, "Your order · Ref 6YVWE7 — Payment is waiting. — Track this
  order", with the directive's precise states from
  `lib/customer-order-status.ts` ("The store is preparing your order", "A
  General has accepted your ride", never "Done"). It shows only an answer
  scoped to the customer (`scope: "self"`) and never the handover code.
  Locally, `/api/bookings` answers even a signed-in customer with the demo
  operator view unless `ADMIN_REQUIRE_AUTH=true` is set on the dev server, so
  the line only appears locally with that set; production has no operator
  view for customers.
- **§6/§7/§8 Noah's knowledge, personality and returning greeting.**
  - *Instructions.* Noah's instructions (`lib/ai/noah.ts`) now carry the
    directive's personality: warm, practical, honest about limits, and an AI
    that never pretends to be human. He never jokes about emergencies,
    payment problems, complaints, grief, distress, medical concerns or late
    orders, and never says "done", "ordered" or "booked".
  - *General questions.* He can answer from general knowledge: recipes,
    planning, explanations, a joke. That answer comes back in its own field
    and is shown first, under a label the server writes: "From Noah's
    general knowledge — not a NOWWW listing, and not checked on the web."
    What NOWWW actually has for it follows. This works on the website, the
    app and WhatsApp.
  - *Live information.* He has no web access. A question needing live
    information gets the server's own sentence saying so, with or without
    the model.
  - *A bug fixed.* Without the model, "weather" contained "eat" and was
    answered with groceries.
  - *Welcome back.* A returning signed-in customer is greeted from their
    own latest order: "Welcome back. Payment is waiting." or "Welcome back.
    Your previous order is complete."
  - *Proven.* Tests with the model stood in. The greeting, the honest
    weather answer and the labelled knowledge were checked in Chromium. The
    new instructions have **not** been run against the live model; that
    needs Vertex.
- **§16 Control Room — built, switched off, fee not yet charged.** Asking
  for help works like booking a ride:
  - pick what help, confirm where
  - see the fee, then request
  - responder organisations near you are asked, and the first to accept
    takes it
  - live status, with masked calls in both directions

  The official numbers are Call buttons on every screen. Only verified
  customers who have accepted the terms can ask, and this is enforced on
  the server. Only the accepting organisation sees the pin, and every look
  is logged. `docs/CONTROL_ROOM.md` has the design, what is proven, and
  what is not built. The fee is the one open money decision, and the
  switch stays off until it is taken.
- **§6/§7 Noah on WhatsApp — built, waits on Meta.** The webhook checks
  Meta's signature, answers 200 at once and replies after the response
  (`after()`), one message at a time. The steps:
  - A redelivery gets no second reply.
  - Danger is answered before anything else, including the per-number
    allowance. It uses the same numbers as the website, worded for a chat
    with no buttons.
  - Everything else goes to the same catalogue answer as the website,
    `lib/noah-answer.ts`, moved out of the web route so the two channels
    cannot drift.
  - "hi" gets an introduction that says he cannot take payment in WhatsApp
    or search the web.
  - A list always ends "Nothing is ordered until you review it and pay on
    NOWWW", with one link to the store, and marks prices the store has not
    confirmed.
  - Only the typed words reach the model, never the number. No account is
    read. Nothing is ordered.
  - Log lines carry the outcome and never the number or the text.

  Proven locally end to end, with messages signed as Meta signs them and a
  stand-in for Meta's send API, on Postgres, including the link opening the
  store. The Vertex path was not exercised here (no credentials), so the
  keyword answer is what was seen. Account reads and ordering in the chat
  are decision 5 in `docs/DIRECTIVE_DECISIONS.md`.

## Where the documents are

`docs/` holds what is live. `docs/archive/` holds point-in-time records behind
an index naming what each was and what replaced it — they carry reasoning the
code does not, and are worth reading when a decision looks strange later, but
are not worth acting on. If you find a document contradicting this one, this
one is newer; if it contradicts `/api/health`, the endpoint is right, because
it is derived rather than written down.

## Known gaps, stated honestly

- **No mobile screen has been opened on a real device.** A browser runs the
  render path; it does not run secure store, the document picker, background
  location, notifications or maps. `docs/MOBILE_BUILD.md` lists what to check
  and in what order.
- **`npm run smoke:documents` has never run against real Supabase storage.**
  Real onboarding dies here if the bucket policies are wrong.
- **`OPERATOR` role separation.** Operators currently use admin access. This
  is an auth boundary — per constraint 7, ask before changing it.
- **Some web screens still show the browser's own words on a lost
  connection** ("Failed to fetch", "Load failed"). The shared `apiFetch` and
  the pay button now say something a person can act on, proven offline in a
  browser before and after. The customer-facing screens — order tracking,
  orders, credits and chat — now go through `apiFetch` too, and the tracking
  page keeps the order (and its handover code) on screen when a poll cannot
  connect, instead of replacing it with "This request is unavailable"; proven
  offline in a browser against the old and new code. The page a customer
  returns to after paying (`/checkout/success`) no longer reports a dropped
  connection as "Payment not confirmed ... before making another payment" —
  the words that invite a second charge. It says it could not check, says not
  to pay again yet, and checks again by itself when the phone is back online
  (`lib/payment-return.ts`, `tests/payment-return.mts`; proven in Chromium
  against the old and new page). Registration in all three onboarding flows
  goes through `reachFetch` — the same plain wording, and deliberately none of
  `apiFetch`'s demo identity headers, because it runs before there is an
  account; measured in Chromium, the customer flow said "Failed to fetch"
  before and the plain message after. Profile, rewards and
  support followed, and chat's "mark as read" is now retried when it is lost
  instead of being believed (measured: old code sent it once, lost it, and
  threw an uncaught "Failed to fetch"; new code re-sent it on the next poll and
  the row was marked). `tests/api-fetch-offline.mts` lists every
  customer-facing screen moved so far and fails if one calls `fetch` directly
  again. Every operator screen followed
  (`app/admin`, `components/admin`), which matters most on Send payout: "Failed
  to fetch" there reads as a failure and invites a second press, where the
  shared wording says we cannot tell and to check first. Measured: approvals
  and payouts lists offline, old "Failed to fetch", new the plain message; the
  payout Send itself was not pressed in a browser, because the local data has
  nobody with a balance. A test walks both admin folders, so a new admin screen
  is covered without being listed. What still calls `fetch` directly, and
  why: sign-in and `/auth/complete` (auth flow, left alone deliberately);
  `checkout-button.tsx` (maps the failure itself, with a payment-specific
  message); `storefront.tsx`, `use-explore-data.ts` and `address-search.tsx`
  (public or aborting reads, each already showing its own fixed wording);
  the tech brief;
  the push worker (runs outside the page). Moving a screen onto `apiFetch`
  (or `reachFetch`, for a route reached before sign-in) fixes it, and
  `connectionLostMessage` in `lib/store.ts` is the wording.
  `components/portals/register-form.tsx` is imported by nothing.
- ~~**The emergency numbers depended on a request succeeding.**~~ **Closed.**
  The support page's "call 10111 (police) or 10177 (ambulance)" arrived only in
  the `/api/support` response, so the web page showed no numbers signed out or
  offline, and the app showed none offline — the moments they matter most.
  The wording now lives in `lib/safety-notice.ts` (no server imports), the web
  page renders it from the bundle with the numbers as `tel:` links, the
  signed-out view carries the emergency line, and the app falls back to a
  bundled copy (`mobile/src/safety.ts`) that `tests/support.mts` holds equal to
  the server's. Proven in Chromium against the old and new page: signed out
  and offline, old showed no number, new shows both, tappable. The app's
  fallback is proven by typecheck and test only, not on a device.
  **Noah, on the web, now does the same for a person in danger.** "someone is
  following me" with the agent route unreachable used to get "I couldn't
  reach the marketplace just then" and no number; the page now runs
  `detectSafety` on the same string the server checks, before any request,
  and answers with the call buttons at once — offline, and without the words
  leaving the phone. The server's check stays first in the route (it only
  answers; it records nothing, so nothing is lost by not asking it). Proven
  in Chromium, old against new; `tests/safety-and-context.mts` holds the
  order. **The mobile app's Noah was worse, and is fixed the same way:** it
  rendered only the reply text of a safety answer, so even online it said
  "call the police now" and showed no number. It now renders the call
  buttons (`tel:` via `Linking`), and `askNoah` answers a danger message
  before any request using `mobile/src/safety-check.ts`, a byte-for-byte copy
  of `lib/safety.ts` (the app cannot import from outside `mobile/`; the test
  fails if they differ, so edit `lib/safety.ts` and copy it). Proven in the
  app's web render, old against new: offline, old sent a request and showed
  only the connection error; online, old showed the sentence and no number;
  new shows "Call the police · 10111" and "Emergency from a mobile · 112" with
  no request. Not yet pressed on a device, and "Share my location" is not
  built in the app.
- ~~**A lost location poll removed the General's pin.**~~ **Closed.** On
  `/track/[id]` the live map cleared the driver's pin and said location
  updates were unavailable after one failed poll — at the door, where signal
  drops. A lost connection now keeps the pin, dimmed, with "No connection.
  The pin shows where the General was at <time>"; only a refusal from the
  server clears it. Proven in Chromium with a stand-in for Mapbox (a dummy
  `pk.` token and an empty style served by the test, which is how the map can
  be exercised without a real token): old — pin gone; new — pin kept at
  opacity 0.45 with the time, restored on reconnect; a 403 still clears it.
- ~~**An online General could be invisible to dispatch and not know it.**~~
  **Closed.** Dispatch only offers jobs to a driver whose fix is under
  `NOWWW_LOCATION_FRESHNESS_SECONDS` (90 s) old, and both apps reported only on
  movement: the web page used `watchPosition`, the app used a 50 m
  `distanceInterval` in the background and, without "Always" location, nothing
  at all after going online. A General waiting at a rank dropped out of every
  offer after 90 s while their screen said "Online" — `docs/PILOT.md`'s "looks
  to everyone like the platform is ignoring them". Now `/api/drivers/me`
  returns `dispatch` from `dispatchVisibility` in `lib/dispatch.ts` — the same
  `freshLocation` rule dispatch applies, with the reason and one sentence
  saying what to do — and both apps show it; the web page restarts its watch
  every 20 s, and the app reports on a 20 s timer while open and uses a zero
  distance interval (throttled to one report per 15 s) in the background.
  Proven in Chromium, standing still with the page open for 100 s: old page —
  server `stale_location`, page silent; new page — `visible` throughout. **The
  app half is proven by typecheck, tests and the screen smoke only**: it
  cannot be signed into here, and background location needs a real phone.
- **Product photos are built and not yet live.** Merchants upload from
  `/merchant` into a public `product-images` bucket, under their own folder;
  the server checks the object exists and writes an `imageUrl` it built
  itself, and `validateProduct` still refuses a typed URL. The browser
  re-encodes every photo first, which strips the location a phone writes into
  it. Proven: the bucket policies against real PostgreSQL (`verify:rls`,
  42/42), the routes in `tests/product-images.mts`, and the re-encode in
  Chromium. **Not yet proven against real Supabase storage**, because
  `supabase/migrations/005_product_images_storage.sql` has not been applied
  there — `docs/PILOT.md` step 6. Photos on the mobile merchant screen are
  not built.
- **`assetlinks.json`** cannot be written until a first EAS build is signed,
  so Android app links open a browser until then.
- ~~**`/api/health` advertises two notification types nothing emits.**~~
  **Closed, and this entry was half wrong.** `BOOKING_CREATED` was indeed
  advertised and emitted nowhere; it has been removed from the `lifecycle`
  list. `ORDER_PLACED` is *not* dead — it is emitted in `lib/notifications.ts`
  and read by the merchant portal, so deleting it would have been a regression
  carried out in the name of honesty. The test this entry asked for now exists
  as `tests/health-claims.mts`: it asserts every advertised type is emitted
  somewhere, and it was confirmed by reintroducing a phantom type and watching
  it fail. It deliberately does not assert exhaustiveness — thirty types are
  emitted and eleven advertised, because the list is the booking lifecycle
  rather than every message the platform sends.

  **The four booleans beside it are also closed, and they were worse.**
  `inAppPolling`, `toastFanout`, `paymentAlerts` and `merchantAck` were all
  hardcoded `true`, and `scripts/pilot-ready.ts` gated on all four at
  **blocker** severity under the label "Live notification stack declared". A
  blocker gate reading four constants cannot fail, so the go/no-go tool
  reported the notification stack as verified on a deployment that had never
  notified anybody. They are replaced by `lib/notification-receipt.ts`, which
  counts rows the way `paystackWebhookProven` and `emailSignInProven` do. The
  two that were claims about a browser are gone rather than faked from the
  server.

  **This means `npm run pilot:ready` now reports one more blocker, correctly.**
  `health.live_notify` fails until something has actually been sent, and it
  clears on the first real order — the same moment Gate A clears, because that
  order notifies the customer, the merchant and nearby Generals.

  **The rest of `pilot-ready.ts` was audited the same way, and three more gates
  could not change their answer.** `health.payments` read
  `paymentWebhookConfigured`, which health built from the
  `PAYSTACK_WEBHOOK_CONFIGURED` flag alone while its own blocking list read the
  evidence — so a deployment a real webhook had reached was `ready` in health
  and blocked in pilot-ready. Both now read `webhookProven`.
  `health.no_ozow` required a field health has never published, so it passed
  by absence; it now probes the three retired routes. `health.verified`
  compared to `"VERIFIED"`, a value health never emits, so it was red forever;
  it is now `skipped`, because health cannot answer it.
  `tests/pilot-ready-gates.mts` scans the script against what health can
  publish and emit, so the next gate written against a missing field fails a
  test instead of passing a launch.

  **The journey and database gates were then audited by running the script
  end to end against a local server — which had never been possible, because
  it crashed.** The ride payment and the read after it were anonymous, so
  `flow.pay` could not pass and the read crashed the script before any
  verdict. The catalogue payment was anonymous and unread, so `merch.ack`
  failed as a merchant fault. `flow.approve_general` sent the wrong field
  names, the wrong id and no documents override, and filed every refusal as
  "operator auth unavailable", so it could neither pass nor fail. Section 7
  disappeared whenever no ride was created, taking the stuck-payout blocker
  with it. `db.network` read `>= 0`. All fixed; see commit c30e351 for the
  reproduction of each.

  **Still not exercised end to end:** the ride and catalogue payment gates,
  because they need a Mapbox token and a merchant catalogue. The ride fix is
  proven at the HTTP level only. To exercise them, run `pilot:ready` against
  a local server with `NEXT_PUBLIC_MAPBOX_TOKEN` set and a merchant catalogue
  seeded in the fixture database.
- **The radius scale is defined and bypassed.** `--radius-xl` and
  `--radius-2xl` are used twice and once respectively; components reach for
  Tailwind's own scale instead — `rounded-lg` 18 times, `rounded-xl` 26,
  `rounded-2xl` 45, `rounded-full` 65 — and Tailwind's `rounded-2xl` is 16px
  where NOWWW's token is 32px. Three unused sizes were deleted rather than
  left as fiction. Wiring the remaining scale into `@theme` would change the
  corner of every card in the product, so it is a design decision with
  screenshots, not a refactor, and it is left for whoever takes
  `docs/PRODUCT_DIRECTIVE.md` §4.

- **Crypto payments do not exist.** Paystack does not provide them, so it
  means a second payment provider end to end, plus an FSCA licensing question
  — crypto assets have been a declared financial product in South Africa since
  2022. Do not let it be implied as coming.
- **Bulk import handles create only.** Existing names are refused rather than
  overwritten, deliberately: a silent reprice moves money without anyone
  deciding to.

---

## How to work here

    npm install
    npm test                      # 1062 tests, node:test
    npm run lint                  # silent; any output is new and yours
    npm run build
    npx prisma migrate dev        # additive migrations only

    cd mobile
    npm install
    npx tsc --noEmit
    npx expo start --web --port 8081 --clear    # one shell
    npm run smoke:screens                        # another — 16/16 expected
    npm run preflight:build                      # before any EAS build

**Restart Metro with `--clear` after changing a screen.** Under `CI=1` it does
not watch, and a smoke run against a stale bundler tests the code you had
rather than the code you have. This has already fooled one person.

### Branch and commits

All work is merged to `main`. The working branch was
`claude/agentic-commerce-e2e-nw7b26`; nothing is outstanding on it. Commit messages here are long and explain *why* — match
that. They are the only record of reasoning that survives.

---

## First thing to do

Do not start by writing code. Start by running the three commands under "How
to work here" and confirming you see 1090 or more passing, a clean build, and
17/17 screens. If any of those differ from what this document claims, **that
discrepancy is the most interesting thing in the repository** and is worth
more than whatever you were about to build.

Then read `docs/OWNER_TODO.md` and `docs/PILOT.md` and find out which of the
owner's items have since been done. Most of the remaining work is gated on them, and
building past a gate is how you produce something that has never been run.
