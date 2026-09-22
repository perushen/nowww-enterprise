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

## Current state, measured

- **940 tests pass.** `npm test`
- **Lint: silent — 0 warnings, 0 errors.** Keep it that way. Standing
  warnings are things a reader learns to scroll past, and the real one
  scrolls past with them.
- **Build clean.** `npm run build`
- **Mobile: 16/16 screens render.** `cd mobile && npm run smoke:screens`
  (needs `npx expo start --web --port 8081 --clear` running in another shell)
- **No schema drift.**

### Production readiness right now

    curl -s https://nowww.co.za/api/health | python3 -m json.tool

Reads `readinessStatus: BLOCKED`, for one reason: **no signed Paystack webhook
has ever reached the deployment.** It clears itself the moment one arrives.

Also true and separately tracked: no OTP channel is configured, and the
Paystack key in production is a test key.

---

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
| **Custom SMTP in Supabase** | The built-in sender is rate limited to a few an hour and not for production. Failure is silent. The Zoho account on this domain can do it. | Under an hour |
| Supabase email templates → `token_hash` | `docs/CUSTOMER_LOGIN.md` has the change and the reason | Minutes |
| GitHub secrets `NOWWW_APP_URL`, `NOWWW_CRON_SECRET` | The recovery sweep has run 82+ times and done nothing every time — both unset, job exits immediately. It recovers stuck transfers. | Minutes |
| `ADMIN_EMAILS` — a named operator | Somebody must approve documents and create payout recipients daily | Decision |
| Expo account (`eas init`) | No device build without it. `cd mobile && npm run preflight:build` reports it. | Minutes |
| Meta Business verification | WhatsApp layer is written and unwired. Nothing in the pilot depends on it. | Weeks — start anyway |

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

## Where the documents are

`docs/` holds what is live. `docs/archive/` holds point-in-time records behind
an index naming what each was and what replaced it — they carry reasoning the
code does not, and are worth reading when a decision looks strange later, but
are not worth acting on. If you find a document contradicting this one, this
one is newer; if it contradicts `/api/health`, the endpoint is right, because
it is derived rather than written down.

## Reverting the design work

`docs/DESIGN_REVERT.md`. Commit `59c8a24` is the line between measured defect
repair and design judgement; every design commit after it is titled `design:`,
so the revert surface is one grep. **Do not revert past that commit** — behind
it are a 1.83:1 input border, two pages that stranded a signed-out visitor and
a menu toggle too small to hit, and the tests will tell you if a revert takes
one of those with it.

## What the audit found, so it is not repeated

Fixed, each with a test verified by reintroducing the original fault: the dark
palette declared twice and drifted; `theme-color` disagreeing with `--bg`;
`/join` inviting the public into a locked admin console; six sign-in links
losing the page you were on; every text input's border failing WCAG 1.4.11;
Noah not greeting by time of day while the home page did; merchants reading
`AWAITING_PAYMENT` about their own orders; the mobile media query shrinking
the targets fingers use; `/support` and `/rewards` rendering with no
navigation at all.

Audited and **already sound** — do not spend time here:

- All text contrast passes WCAG AA in both themes, tightest 4.55.
- Seven of ten surfaces are completely clean on labels, accessible names, alt
  text, duplicate ids and heading order.
- Reduced motion is properly handled, including a global `reduce` block.
- Ratings, review counts, "popular" and struck-through pricing are
  deliberately absent, with the reasoning written in the code.
- Unconfirmed prices are already marked *indicative* on the storefront, the
  review page and mobile.
- Twelve hardcoded colours exist in the entire component tree.

**The directive assumes more sprawl than this codebase has.** Its §4 token
list is written for a tree with scattered colour; adding the twelve tokens it
names before a component needs them would be churn.

Nearly every defect found was one shape: **a value or structure declared
twice, where the copies drifted.** Most of the new tests guard that
specifically.

## Known gaps, stated honestly

- **No mobile screen has been opened on a real device.** A browser runs the
  render path; it does not run secure store, the document picker, background
  location, notifications or maps. `docs/MOBILE_BUILD.md` lists what to check
  and in what order.
- **`npm run smoke:documents` has never run against real Supabase storage.**
  Real onboarding dies here if the bucket policies are wrong.
- **`OPERATOR` role separation.** Operators currently use admin access. This
  is an auth boundary — per constraint 7, ask before changing it.
- **`assetlinks.json`** cannot be written until a first EAS build is signed,
  so Android app links open a browser until then.
- **`/api/health` advertises two notification types nothing emits.**
  `BOOKING_CREATED` and `ORDER_PLACED` are in its hardcoded `lifecycle` list;
  their only emitters were orphaned duplicates, now removed. This is not a
  functional gap — payment confirmation notifies the customer, the merchant
  (`ORDER_PAID`) and nearby Generals (`JOB_REQUEST`) correctly. It is a
  hardcoded claim that is now false, which is the fault class this codebase
  has removed before. Left alone rather than changing health's output without
  asking; worth a test asserting every advertised type is emitted somewhere.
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
    npm test                      # 940 tests, node:test
    npm run lint                  # silent; any output is new and yours
    npm run build
    npx prisma migrate dev        # additive migrations only

    npm run build && PORT=3200 npm run start   # one shell
    node scripts/smoke-web.mjs                  # another — 80/80 expected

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
to work here" and confirming you see 908 passing, a clean build, and 16/16
screens. If any of those differ from what this document claims, **that
discrepancy is the most interesting thing in the repository** and is worth
more than whatever you were about to build.

Then read `docs/PILOT.md` and find out which of the owner-blocked items above
have since been done. Most of the remaining work is gated on them, and
building past a gate is how you produce something that has never been run.
