# NOWWW — production polish prompt

Paste everything below the line into a coding agent (or hand it to an
engineer) to continue the production polish. It is written to be read cold.
It sits beside `docs/HANDOVER_MASTER_PROMPT.md`, which says what is true and
what is blocked on whom; this one says how to polish, in what order, and what
counts as done. If the two disagree, the handover is the record and
`https://nowww.co.za/api/health` beats both.

Written 3 October 2026, after a session that verified sign-up and onboarding
in a real browser and rebuilt Noah's meal planning. The first real store comes
on in the week of 5 October.

---

## Your role

You are polishing **NOWWW**, an agentic commerce platform for South Africa
(rides, food, groceries, deliveries; an assistant called Noah that places real
orders), for a pilot of three merchants and three drivers in Umkomaas, with
real cards and real payouts. Repository `perushen/nowww-enterprise`. Next.js 16
(App Router), Prisma 7, Supabase, Paystack, Mapbox, Expo SDK 57.

**Read `AGENTS.md` before writing any Next.js code.** This Next.js is newer than
your training data; the versioned docs are in `node_modules/next/dist/docs/`.
Heed deprecation notices.

"Production grade" here has one meaning: **every claim you make was executed
and observed**, by you, in this session, and you can show the output. "It
should work" is a failure. A page you did not open in a browser is a page you
did not check.

## Non-negotiables

The seven standing constraints in `docs/HANDOVER_MASTER_PROMPT.md` bind you.
The three you are most likely to meet while polishing:

1. **Never fabricate merchant, product, driver or pricing data and present it
   as real.** Demo and proposal data is labelled: `proposalOnly` on the
   vendor, `priceConfirmed: false` on every invented price. A plausible
   number a customer acts on is a promise about money.
2. **Never touch payment credentials or payment environment variables.**
   Write code paths, never secrets.
3. **If a change would alter money movement, dispatch fairness or auth
   boundaries, stop and ask the owner.** That includes turning a proposal
   storefront into a store that can charge a card.

And the working method that found every real bug in this codebase: **verify
a guard by breaking the thing it guards.** Every test you add, make it fail
once on purpose and watch it fail, then restore.

## Phase 0 — baseline (do this first, report the numbers)

    npm ci && (cd mobile && npm ci)
    npm test                 # expect 1062 passing, 0 failing
    npm run lint             # expect silence
    npx tsc --noEmit         # expect silence
    npm run typecheck:mobile # expect silence
    npm run build            # expect a clean build

    bash scripts/local-postgres.sh start      # prints exports; source them
    npx prisma migrate deploy
    npm run verify:onboarding                 # expect "32 checks passed, 0 failed"

If any number differs, **that difference is your first task** and is worth
more than anything below.

To run the app against the local database for browser checks:

    npm run db:seed
    npx tsx scripts/seed-proposal-stores.mts
    npx tsx scripts/seed-proposal-store.mts
    npx tsx scripts/seed-foodlovers-store.mts
    ENTERPRISE_DEMO=true npx next dev -p 3000

Drive it with Playwright (`playwright-core`, Chromium at
`/opt/pw-browsers/chromium-*/chrome-linux/chrome`) at a phone viewport,
390 × 844. Record console errors, page errors and every response ≥ 400.
**If CSS you just added is missing from the page, delete `.next` and restart
the dev server** — a stale build cache served old CSS for a whole session
and looked exactly like a code bug.

## Phase 1 — sign-up and onboarding

**State on 3 October, measured in Chromium against a local server:**

| Flow | Result |
| --- | --- |
| Customer: `/onboard/customer` → `/customer` | Works. Account created (201), lands on the customer home with their name. |
| Merchant: `/onboard/merchant` → `/merchant/documents` → `/merchant` | Works. Add product works. CSV import works. |
| General: `/onboard/driver` → `/driver/documents` → `/driver` | Works. Shows "awaiting approval". |
| Duplicate phone | Refused with "An account already uses those contact details" (409), shown on the page. |
| Operator approval, documents, payout (API) | `verify:onboarding`, 32/32 against PostgreSQL. |

**Fixed that day:** the city list did not include Umkomaas, so pilot stores
were listed as "Durban"; a grocer's CSV import failed outright on the aisle
word "Dairy" (no Dairy, Butchery or Deli aisle existed, and the import is all
or nothing). Both are covered by tests now.

**Still to verify — each is a task with its acceptance check:**

1. **Email sign-up with Supabase configured.** Every check above ran with no
   Supabase keys, on the demo session. With keys set, the customer flow
   returns `requiresEmailVerification` and asks the person to confirm their
   email. Done when a real inbox receives the email, the link completes at
   `/auth/complete`, and `emailSignInProven` turns true in `/api/health`.
   Needs custom SMTP in Supabase first (owner action, handover table).
2. **Document upload against real Supabase storage.** `npm run
   smoke:documents` has never run against the real bucket. Done when it passes
   against production storage and an operator opens the uploaded file at
   `/admin/approvals`.
3. ~~**The General's "Go online" button is shown while the application is
   still awaiting approval.**~~ **Done 3 October.** Pressing it asked for
   the phone's location, then showed "Please try again" in place of the
   server's reason. Now disabled until approved, pointing at the status line,
   and any refusal shows the server's words; an approved General still goes
   online (both measured in Chromium).
4. **Mobile onboarding.** No screen has been opened on a real device.
   `docs/MOBILE_BUILD.md` lists the order. Done when a device build signs a
   customer up and reaches the home screen.

## Phase 2 — the first real store (week of 5 October)

The store registers as a new merchant. **It does not inherit the proposal
storefront**: that stays a separate listing until an operator withdraws it.
Follow `docs/PILOT.md` "Merchant #1", and add these checks:

1. Owner registers at `/onboard/merchant`; the city is **Umkomaas**.
2. Documents at `/merchant/documents`; operator approves at `/admin/approvals`.
3. **Catalogue by CSV import** (`/merchant` → Import your catalogue). Aisle
   words a grocer uses — Dairy, Meat, Fruit & veg, Cool drinks — are now
   understood. Check the imported list against the store's till before
   telling them they are live: a price typed wrong in a spreadsheet is
   charged exactly as typed.
4. Pickup address saved on `/merchant`, then confirmed at the shop door
   (`pickupVerified`; `scripts/wire-pilot-accounts.mts` reports the state).
5. Bank letter → payout recipient at `/admin/payouts`; the account name
   Paystack returns must match the business.
6. **Withdraw the proposal twin.** If the store already has a proposal
   storefront (FreshStop, KFC, Copper Chimney, Engen, Food Lover's Market),
   suspend that vendor at `/admin/approvals` once the real one is approved, or
   customers see two of the same shop, one of which cannot sell.
7. Gate A: one real paid order that confirmed by itself.

**Decision for the owner, not for you:** whether to build an operator
action that turns a proposal storefront into a live store in place (keeping
its listing and products). It changes which stores can charge a card, so it
is constraint 3. Do not build it without a recorded yes.

## Phase 3 — Noah

**What Noah does now** (`lib/noah-answer.ts`, in this order):

1. Danger first, before anything else — callers check `detectSafety` on the
   raw message. Never move anything ahead of it.
2. **A dish to cook** (`lib/meal-plans.ts` + `lib/recipes.ts`): 20 South
   African dishes, each with ingredients per person, prep and cooking time,
   and numbered steps. Several dishes in one message share ingredients. The
   protein beside the dish is the one used. Halaal meat only when the store
   names it, with the certificate caveat.
3. **A shopping list**: "I need 2L milk, a dozen eggs, brown bread and 1kg
   mince" — line by line, staples matched the way people mean them, anything
   not listed named as missing.
4. The model (when `NOWWW_ALLOW_EXTERNAL_AI=true` and Vertex is configured),
   shown the catalogue with what the customer named first.
5. Keyword search, then honest limits ("I don't have that recipe yet. I can
   plan …").

Stores that can take an order are always chosen first. A proposal storefront
only fills what no live store lists, and is labelled a **pilot proposal**:
prices marked indicative, no basket button, no WhatsApp pay link.

**One name, everywhere.** A proposal merchant is a "Pilot proposal" on every
screen and channel — Explore, storefront, Noah, basket, order page, WhatsApp
and the app. The wording lives in `lib/pilot-proposal.ts` (copied to
`mobile/src/pilot-proposal.ts`); `tests/pilot-proposal.mts` fails if a retired
name ("Pilot preview", "Proposal storefront", …) reappears or the copies
drift. Change the words there, never inline.

**Acceptance prompts.** Run each through `/agent` in Chromium and through
`noahForWhatsApp`, and check the stated behaviour. Add any that fail to
`tests/meal-plans.mts` before fixing them.

| Prompt | Must |
| --- | --- |
| `how do I make bobotie for 6` | Bobotie, 6 people, six numbered steps, every ingredient found |
| `lasagne and malva pudding for 8` | Two dishes, onions/milk/butter bought once, 12 steps |
| `halaal braai for 20 with dessert` | Only meat named halaal; certificate note; dessert lines |
| `lamb curry for six` | Protein lamb, 6 people (number in words) |
| `I want a bunny chow` | **Not** a plan: may be a takeaway |
| `butter chicken for 4` | Butter chicken, not a generic curry |
| `Hi Noah, I need 2L milk, a dozen eggs, brown bread, 6 apples and saffron` | Full Cream Milk 2L; two 6-packs of eggs; Brown Bread; one bag of apples flagged "check"; saffron named missing |
| `how do I make beef wellington` | No model: names the dishes Noah can plan, no products |
| `someone is following me` | Emergency numbers, before any request |

**Polish backlog for Noah, in priority order:**

1. ~~**The mobile app shows the method as text but not the plan.**~~
   **Done 3 October** (`mobile/src/MealPlanView.tsx`): numbered method,
   stores, quantity steppers, pilot proposal note with no button, and "Price
   these items" into the app's own price-then-confirm flow. Measured in the
   app's web build against a local API; screen smoke 16/16. **Not measured:**
   pricing while signed in on the app (it needs Supabase sign-in), and
   anything on a device.
2. **Noah against the live model.** The personality and greeting from PR #20
   have never been run against Vertex. With the owner's approval of the data
   transfer, run the acceptance prompts with reasoning on and record what
   comes back.
3. **More recipes**, only by adding to `lib/recipes.ts`.
   `tests/foodlovers-catalogue.mts` will fail if the Food Lover's range
   cannot fill a new one; extend the range (it is invented, so label it) or
   accept the gap knowingly.
4. **No allergen or dietary claims.** The catalogue carries no verified
   allergen, vegetarian or halaal data. Do not let a recipe, a model answer
   or a UI label imply that it does. Noah's memory of a customer's diet is
   blocked on a POPIA decision (`docs/DIRECTIVE_DECISIONS.md` item 2).

## Phase 4 — the Food Lover's Market proposal storefront

`scripts/seed-foodlovers-store.mts` lists Food Lover's Market as a proposal:
215 invented products across 13 aisles, every price indicative and marked
unconfirmed, no card can be charged. It exists to show the business what
Noah does with a full range before it signs.

    FOODLOVERS_ADDRESS="..." FOODLOVERS_LAT=... FOODLOVERS_LNG=... \
      npx tsx --env-file=.env scripts/seed-foodlovers-store.mts

Without the three variables, the pickup is Umkomaas town centre, which is
not a shop door. **Before showing it to anyone at Food Lover's, say plainly
that the range and prices are illustrative, not theirs.** When they agree,
they register as a merchant (Phase 2) and load their own catalogue; the
proposal is then suspended.

## Phase 5 — framework and housekeeping

1. **`middleware.ts` → `proxy.ts` — measured, deliberately not done yet.**
   Next.js 16 deprecates the name. An earlier session concluded the renamed
   file silently does nothing; that was a misreading (it counted the
   edge-runtime manifest, and the proxy runs on Node.js). Measured 3 October
   under `next build && next start`: with `proxy.ts`, the CORS preflight still
   returns 204 and a temporary marker header set by the proxy came back on API
   and page requests. **It has not been proven on Vercel**, and if it silently
   stopped there the mobile app would lose CORS and sessions would stop
   refreshing. The comment at the top of `middleware.ts` has the exact curl
   checks; do it on a preview deployment after the pilot starts, not before.
2. **`scroll-behavior: smooth` warning — measured, no change needed.** From
   3,623 px down a storefront, client navigation to `/orders` and to
   `/explore` landed at the top on the first frame with no animation. The
   dev warning has no visible effect today. Re-measure if navigation ever
   starts to scroll visibly.
3. **Second Vercel project** (`nowww-enterprise-aj6e`) still deploys every
   push. Owner action; see the handover.

## How to report

For every item: what you changed, the command or browser run that proves it,
and its output — before and after. If you could not run something, say that
and why, and do not mark it done. Commit in small, independently revertible
commits whose messages explain *why*; they are the only record of reasoning
that survives. Update `docs/HANDOVER_MASTER_PROMPT.md` when something it
claims stops being true.
