# NOWWW pilot build checkpoint — 20 September 2026

**Status: IMPLEMENTATION IN PROGRESS. NOT CLEARED FOR A LIVE PILOT.**

The previous checkpoint (19 September, kept in `MOBILE_HANDOFF.md`) was built from
an uploaded archive and had never reached GitHub. This checkpoint reconciles that
work with the published repository, proves it against a real PostgreSQL server
instead of fixtures alone, and closes three defects found while reviewing it.

Everything below was run. Nothing below was run against staging, a payment
provider, a merchant, a driver or a phone.

---

## 1. Reconciliation

The archive was compared file by file against `main`. Every file it did not
change already matched `main` byte for byte, so nothing newer was overwritten.
Forty-six files differed or were new; all of them came forward.

What that brought with it, in one line each:

- **Push is durable.** Each delivery is claimed under a lease, so two workers
  cannot send the same notification. Concurrency is bounded. A unique index on
  `(notificationId, deviceId)` makes a duplicate enqueue impossible, and the
  migration detaches historical duplicates rather than deleting them.
- **Push does not leak.** Web push endpoints are restricted to the four known
  providers with redirects refused, so a registered device cannot become an
  arbitrary server-side fetch. Expo payloads carry fixed generic text: no OTP,
  address, name or amount reaches a provider or a lock screen.
- **Dispatch is transactional.** A wave opens inside a transaction that
  re-checks payment, readiness and the wave number. A lapsed offer can no longer
  be rejected into a stale state.
- **Payments claim before they charge.** Stripe claims the provider before the
  session is created, a failed payment is matched to the session or intent that
  failed, and a refund amount is validated *before* the ledger is reversed.
- **CI gained a database job**: migrations onto an empty PostgreSQL, a drift
  check, and the concurrent ledger invariants. Lint became a blocking gate.

## 2. Defects found and fixed in this checkpoint

**The open-job feed was handing out the customer's phone number.**
`/api/drivers/jobs` is read by every approved, online General inside the
dispatch radius, for every paid job nobody has accepted yet. It selected the
customer's dialable number along with their name. The driver app never rendered
it, so it leaked only through the API — to people with no relationship to that
order. The feed now asks for the name alone; the number stays in
`/api/drivers/me`, which already scopes it to jobs this General is delivering.
`tests/driver-feed-privacy.mts` reads the response the way an attacker would
rather than the way the UI does, and fails on the old code.

**A push queue nobody collects failed in complete silence.**
If `CRON_SECRET` is unset or the schedule never fires, deliveries queue forever:
every row stays `PENDING`, nothing errors anywhere, and the first symptom is a
driver who never got an offer. `/api/health` now reports the age of the oldest
delivery that is *due* and states plainly that nobody is being notified. A
delivery serving its retry backoff is not due, so a transient provider failure
cannot raise it. The `CRON_SECRET` warning now names push as well: one secret
gates both workers.

**The one-minute push cron would have broken the next deployment.**
Production publishes by merging `main`. Vercel's Hobby plan does not degrade a
too-frequent cron — it rejects the whole deployment with "Hobby accounts are
limited to daily cron jobs". The existing daily recovery cron is what this
project deploys on today, so the push entry now matches it, and the five-minute
workflow that already drives recovery flushes push in the same run.
`tests/deploy-schedule.mts` is the tripwire: it fails in CI, which can be read
from a phone, rather than at deploy time, which cannot.

## 3. What was actually run, and what it proved

| Check | Result |
|---|---|
| `node --import tsx --test tests/*.mts` | **379 passed, 0 failed** |
| `npm run typecheck` | passed |
| `npm run lint` | passed — it was failing on `main`, masked by `continue-on-error` |
| `npm run typecheck:mobile` | passed |
| `npm run build` | **passed, including page-data collection**, which the previous checkpoint could not reach |
| `npx prisma migrate deploy` onto an empty PostgreSQL 16 | all 18 migrations applied |
| `npx prisma migrate diff --exit-code` | no difference between migrations and `schema.prisma` |
| `npm run test:integration` | 2 passed at the time of that run; 6 after the chat work below |

The database was a disposable local PostgreSQL 16 cluster created for the run and
discarded. The two integration tests are the ones that fixtures cannot prove:
twelve concurrent settlements, completions and refund retries leave exactly one
balanced set of ledger entries, and a failed transaction rolls the booking and
its ledger rows back together.

**What none of this proves.** No payment provider, merchant, driver, device or
staging environment was contacted. A passing test suite is evidence about code,
not about a business.

## 3b. Second cycle — the conversation a booking never had

A customer and the General at their door had no sanctioned way to reach each
other. The tracking screen carried a call button, but the API it read has never
returned a phone number, so it has never worked. That was the right instinct
expressed the wrong way: a one-off delivery should not cost either person a
permanent way to be contacted.

**What was built.** A conversation belongs to a relationship rather than to a
person. It is keyed on the booking, the channel and the counterpart, so
releasing a job and assigning another General opens a new conversation instead
of handing a stranger what the customer said to the last one — and the General
who lost the job gets a 404 on the id they still hold, on their very next call,
without anyone revoking anything.

`lib/chat/policy.ts` holds the whole access question as pure functions: the
customer and exactly one counterpart, never across channels; nothing at all on
an unpaid booking; readable before it is writable, with a sentence saying why;
still readable once the booking is over, because it is the record of what was
agreed at the door; answerable for a support window after that, then closed. An
operator can read a conversation to settle a dispute but never write into it.

Contact details are removed on the way in, not on the way out, so a number is
not left sitting in the database and every backup of it. A street number, a gate
code or an amount is left alone. The sender is told what was removed rather than
being left to think it went through as written.

The counterpart is notified once per unread run, not once per message, and the
notification says "New message" and nothing else — a wake-up push can reach a
lock screen.

**Two defects fixed on the way.** Reading one booking returned the whole Driver
row by `include`, so the customer was handed `approvalNote` — the operator's
private note about the person coming to their door — and the assigned General
was handed the customer's email address. Both sides are now named field by
field. Separately, running the General's portal against a real database showed
the thread headed with the General's own name and "Your General", because the
header was written from the customer's side only; the server now names whoever
is at the other end from whoever is reading.

**Evidence.** 421 unit tests and 8 against real PostgreSQL, including six
messages sent at once from both sides opening exactly one conversation — the
unique key holding rather than the application hoping. A message typed into the
browser reached the database with the phone number already removed. Attachments
are deliberately not implemented; there is no upload path to scan.

**Retention is now enforced, not just declared.** The recovery sweep closes a
conversation once its booking has been over for longer than the support window,
and deletes a conversation — and, by the database's own cascade, its messages —
once it has been closed for longer than `NOWWW_CHAT_RETENTION_DAYS` (90 days by
default). Both halves are bounded per tick and idempotent. The booking's audit
trail is untouched: the delivery still happened, the conversation about it does
not have to survive forever. `/api/health` reports the retention settings
alongside whether the sweep can actually run, so an unset `CRON_SECRET` reads as
what it is — conversations that are never deleted.

**Reporting and muting.** Either side can report a conversation, which opens a
support case with the reported message and the exchange around it *as they
stood* — the conversation itself is deleted at the end of its retention period,
and evidence that only exists in a row that gets deleted is not evidence. The
case identifies speakers by role rather than account id. Harassment is filed as
a safety matter, at critical severity, because being harassed by someone who
knows where you live is one; a second report while a case is open returns the
first reference rather than opening another. Retention holds a conversation
while its case is unresolved, so an operator can read around the reported line,
and releases it once the case is closed.

Reporting also mutes the reporter. Muting is deliberately **not** blocking: the
other person may still be holding the order, so messages keep arriving in the
inbox and simply stop reaching the lock screen. Cutting the line mid-delivery
helps nobody; someone who needs more than that needs an operator.

**Not proven.** Nothing here has been used by two real people on two real
phones, and no operator has worked a real reported case end to end. Attachments
are deliberately not implemented; there is no upload path to scan. Operators
have no chat-specific console: a reported conversation reaches them as a support
case, which is enough to act on but is not a moderation queue.

## 4. Launch-critical work still open

In the order it should be done. Each names who has to do it, because most of
these cannot be done by an agent.

1. **Provision isolated staging** — founder, through secure configuration, never
   pasted into a chat: `DATABASE_URL`, Supabase, payment sandbox keys,
   `NEXT_PUBLIC_MAPBOX_TOKEN`, VAPID keys, `EAS_PROJECT_ID`, `CRON_SECRET`.
   Nothing below can start until this exists.
2. **Decide the scheduler** — founder. Three options, and the pilot needs one:
   Vercel Pro (minute-level crons in `vercel.json`, about $20/month, the
   dependable choice); the committed GitHub Actions workflow (five-minute
   cadence, best-effort timing, and on a private repository roughly 8,600
   Actions minutes a month — beyond the included allowance on free and Pro);
   or another authorised external scheduler calling `/api/cron/push` and
   `/api/cron/recovery` with the `CRON_SECRET` bearer token. A daily cron alone
   means a queued ride offer expires before anyone is told about it.
3. **Run the migrations against staging and seed approved merchants and
   drivers** — engineering, once (1) exists.
4. **Run both journeys end to end with authenticated accounts** — engineering
   and operations: customer → merchant order → payment webhook → merchant
   accept → collection or delivery → customer notification; and customer →
   ride → payment → dispatch offer → driver accept → OTP handover → completion
   → ledger. Record IDs, timestamps and response codes; store no secrets.
5. **Run the adversarial cases** — engineering: duplicate and out-of-order
   payment callbacks, concurrent accepts, expired offers, a revoked device, an
   account switch on a shared device, a failed provider and its retry.
6. **Verify push on physical pilot phones** — operations: app open,
   backgrounded, cold-started, permission denied, and after logout. Expo
   accepting a message is not evidence a handset received it.
7. **Audit every dashboard action against database state** — engineering. The
   routes are guarded and tested; they have not been driven interactively by a
   person with the wrong role.
8. **Confirm the commercial and operational conditions** — founder: service
   area, staffing and support hours, merchant and driver admission, fares,
   refund procedure, escalation path and the rollback decision.

## 5. Residual risks to carry into the pilot

- **Dispatch latency is the weakest link.** Even at minute-level scheduling, a
  45-second offer TTL can lapse before the notification lands. Driver in-app
  polling remains essential; push is a convenience, not the transport for
  dispatch.
- **Queue capacity is sized for a cohort, not a country.** One tick processes up
  to 50 due deliveries, five at a time, with 10-second provider timeouts.
- **Browser push wakes the app; it does not carry the event.** The worker fetches
  the latest inbox item, so rapid consecutive notifications can collapse into
  one. The in-app inbox is authoritative.
- **The rate limiter is per-instance memory.** The effective limit is the policy
  times the number of live serverless instances. This is a real reduction in
  exposure, not a ceiling.
- **`npm run pilot:ready` uses fixture paths** and must never be cited alone as
  launch certification.
- **The open-job feed still shows the customer's first-party name and both
  addresses** to eligible Generals before acceptance. That is a deliberate
  marketplace design, unchanged here, and it is the founder's call whether the
  pilot should narrow it.

## 6. Rolling back

Code rollback is a phone operation: Vercel dashboard → the last known-good
deployment → **Instant Rollback**, as described in `MOBILE_CONTINUITY.md`.

The schema does not roll back with it, and does not need to. Every migration in
this checkpoint is additive — one unique index on `NotificationDelivery` — so an
older build runs unchanged against the newer schema. Keep it that way: any
future migration that drops or renames a column must ship *after* the build that
stops using it, or Instant Rollback stops being safe.
