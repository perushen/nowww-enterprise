# The 3+3 pilot: onboarding real people with real money

Three merchants, three drivers, real cards, real payouts. Written so that
every step has something to check afterwards, because the whole point of
going first with three is to find the broken step while it costs three
relationships instead of forty.

**Nothing in this document is optional and nothing in it is theatre.** Each
"check" is there because the step before it can fail silently.

---

## Before anybody is invited

These are in dependency order. Step 1 has the longest lead time and nothing
downstream works without it.

### 1. Paystack Transfers on the live account — START THIS FIRST

Accepting payments and sending payouts are **separate approvals** at
Paystack. Transfers is commonly disabled by default and needs business
documents. It can take days.

If this is not approved, your drivers work and are not paid. That is the one
pilot failure there is no recovering from.

> **Check:** the Paystack dashboard shows Transfers enabled, and the balance
> can be topped up. Do not take "we submitted the documents" as done.

### 2. Live keys and the webhook

Set the live Paystack keys in Vercel (owner only — these never pass through
the repository or this session), and set the webhook URL at Paystack to:

    https://nowww.co.za/api/webhooks/paystack

> **Check:** `curl -s https://nowww.co.za/api/health | grep -o '"paystackWebhookProven":[a-z]*'`
> reads `true`. It flips the moment a signed webhook arrives and not before.
> Until then a paid order may never be confirmed, and `readinessStatus`
> stays `BLOCKED`.

### 3. Email that actually sends

Supabase's built-in email sender is rate limited to a few messages an hour
and is not for production. With six onboardings plus customers you will
exhaust it immediately, and the failure is silent: the form accepts the
address and the message never arrives.

Configure **custom SMTP** in Supabase (Authentication → Emails). The Zoho
account already serving `nowww.co.za` can do this.

Also set both email templates to the `token_hash` flow — `docs/CUSTOMER_LOGIN.md`
has the exact change and the reason. Without it, a link tapped inside a mail
app opens in that app's webview, which does not hold the code verifier, and
sign-in fails for the people least able to work around it.

> **Check:** `curl -s https://nowww.co.za/api/health | grep -o '"emailSignInProven":[a-z]*'`
> reads `true`. Sign in yourself by magic link to make it so. It records the
> round trip, not the send request, so it is true only once a message has
> genuinely arrived and been opened.

### 4. The scheduled workers

Set two repository secrets in GitHub (Settings → Secrets → Actions):

    NOWWW_APP_URL      https://nowww.co.za
    NOWWW_CRON_SECRET  the same value as CRON_SECRET in the Vercel project

The recovery sweep has run 82 times and done nothing every time, because both
are unset and the job exits immediately. It is what recovers a transfer that
got stuck mid-flight — a driver who worked and was not paid — so it matters
from the first real payout, not later.

> **Check:** the next scheduled run's log shows `recovery status 200` instead
> of `NOWWW_APP_URL or NOWWW_CRON_SECRET is not set; nothing to call.`
> Then `"readinessStatus"` should no longer mention the sweep.

### 5. A named operator

`/admin` is locked to `ADMIN_EMAILS`. A real pilot needs a human who approves
documents and creates payout recipients, most days. Decide who that is and
set their address.

> **Check:** that person can open `https://nowww.co.za/admin/approvals` and
> somebody else cannot.

---

## Merchant #1

1. They go to `/onboard/merchant` and register.
2. They upload documents at `/merchant/documents`.
   > **Check:** the upload is recorded, not just accepted. The server verifies
   > the object exists in storage before writing a row, so a document that
   > silently failed to upload will not appear. If the checklist still shows
   > it outstanding, it did not arrive — retry rather than proceed.
3. Operator reviews at `/admin/approvals` and approves.
4. **Products go in.** `/merchant` → add products, one at a time.
   > There is no bulk import yet. Budget real time for this, and do it before
   > the merchant is told they are live. A merchant who logs in to an empty
   > shop disengages and does not come back.
5. Bank letter → operator creates the payout recipient at `/admin/payouts`.
   > **Check:** the account name Paystack returns matches the business. It is
   > the bank's answer, not what was typed, so a mismatch is a real mismatch.

> **Gate:** do not start merchant #2 until merchant #1 has taken a real paid
> order and been paid out. The point of three is to learn from the first.

## Driver #1

1. `/onboard/driver`, then documents at `/driver/documents`.
2. Operator approves at `/admin/approvals`.
3. Bank letter → payout recipient, as above.
4. They sign in on the app and go online.
   > **Check:** they appear as a dispatch candidate. Dispatch requires a
   > *fresh* location — a driver whose app has not reported a position
   > recently is invisible to it, and looks to everyone like the platform is
   > ignoring them.

## The first real order

Run this yourself, with your own card, before any customer sees it.

1. Order from merchant #1 and pay with a real card.
   > **Check:** `paymentStatus` becomes paid *without anyone touching
   > anything*. If it needs a nudge, the webhook is not arriving — stop and
   > fix that, because every later order has the same problem.
2. Merchant accepts.
3. Driver is offered the job, claims it, collects, delivers.
   > **Check:** the handover code the customer reads out is accepted, and the
   > driver never sees it in any list response.
4. Payout runs to both.
   > **Check:** money actually lands in both bank accounts. Not "the transfer
   > was created" — landed. Ask them.

Only after all four are true does merchant #2 start.

---

## What to watch daily during the pilot

    curl -s https://nowww.co.za/api/health | python3 -m json.tool

- `readinessStatus` — anything but `READY` names its own reason in `blocking`
- `paystackWebhookLastAt` — if it stops moving, payments stop confirming
- `emailSignInProven` — if this is false, nobody new can get in
- the recovery sweep's last run — a stalled sweep means stuck money is not
  being recovered

And the thing no endpoint will tell you: **phone them.** Three merchants and
three drivers is a number you can call. A driver who quietly stopped going
online because the app confused him will not appear in any of the above.

---

## Known and deliberately not done yet

- **Bulk catalogue import.** Fine at three merchants; the blocker at twenty.
  Build it before scaling, not during.
- **WhatsApp.** Transport, webhook and Noah's turn handler are written and
  unwired, waiting on Meta Business verification. Nothing in the pilot
  depends on it. Start the verification anyway — the lead time is the reason.
- **Mobile on a device.** Every screen renders (`npm run smoke:screens`,
  16/16) but a browser does not exercise the secure store, the document
  picker, notifications or maps. Those need a real phone.
- **`OPERATOR` role separation.** Operators currently use admin access. That
  is an auth boundary and it deserves a decision before the pilot widens.
