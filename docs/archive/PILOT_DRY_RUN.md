# Pilot dry run

**Status: NOT RUN.**

This is the runbook for the first supervised end-to-end test. Nothing in it has
been executed. When it is run, record the result at the bottom — including
whatever failed, because a dry run that reports only successes has not been run
honestly.

The point of this exercise is not to prove the software works. It is to find out
what it does when it meets real people, a real card and a real road.

---

## Before the day

Everything here must be true before anyone leaves a building.

### Configuration

| Item | Where | Why it matters if missing |
|---|---|---|
| `CRON_SECRET` | Vercel + local | Neither scheduled worker runs: lapsed offers, stuck dispatch and failed refunds are never recovered, and no queued push is ever sent |
| A scheduler faster than daily | Vercel Pro, the GitHub Actions workflow, or another authorised scheduler | `vercel.json` is set to daily because Vercel Hobby **rejects the whole deployment** for anything more frequent. Daily only drains the queue; it is useless against a 45-second offer deadline. See section 4 of `docs/enterprise/PROGRESS.md` for the three options and what each costs |
| `VAPID_PRIVATE_KEY`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_SUBJECT` | Vercel + local | Browser push cannot send; only an open tab sees anything |
| `EAS_PROJECT_ID` | `mobile/.env` | The General app cannot mint a push token |
| `EXPO_PUBLIC_SUPABASE_URL` / `_ANON_KEY` | `mobile/.env` | The General app cannot sign in at all |
| `EXPO_PUBLIC_API_URL` | `mobile/.env` | A handset cannot reach `localhost` |
| `STRIPE_SECRET_KEY` is a **test** key | Vercel + local | This runbook uses a real card number against test mode. Confirm `sk_test_` before starting |
| `STRIPE_WEBHOOK_SECRET` | Vercel | Settlement falls back to the success page only |
| `SHADOW_DATABASE_URL` unset, or pointing somewhere disposable | local `.env` | `prisma migrate dev` would reset the live database |
| `NOWWW_LIVE_TRANSPORT` | Vercel | Leave unset until fares are commercially approved |

Confirm with `npm run env:check` and by reading `/api/health` — it reports every
one of these as a gap when missing, plus the pilot limits actually in force.

### Accounts

1. **Merchant** — register, then approve at `/admin/approvals`. Set a real
   pickup address in the merchant portal, and add at least two products with
   prices you are willing to actually charge.
2. **General** — register, then approve at `/admin/approvals`. Confirm the
   vehicle and category are correct: changing either afterwards puts the account
   back into review and takes it offline.
3. **Customer** — an ordinary account with a real delivery address.
4. **Operator** — an account in `ADMIN_EMAILS`.

Every one of these must be a **real, confirmed email**. The system will not
accept an unconfirmed account.

### Decide the commercial terms first

Two numbers are currently defaults, not policy. Decide them before money moves,
because the ledger records the rate that was in force at the time:

- `NOWWW_DRIVER_KEEP_RATE` — the General's share of the transport fee (0.8)
- the tariffs in `lib/ride/tariffs.ts` — base, per km, minimum

---

## Roles on the day

Four people, four devices. One of them is watching, not participating.

| Role | Device | Watching |
|---|---|---|
| Customer | Phone, browser | The order page |
| Merchant | Laptop | `/merchant` |
| General | Phone, the Expo build | The General tab |
| Operator | Laptop | `/admin/operations` and `/admin/payments` |

The operator does not help. If the customer cannot work out what to do, that is
the finding.

---

## Run 1 — merchant delivery

Record the wall-clock time of every step.

### Customer

1. Sign in, open Noah or Explore, add products from the approved merchant.
2. Enter the delivery address. **Expect** a delivery fee derived from a real
   road route, not a straight line.
3. Review the quote. **Expect** an expiry.
4. Pay with the Stripe test card `4242 4242 4242 4242`, any future expiry, any CVC.

**Operator checks now:** `/admin/payments` — a `checkout.session.completed`
event recorded, status `PROCESSED`, and the order **not** in "paid with no
provider event". `/admin/audit` — `CREATED`, `PAYMENT_INITIATED`,
`PAYMENT_CONFIRMED`.

> If settlement only appears after the customer lands on the success page, the
> webhook is not arriving. Stop and fix that before continuing — the whole
> pilot depends on it.

### Merchant

5. **Expect** a notification. Accept and mark preparing.
6. Mark ready for pickup.

**Operator checks now:** `/admin/operations` — the order moves from "waiting on
a merchant" to "waiting for a General". `/admin/audit` — `MERCHANT_PREPARING`,
`MERCHANT_READY`, `DISPATCH_OPENED`.

### General

7. Go online. **Expect** the app to ask for location, then for background
   location separately. Grant both.
8. Lock the phone. Put it in a pocket.
9. **Expect a push within the offer window.** This is the single most important
   observation of the day: if the phone does not buzz with the screen off, the
   dispatch model does not work in the real world.
10. Open, accept. **Expect** other Generals to lose the job.
11. Drive to the merchant. **Operator watches** the customer's position update
    on the live ops screen while the phone is locked.
12. Ask the merchant for the pickup code. Enter it.
13. Drive to the customer.
14. Ask the customer for the delivery code. Enter it. Complete.

**Operator checks now:** `/admin/payments` — the ledger for this order balances
to zero, with a merchant payable, a General earning and a platform fee.
`/admin/audit` — the full trail through to `COMPLETED`.

### Deliberately break something

15. Have the General **decline** an offer on a second order and let the wave
    lapse. **Expect** a second wave, reaching further.
16. Let one order sit with no General accepting for the whole dispatch window.
    **Expect** the sweep to cancel it, notify the customer, and refund. Check
    the refund arrived in Stripe.

---

## Run 2 — e-hailing

17. Customer requests a ride with a real pickup and destination.
18. **Expect** a fare from a real road route, with distance and duration.
19. Pay. General accepts, drives to pickup, verifies the trip-start code,
    completes at the destination.
20. **Operator watches** the whole trip on live ops, specifically whether GPS
    ever goes stale.

---

## What to record

For every step: what happened, how long it took, and whether it matched what the
screen said would happen.

Then, specifically:

- **Did a push arrive with the screen off?** Yes or no. This is binary.
- **Did the customer's map keep moving while the driver's phone was locked?**
- **How long from payment to a General accepting?**
- **Did anything appear on `/admin/payments` that should not have?**
- **What did each person misunderstand?** Copy the exact wording that confused
  them.
- **Did the refund in step 16 actually reach the card?**

---

## Stop conditions

Stop the dry run and do not continue if any of these happen:

- Money is taken and no provider event is recorded.
- An order completes without both handover codes being entered.
- A General who is not approved receives an offer.
- One merchant sees another merchant's order.
- The ledger for a completed order does not balance to zero.
- A refund is reported as succeeded but does not appear in Stripe.

Each of these is a correctness failure, not a rough edge, and each is something
the automated tests claim is impossible. If one happens, the test is wrong about
reality and that is far more important than finishing the run.

---

## Result

| Field | Value |
|---|---|
| Date | not run |
| Commit | — |
| Run 1 (delivery) | NOT RUN |
| Run 2 (e-hailing) | NOT RUN |
| Push received with screen off | NOT TESTED |
| Background tracking held | NOT TESTED |
| Refund reached the card | NOT TESTED |
| Stop conditions hit | — |

Nothing above may be marked as passed by anyone who was not physically present.
