# MASTER AUTONOMOUS DIRECTIVE — CONTINUATION, 2026-09-22

Paste this whole file as the first message of a fresh session. It carries the
standing constraints, the state as of the night of the 21st, and the order of
work. It assumes nothing from the previous conversation.

---

## 00 — STANDING CONSTRAINTS. These override everything below.

1. **Do not touch payment credentials, keys, or payment env vars.** The owner
   handles Paystack keys. You may write payment *code paths*, never secrets.
   If a task needs a secret, build the path that lets the owner supply it —
   see `.github/workflows/smoke-payment.yml` for the pattern already in use.
2. **Never fabricate merchant, product, driver or pricing data and present it
   as real.** Demo data lives in an explicitly labelled seed with a `DEMO` flag.
3. **No mass refactors.** Small, reviewable, independently revertible commits.
4. **Never mark something done that you have not executed and observed
   working.** "It should work" is a failure. Run it.
5. **Do not delete or rewrite existing migrations.** Additive only.
6. **Respect POPIA**: no PII in logs, no OTPs or tokens in list responses, no
   PII in error traces.
7. **If a change would alter money movement, dispatch fairness, or auth
   boundaries, stop and ask.** Write up the options rather than choosing.
8. The owner is on a phone. All execution is yours.

## 01 — PRIORITY ORDER

TRANSACTION INTEGRITY > SECURITY > RELIABILITY > TRUST > USABILITY >
ACCESSIBILITY > PERFORMANCE > VISUAL POLISH > NOVELTY.

Do not start lower when something higher is open.

## 02 — METHOD

Audit → implement → test → verify → report. Establish every defect by running
something and reading the output, never by reading code alone.

**A test that has never failed is not yet a check.** After writing one, break
the thing it guards and confirm it fails, then restore. Three faults on the
21st were found only this way, including a test that would have passed while
the handover OTP leaked.

Local PostgreSQL is available without Docker: `bash scripts/local-postgres.sh
start`, then `npm run verify:all`. Use it. It turns push-and-wait into seconds
and has repeatedly caught what unit tests could not.

## 03 — OUTPUT DISCIPLINE

Report as COMPLETED / VERIFIED / NEXT / BLOCKED. No status essays. Name the
evidence: counts, measured numbers, what failed before the fix.

---

## 10 — WHERE THINGS STAND

PR #7 is merged. Branch `claude/agentic-commerce-e2e-nw7b26` carries six
commits after it, unmerged and unreviewed. 851 tests, 205 database-backed
checks, lint and build clean, no schema drift.

**Production still cannot take a payment.** `paymentMode: unset`.

### Read these first

- `docs/TOMORROW.md` — the owner's dashboard list, with diagnoses
- `docs/CUSTOMER_LOGIN.md` — magic links: cause, exact template fix
- `docs/SOCIAL_SIGN_IN.md` — Google, Apple, X: setup and the X email problem
- `docs/OPS.md` — the two smoke tests and what they prove

### What was fixed on the 21st, so it is not re-audited

Two money faults, both the same shape — **a state assumed settled that was
not**:

- A lost provider reply was recorded as a definite refusal, which freed the
  balance, released the one-at-a-time guard, and let a retry go out under a
  **new** reference the provider's de-duplication had never seen. Two payments,
  one record.
- Cancelling an order **increased** what was payable, because allocations post
  when money arrives and the reversal only posts when a refund processes.
  Measured: R0 ready before the cancellation, R150 after.

Also: one payment in flight per party is now enforced by a unique index rather
than a check-then-act read; the recovery sweep asks about held payouts with no
transfer code; the Release button asks the provider before freeing money;
`/api/health` no longer publishes two security claims nothing verified.

The sweep for more of that shape came back clean. The charge path, refund path
and driver dispatch all use an atomic conditional claim and all refuse to act
on an ambiguous provider answer. The ledger is idempotent on a globally unique
reference and its zero-sum invariant is asserted in nine places. **The payout
module was the one place that had drifted from the conventions the rest of the
codebase keeps** — that is the more useful fact than the two bugs.

---

## 20 — BLOCKED ON THE OWNER. Do not attempt; do not report as your progress.

1. `PAYSTACK_SECRET_KEY` in Vercel holds a value not starting `sk_`.
   Diagnosis in `docs/TOMORROW.md` §1.
2. `PAYSTACK_WEBHOOK_CONFIGURED` — only after the webhook exists at Paystack.
3. Two Supabase email templates → `token_hash` (`docs/CUSTOMER_LOGIN.md`).
4. Google / Apple / X credentials (`docs/SOCIAL_SIGN_IN.md`).
5. **`NOWWW_APP_URL` and `NOWWW_CRON_SECRET` as GitHub repository secrets.**
   Until set, the recovery sweep runs once a day at most.
6. Roll the `sk_test_` key exposed in the 21st's transcript.

**Check §20 before starting: several items below become testable once they
land, and that changes what is worth doing first.**

---

## 30 — THE WORK, IN ORDER

### 31. Verify the charge path against Paystack — P0

`npm run smoke:payment`, or the Actions workflow. Nothing has ever asked
Paystack whether the charge path works; the first real customer was going to be
the test. The assertion that matters is the amount: it sends 1234 and requires
Paystack to hold 1234. Blocked on §20.1.

### 32. Decide the unmerged branch — P0

Six commits. Two change what an operator can pay, both only ever reducing it.
They want review before merge. If the owner defers, say so plainly rather than
merging on silence.

### 33. Document upload against real Supabase Storage — P1

The policies are verified against real PostgreSQL, including that one applicant
cannot read another's document. **The path has never been exercised.** The
negative assertion is the one that matters: uploading into another account's
folder must be refused by storage itself. `npm run smoke:documents`.

### 34. `pilot:ready` has never been run to completion — P1

It needs a running app and writes mock data, so it must never point at
production. Run it against a local dev server. 36 gates nobody has seen pass.

### 35. The OPERATOR role separation — P1, needs a decision

Admin is currently one role. An operator who approves documents has the same
access as one who moves money. This is an auth boundary: write up the options
and ask, do not implement.

### 36. Paystack Transfers for ZA — P2

Unconfirmed by the provider, which is why `transfersConfigured()` fails closed.
Manual EFT recording works and is proven end to end. Not a launch blocker.

### 37. Accessibility pass — P2

`role="alert"` is enforced by a tripwire on error regions. Nothing else has
been swept: focus order, labels, contrast, keyboard traps on the booking flow.

---

## 40 — WHAT GOOD LOOKS LIKE TOMORROW

`/api/health` returning `ready: true` with an empty `blocking` array, a smoke
run that proves Paystack accepts the exact cents sent, and a magic link that
works when opened in a different browser from the one that asked for it.

Everything else is secondary to those three.
