# Agentic commerce build — 20 September 2026

Branch `claude/agentic-commerce-e2e-nw7b26`, five commits on top of `main` at
`73bb9b3`. Read this on a phone; every command in it can be run by a cloud agent
without a laptop.

## What changed, in one line each

| Commit | What it does |
|---|---|
| `cdb07fd` | A customer, their General and the store can talk to each other |
| `de70964` | That conversation works on the General's phone, and messages stop expiring like job offers |
| `bc7ab1a` | Rewards exist, as a ledger of credit rather than a points balance |
| `cdc83cb` | Credit can pay part of an order — and all of it is verified against a real database |
| `72e6814` | Noah has a tool contract instead of a trusted endpoint |
| this commit | A preview deployment can build without a database, so a change can be reviewed before it is merged |

Three of the mandate's named domains were entirely absent from the schema before
this: chat, gamification, and an agent tool contract. They are now built and
tested. **None of them has met a real payment provider, a real handset or two real
people doing a handover**, which is still the thing standing between this and a
pilot.

## Measured, not asserted

Run from a clean clone with no secrets at all:

| Gate | Result |
|---|---|
| `npm ci` | Pass |
| `npx prisma generate` | Pass |
| `npm run typecheck` | Pass |
| `npm run typecheck:mobile` | Pass — the mobile lockfile was out of sync and the CI job could not install at all; fixed in `de70964` |
| `npm run lint` | Pass, 0 errors — the pre-existing `any` in `tests/paystack.mts` is fixed rather than suppressed |
| `npm test` | Pass — **454 of 454**, no database, no secret |
| `npm run build` | Pass |
| `npx prisma migrate deploy` onto an empty database | Pass — all 20 migrations |
| `prisma migrate diff` after that replay | **Empty** |
| `npm run verify:db` against real PostgreSQL 16 | Pass — **46 of 46 checks** |

The last two are new kinds of evidence. Every previous NOWWW test suite was
isolated: the database, the provider and the push service were all stubs. That
proves the logic is coherent and cannot prove it survives PostgreSQL, where unique
indexes, foreign keys, enum values and transaction isolation actually live.

## Rendered and checked in a real browser

Tests do not tell you whether a page renders. Every new surface was opened in
Chromium at a phone viewport (390×844) against the seeded database, and checked
for what it should and should not contain:

| Surface | Checked |
|---|---|
| `/chat` | Both threads listed with unread counts, counterpart role, and a preview that shows the redaction rather than the number |
| `/chat/[id]` as the customer | Quick replies, read receipts, the redacted message visible as `[contact details removed]`, the policy note, the report link |
| `/chat/[id]` as the General | Sees "Thandi" and never "Mokoena" — first names only |
| `/chat/[id]` as a non-participant | Refused with "This chat is not available", not a 403 that would confirm it exists |
| `/rewards` | Balance, every lot with its expiry date, held credit, tier with its window, missions with their terms, referral code, published terms with the rule version |
| `/track/[id]` unpaid | The credit panel offers the exact applicable amount and states the 50% cap, above the payment button |
| `/track/[id]` assigned | Message General and Message store both reachable |
| `/admin/chat` | The reported thread flagged, the warning that reading leaves a mark, and the thread readable |
| `/admin/rewards` | Outstanding liability, every figure stating its window, the "not approved commercial policy" notice |
| `/api/agent/tools` | The manifest lists exactly the tools this caller may use |

Three real problems were found this way and fixed:

1. **The new pages had no way out of them.** `/chat` and `/rewards` did not use the
   app shell, so a customer landing on either had no navigation. Both now do.
2. **Messages were three taps away.** Mid-delivery the thing a customer needs in
   one tap is the General standing at their gate, so Messages is now a dock tab and
   the dock carries five. A layout assertion measures that all five sit on one row,
   because a dock that wraps covers the page behind it.
3. **An operator's liability card said "granted and not yet spent"** while excluding
   credit still on hold. Reworded to "spendable and not yet spent", because an
   operator reads that card for money.
4. **A call button that could never be pressed.** Removed; see below.

One thing the browser confirmed rather than contradicted: with
`ADMIN_REQUIRE_AUTH=true` and no Supabase configured, `/admin` returns 503 rather
than rendering. That is the intended fail-closed posture, verified rather than
assumed.

## How to verify it yourself, from a phone

A cloud agent session (claude.ai/code → this repository) can run all of this.

```bash
npm ci
npx prisma generate
npm run typecheck && npm run typecheck:mobile && npm run lint && npm test
DATABASE_URL="postgresql://user:pass@localhost:5432/db" npm run build
```

To repeat the real-database evidence, which needs a throwaway PostgreSQL:

```bash
# Any disposable database. Never the pilot one — the script refuses a remote host
# unless E2E_ALLOW_REMOTE=true, and refuses production outright.
export DATABASE_URL="postgresql://nowww:nowww@127.0.0.1:5432/scratch"
npx prisma migrate deploy
npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script   # expect "empty migration"
ALLOW_MOCK_DATA=true npm run verify:db                                                        # expect 46/46, then an empty database
```

`verify:db` creates fabricated accounts and orders and removes them afterwards,
including after a failure. It asserts on what the database itself did: that a
duplicate reward reference is refused by the unique index rather than by a prior
read, that the same credit cannot be promised to two orders, that a settled and
then refunded booking both balance to zero, that an expired credit lot removes
exactly what was left of it, that a General released from a job loses the chat
thread on their next request, and that a redacted phone number was never written to
the table at all.

## How to release this, and why the order matters

**Apply the migration to the pilot database first. Merge second.** Not the other
way round, and not at the same time.

Nothing in this repository applies migrations when it deploys. `npm run build` is
`prisma generate && next build`, `vercel.json` sets no build command, and no
workflow runs `migrate deploy` against production. So a merge publishes code and
leaves the schema exactly where it was.

There is one migration to apply, `20260920_unify_chat_and_rewards`, and it is the
one that reconciles the two chat and reward implementations inside a database that
already has one of them. `migrate status` against the pilot database should report
exactly it, and nothing else, as pending.

```bash
npx prisma migrate status    # expect one pending: 20260920_unify_chat_and_rewards
npx prisma migrate deploy
npx prisma migrate status    # expect "Database schema is up to date"
```

### What breaks in the window between the two, and what does not

This is not the usual additive migration, so the window is not free. The migration
moves the other branch's `Conversation`, `ChatMessage`, `ChatReport` and
`RewardEntry` out of `public` and into a `legacy` schema. The code live at that
moment is the other branch's, and it reads those tables.

| Between migrating and merging | |
|---|---|
| Orders, tracking, dispatch, payments, sign-in, push | **Unaffected.** The migration only adds columns to `User`, `PushDevice` and `Booking`, with defaults. |
| The chat and rewards shipped by #1 | **Error until the merge deploys.** Their tables are no longer in `public`. |

That is the smaller of the two windows, which is why this order and not the other.
Reverse it and the damage is much wider: this branch's code against the current
schema fails every read of `Booking`, `User` and `PushDevice`, because Prisma names
every column of a table in every `SELECT`, so one missing column fails the whole
table. Measured, with this branch's client against a database at `main`'s state:

```
booking:    The column `Booking.creditAppliedCents` does not exist in the current database.
user:       The column `User.referralCode` does not exist in the current database.
pushDevice: The column `PushDevice.sharedFromUserId` does not exist in the current database.
```

Those three tables carry the orders list, the tracking page, dispatch, sign-in sync
and the push worker. So: migrate, then merge promptly. The chat and rewards that
break in between are one hour old, were never announced, and `/api/health` reports
zero registered devices.

### Nothing is dropped

The superseded tables keep their rows in the `legacy` schema. If anyone did hold a
conversation through #1's chat while it was live, it is still readable. Prisma
inspects only `public`, so the application and `migrate diff` never see them. Once
you are satisfied they are empty:

```sql
SELECT count(*) FROM legacy."Conversation";   -- expect 0
SELECT count(*) FROM legacy."RewardEntry";    -- expect 0
DROP SCHEMA legacy CASCADE;
```

### Barred commands

Never run `prisma migrate dev`, `prisma migrate reset`, or `prisma db push
--accept-data-loss` against the pilot database. `migrate dev` resets it.
`MIGRATION_BASELINE.md` explains how this database's history was repaired once
already and why those commands are barred.

If the migration fails: PostgreSQL applies it in a transaction, so a failure leaves
it unapplied and named in `migrate status`, and the schema untouched. The migration
asserts what it expects before it builds anything, so a failure means the database
is not in the state described here — read the error, which names what it found.
Fix it in a branch and deploy again. Do not edit an applied migration in place, and
do not use `migrate resolve --applied` to mark a genuine failure as done: that
hides drift rather than removing it, which is the condition `MIGRATION_BASELINE.md`
was written to get out of.

### Why CI did not catch that this migration could not be applied

It could not have. The database job replays the migrations onto an **empty**
database, where nothing this branch creates can collide with anything. Two steps
now close that gap, and both run on every pull request:

- **Migrations are append-only against the base branch.** Editing or deleting a
  committed migration is what breaks the equivalence between an empty replay and
  the live database. It now fails the build.
- **The migrations are applied onto a database already at the base branch's
  schema**, which is what production does. Confirmed to have teeth by running the
  pre-fix migrations through it and watching it fail with the same `42703`.

## How to roll back

Nothing here is deployed. `main` is untouched, so:

- **Do not merge and do not migrate**, and nothing changes.
- **Merged and regretted it**: Vercel's dashboard rolls back to the previous
  deployment from a phone, with no laptop and no CLI.
- **The database**: rolling the site back does not roll the schema back, and this
  release's one migration is not purely additive — it moves #1's `Conversation`,
  `ChatMessage`, `ChatReport` and `RewardEntry` into a `legacy` schema. So a
  code-only rollback to #1 leaves its chat and rewards broken, while everything
  else — orders, tracking, dispatch, payments, sign-in, push — keeps working,
  because the migration's only changes to existing tables are added columns with
  defaults. To put #1's chat and rewards back, reverse the move: drop this release's
  `Conversation`, `ConversationParticipant`, `Message`, `RewardEntry` and
  `Referral`, then `ALTER TABLE legacy."Conversation" SET SCHEMA public` and the
  same for `ChatMessage`, `ChatReport`, `RewardEntry`, `ChatChannel`, `ChatStatus`,
  `ChatReportReason` and `RewardKind`. The added columns
  (`Booking.creditAppliedCents`, `User.referralCode`, `PushDevice.sharedFromUserId`,
  `PushDevice.sharedAt`) and the `REWARD_CREDIT` enum value can stay: no code reads
  them once this release is rolled back.
- **Rewards specifically**: they are off unless `NOWWW_REWARDS_ENABLED=true`. With
  it unset, nothing is earned, nothing can be redeemed, and the screen says so.
  Switching it off is a complete and instant rollback of the whole mechanism.
- **The lazy database client**: revert `lib/prisma.ts` alone and nothing else in
  this branch changes. The only consequence of reverting it is that a deployment
  without `DATABASE_URL` fails while it builds instead of when it is used — which
  is what stopped preview deployments from building at all.

## Why the preview deployment could not build

Every pull request in this repository showed a failed Vercel check, on `main` as
well as here, and the message pointed at an innocent route: *Failed to collect
page data for /api/admin/analytics*.

The cause was not that route. `next build` imports every route module to work out
what each page needs, and the database client was constructed as a side effect of
being imported. Preview deployments have no `DATABASE_URL`, so the import threw
and the build stopped — even though nothing being built would have queried
anything. Production was never affected: it has the variable, so the import
succeeded.

The client is now built on first *use*. A missing `DATABASE_URL` still fails, with
the same message, on the request that actually needs a database, where it can be
acted on. `tests/prisma-client.mts` is the tripwire that keeps it that way: it
asserts that importing the module needs no database, that using it without one
still names the missing variable, and that the test seam works.

Measured on the same tree, with `DATABASE_URL` removed from the environment:

| | Result |
|---|---|
| `npm run build` before | Fails — `Error: DATABASE_URL is not set` |
| `npm run build` after | Succeeds, all routes compiled |

What this does **not** fix: a preview deployment still has no database, so any
page in it that reads one returns an error. It can now be built, opened and
reviewed, which it could not be before. Giving previews a disposable database of
their own is a separate decision, and it is listed below as yours.

## Decisions that are still yours

These are configuration with zero or safe defaults, deliberately. None is approved
commercial policy and none of them is guessed.

| Variable | Default | The decision |
|---|---|---|
| `NOWWW_REWARDS_ENABLED` | unset (off) | Whether NOWWW gives anything away at all |
| `NOWWW_REWARD_CASHBACK_RATE` | `0` | Share of a completed order returned as credit |
| `NOWWW_REWARD_CASHBACK_MAX_CENTS` | `2000` | Ceiling per order, so one big order is not a windfall |
| `NOWWW_REWARD_WELCOME_CENTS` | `0` | Credit on a first completed order |
| `NOWWW_REWARD_MISSION_CENTS` | `0` | Credit per completed mission |
| `NOWWW_REWARD_REFERRER_CENTS` / `_REFEREE_CENTS` | `0` | What a referral is worth to each side |
| `NOWWW_REFERRAL_HOLD_DAYS` | `7` | How long after the friend's first order before it pays |
| `NOWWW_REFERRALS_PER_WINDOW` | `5` | Above this, a referrer is held for an operator |
| `NOWWW_REWARD_EXPIRY_DAYS` | `90` | How long credit lasts |
| `NOWWW_REWARDS_MAX_REDEEM_PERCENT` | `50` | Most of one order credit may cover |
| `NOWWW_CHAT_SUPPORT_WINDOW_MINUTES` | `30` | How long a finished order keeps its chat |
| `NOWWW_CHAT_RETENTION_DAYS` | `90` | When closed conversations are deleted |
| `NOWWW_CHAT_ATTACHMENTS` | unset (off) | Needs a size, type and malware scanner first |

`/api/health` reports every value actually in force, so what is running is visible
rather than assumed.

One decision is not a variable in this repository at all: **whether preview
deployments get a database of their own.** Setting `DATABASE_URL` in Vercel's
Preview environment would make a preview fully usable, not just buildable. It must
point at a disposable database — never the pilot one — because a preview runs
unreviewed code against whatever it is given. It is a dashboard change and it
involves a credential, so it is yours to make, not something to automate from
here.

## Chat: what it does and does not do

A conversation is derived from a booking, never requested: one thread per pair,
opened when the lifecycle actually puts two people in contact — a General assigned,
or a paid order for a store to prepare — and closed when the job is done, with a
support window so "you left it at the wrong door" still arrives.

- **Authority is re-derived from the booking on every request.** The participant row
  holds read state and a display name and is never the reason someone is let in, so
  a General released from a job loses the thread on their next request. A
  replacement General sees the thread from the moment they joined it, not a line
  before.
- **Contact details are removed on the way in**, not on the way out: a number that
  was never stored cannot leak later through a projection nobody reviewed. Nine
  digits or more goes; a street number, a price and a time stay. Spoken-out digits
  ("zero eight two…") are **not** caught, and that is a documented limit rather than
  an oversight — catching them means guessing at language, and a redactor that
  mangles ordinary sentences gets talked around instead of obeyed.
- **First names only**, never a surname, phone number or email address.
- **Push says a message arrived and nothing about what it said**, because a lock
  screen is read by whoever is standing nearby.
- **Blocking closes the thread and tells an operator**, because the delivery still
  has to happen. Nothing is announced in the thread: telling someone they were
  reported for a safety concern can escalate the thing being reported, and they may
  be on their way to the reporter's door.
- **An operator can read a thread, and it leaves a mark** on that booking's
  append-only trail before the messages come back.

On the tracking page there was a call button beside the assigned General. It could
never work: the order API returns the General's name and deliberately not their
number, so it rendered permanently disabled — a phone icon promising something the
platform does not do. It has been removed, and messaging sits in its place.

What this means for the pilot is worth being plain about: **a customer has no way
to phone their General, and no way to phone anyone.** That is the correct privacy
posture and it is also a real operational limit, because chat has not yet been
proven on a handset. If the dry run shows people need voice, the answer is masked
calling through a telephony provider rather than disclosing either party's number.
**Owner's call, and it needs a budget line.**

## Rewards: the shape, and why

Credit is a list of signed movements in minor units of rand. A grant is a *lot*
carrying its own expiry; spending writes negative entries that name the lot they
draw down, so a lot's remaining value is derived rather than stored. That is what
makes the awkward cases correct instead of approximate:

- A lot that expires removes only what is left of it.
- A refund returns spent credit to its own lot, keeping the expiry the customer was
  promised. If that lot has since expired, the credit is granted fresh and says why,
  because a platform refund must not cost the customer their credit.
- A refunded order's cashback is taken back, but only what remains. Credit already
  spent is recorded as the platform's shortfall, not billed to a customer as a debt,
  and a balance is never shown negative.
- The same credit cannot be promised to two orders: reservations count against the
  balance immediately, and the walk runs at serializable isolation because at
  read-committed two checkouts would both believe there was enough.

Credit reduces the **amount due** and never the order's value. The merchant is paid
in full, the immutable order lines still add up to what the customer agreed to, and
the platform funds the difference as a named `REWARD_CREDIT` ledger entry. A
settled booking still sums to zero.

Ethics are in the rules rather than in a policy document: tiers count how often
someone orders and not what they spend, no mission can be completed by spending
more (a test asserts no mission's terms mention spending), there are no countdowns
or "expiring soon" banners, badges are worth nothing on purpose, and **there are no
driver rewards at all** — any reward for a General is a reward for driving more.

## Agent tools

`GET /api/agent/tools` is the manifest: what this caller may do, which of those need
confirmation, what each discloses. `POST` runs exactly one tool. The check order is
the design — existence, then permission, then confirmation, then arguments — so an
unknown name reveals nothing about permissions, an unauthorised caller gets no
argument feedback that maps the surface, and a `confirmed` flag smuggled into the
model's own arguments never reaches the parser.

Seven tools: search the catalogue, price a basket into a signed quote, list your own
orders, check one order's status, read your own credit, apply credit to an unpaid
order, open a support case. The last two are consequential: they need an explicit
yes and they name the audit event they leave.

No tool can create an order, take a payment, dispatch a General, approve anybody,
refund, cancel or send a chat message — asserted against the registry by name, so
adding one fails a test. A test also seeds a booking with a handover code, a phone
number, an email address and a street address, walks every tool, and checks the
responses by key and by value.

## What is still not proven

Unchanged from the last three handovers, and not improved by anything here:

1. **No real payment has been taken.** Paystack needs account activation; Stripe is
   on test keys. `/api/health` reports `paymentsConfigured: false`.
2. **No handset has received a push.** The Expo app has chat, offers, background
   location and push registration written against the real API and has never run on
   a phone.
3. **No two people have completed a handover.** `PILOT_DRY_RUN.md` is the runbook.
4. **Pickup pins are unconfirmed** for the pilot stores, which affects delivery
   distance estimates.

More code is not the constraint on any of those four.

## Next highest-value action

Run `PILOT_DRY_RUN.md` with one merchant, one General and one real card in Stripe
test mode. Everything above is now in place for it, including a chat channel for
the two people doing it and a database verification that can be re-run against the
staging database before they start.
