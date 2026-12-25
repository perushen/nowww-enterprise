# The 3+3 pilot: onboarding real people with real money

Updated 5 October 2026. Start with one approved merchant and a staffed canary,
then expand to three merchants and three drivers after its acceptance checks.
FreshStop Umkomaas is the intended first merchant, subject to its agreement;
this document does not establish a partnership.

Three merchants, three drivers, real cards, real payouts. Written so that
every step has something to check afterwards, because the whole point of
going first with three is to find the broken step while it costs three
relationships instead of forty.

**Nothing in this document is optional and nothing in it is theatre.** Each
"check" is there because the step before it can fail silently.

---

## Before anybody is invited

Steps 2 to 6 must be done before anyone is invited. Step 1 has the longest
lead time, so it is started first even though it blocks nothing until the
first payout is due.

### 1. Paystack Transfers on the live account — START TODAY, blocks nothing yet

Accepting payments and sending payouts are **separate approvals** at
Paystack. Transfers is commonly disabled by default and needs business
documents. It can take days.

It does not block taking orders: money in and money out are independent rails,
and customers pay by card regardless. What it blocks is automated provider
transfers. Manual payouts remain available with real payment evidence and
reconciliation. Start it first because of the lead time — but see
"the float" below, because the window between the first order and the first
payout is money held on someone else's behalf, and it closes or it festers.

> **Check:** the Paystack dashboard shows Transfers enabled, and the balance
> can be topped up. Do not take "we submitted the documents" as done.

### 2. Live keys and the webhook

Set the live Paystack keys in Vercel (owner only — these never pass through
the repository or this session), and set the webhook URL at Paystack to:

    https://nowww.co.za/api/webhooks/paystack

> **Check:** `curl -s https://nowww.co.za/api/health | grep -o '"paystackWebhookProven":[a-z]*'`
> reads `true`. It flips the moment a signed webhook arrives and not before.
> `PAYSTACK_WEBHOOK_CONFIGURED=true` may override a configuration blocker,
> but never sets this proof field. Check the receipt after a transaction in
> the current test/live mode; an older test receipt does not certify live setup.
>
> The test webhook URL can be set and proven today, before live keys: set it
> in Test Mode, make one test payment on the site with one of the test cards
> Paystack's own checkout page lists, and the flag flips. Setting it again for
> live is then a known step rather than a first attempt.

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

Two commerce workers must be called every few minutes: `/api/cron/recovery` (expires
lapsed offers, fails dispatch over, retries refunds, and recovers a transfer
stuck mid-flight — a driver who worked and was not paid) and `/api/cron/push`
(sends queued notifications). Vercel's free plan only allows one run a day,
so something outside Vercel has to call them.

**Use an external scheduler such as cron-job.org, not GitHub Actions.** The
repository is private, so a five-minute GitHub schedule costs roughly 8,600
Actions minutes a month against about 2,000 included — and when the minutes
run out, CI can stop with them. Verify the current account limits before
choosing it. The GitHub schedule is disabled unless repository variable
`NOWWW_GITHUB_SCHEDULER_ENABLED=true`. Disabled schedules are visibly skipped;
an enabled/manual run with missing secrets fails instead of reporting success.

In cron-job.org, two jobs, every 5 minutes, GET, each with one header:

    https://nowww.co.za/api/cron/recovery
    https://nowww.co.za/api/cron/push
    Authorization: Bearer <the value of CRON_SECRET>

`CRON_SECRET` lives in the Vercel project **that serves `nowww.co.za`** —
`nowww-enterprise`, not the duplicate `nowww-enterprise-aj6e` — scoped to
Production. **A changed variable takes effect only on a new deployment:**
redeploy after every change, and wait for Ready.

> **Check:** the scheduler's test run returns **200**. On a **401**, open
> `https://nowww.co.za/api/cron/push` in a browser: the refusal names its
> reason (`no_secret_configured`, `no_header`, `not_bearer`,
> `token_mismatch`) and a fingerprint of the deployment's secret, never the
> secret. The scheduler's run history shows the fingerprint of what it sent;
> if the two differ, the two sides hold different secrets.
> Then `"readinessStatus"` should no longer mention the sweep.
> Confirm `pilot.recoverySweep.lastRanAt` and `push.workerLastRanAt` advance
> on scheduled runs, including runs with empty queues. The read-only preflight
> requires recent heartbeats; a 200 from health alone does not prove them.
>
> Paste the secret rather than typing it, with the keyboard's suggestions
> off. On 22 September a phone keyboard ran `Bearer` into the secret, offered
> "Authorizations" for the key, and displayed the secret in its suggestion
> bar — that secret was then treated as exposed and replaced.

If Noah on WhatsApp is enabled, add a third external job:
`https://nowww.co.za/api/cron/whatsapp`, GET, the same Authorization header,
every five minutes. Its recovery heartbeat is separate from normal replies.
Do not add a third daily cron to the current Hobby-plan Vercel configuration.

Read-only check, suitable for production and creates no fixtures:

```bash
SMOKE_BASE_URL=https://nowww.co.za NOWWW_PILOT_LIVE_PAYMENTS=true NOWWW_PILOT_WHATSAPP=true npm run pilot:preflight
```

For a website-only canary, omit `NOWWW_PILOT_WHATSAPP`. Passing reports
`CHECKS_PASSED_UAT_REQUIRED`, not launch approval. `pilot:ready` is a different,
fixture-writing rehearsal and must never be pointed at production. Its verdict
is FIXTURE_BLOCKED, FIXTURE_INCOMPLETE, or FIXTURE_CHECKS_PASSED_UAT_REQUIRED;
none authorises trading. Missing/skipped required observations cannot pass.

### 5. A named operator

`/admin` is locked to `ADMIN_EMAILS`. A real pilot needs a human who approves
documents and creates payout recipients, most days. Decide who that is and
set their address.

> **Check:** that person can open `https://nowww.co.za/admin/approvals` and
> somebody else cannot.

### 6. Storage for product photos

Run **Actions → Apply Supabase policies** with mode `status`, then `apply` and
the confirmation it asks for. It applies every file in `supabase/migrations/`,
each safe to run twice, and 005 adds the public `product-images` bucket and
the rule that a merchant may only upload into their own folder. It needs the
`SUPABASE_DB_URL` secret in the repository's `production` environment.

> **Check:** the workflow's final check reports no `product_images_` problem.
> Then add a photo to a product on `/merchant` and open the storefront: the
> photo shows. Until 005 is applied, "Add photo" fails at the upload step.

---

## Merchant #1

1. They go to `/onboard/merchant` and register.
2. They upload documents at `/merchant/documents`.
   > **Check:** the upload is recorded, not just accepted. The server verifies
   > the object exists in storage before writing a row, so a document that
   > silently failed to upload will not appear. If the checklist still shows
   > it outstanding, it did not arrive — retry rather than proceed.
3. Operator reviews at `/admin/approvals` and approves.
4. **Products go in.** `/merchant` → add products one at a time, or load a
   whole catalogue from a spreadsheet. In the CSV, use explicit decimal prices
   (20.50, quoted "R 20,50", or quoted "1 299,00") and yes/no availability.
   Ambiguous separators, duplicate supported headers, malformed quotes and
   unknown availability values are rejected instead of guessed. The page offers a CSV template and an
   import (`/api/vendors/products/import`). Each product can carry a
   description and an aisle from the shared list, which is how the storefront
   groups it; without an aisle it lands under "Other". The import is all-or-nothing — a
   file with any bad row imports nothing and names the rows by line — so a
   partly-loaded shop cannot happen.
   > Do it before the merchant is told they are live. A merchant who logs in
   > to an empty shop disengages and does not come back. And check the list
   > after an import: the file is the merchant's word, and a price typed
   > wrong in a spreadsheet is charged exactly as typed.
5. Bank letter → operator creates the payout recipient at `/admin/payouts`.
   > **Check:** the account name Paystack returns matches the business. It is
   > the bank's answer, not what was typed, so a mismatch is a real mismatch.

> **Gate A — before merchant #2:** merchant #1 has taken a real paid order
> that confirmed *by itself*. That is what proves the money-in rail, and it
> does not depend on anybody's bank account.

> **Gate B — within days, not before order #2:** the payout has landed. This
> is a separate rail and it does not block orders. But see the float note
> below, because the gap between the two is a liability and not a free pass.

## Driver #1

1. `/onboard/driver`, then documents at `/driver/documents`.
2. Operator approves at `/admin/approvals`.
3. Bank letter → payout recipient, as above.
4. They sign in on the app and go online.
   > **Check:** they appear as a dispatch candidate. Dispatch requires a
   > *fresh* location — a driver whose app has not reported a position
   > recently is invisible to it, and looks to everyone like the platform is
   > ignoring them. Their screen now says so: under "Online" it reads
   > "Visible to dispatch", or "Not receiving offers" with the reason and what
   > to do. Ask them to read it to you.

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

Steps 1 to 3 are Gate A and gate merchant #2. Step 4 is Gate B and does not.

### The float, which is the reason Gate B has a deadline

Customers pay onto the platform's Paystack balance, and the platform pays the
merchant and the driver out of it. So every order taken before payouts work is
money the platform is **holding on somebody else's behalf**.

That is survivable for days and corrosive for weeks, and it is far worse for a
driver than a merchant: a driver is settling fuel weekly out of their own
pocket. If Transfers is not approved by the time real orders start, tell them
that plainly and give them a date. A driver who was told is a driver who
waits; a driver who found out is gone, and tells the other drivers.

---

## What customers can actually pay with

The checkout pins **no channel list**, so whatever Paystack has enabled on the
account is what appears. That is deliberate: a hardcoded list here would
silently override a method enabled at the provider.

- **Card** — works today.
- **Apple Pay / Google Pay** — an account and region question at Paystack, not
  a code one. If Paystack enables them for this account they appear with no
  change here. Confirm in the dashboard rather than assuming either way.
- **Crypto** — not supported, and not a small addition. Paystack does not
  provide it, so it means integrating a second payment provider end to end:
  its own checkout, webhook, reconciliation and refund path. It also carries a
  licensing question, crypto assets having been declared a financial product
  by the FSCA in 2022. Post-pilot work, scoped honestly, or not at all.

## What to watch daily during the pilot

    curl -s https://nowww.co.za/api/health | python3 -m json.tool

- `readinessStatus` — `BLOCKED` names its reasons in `blocking`. The best it
  ever reads is `CONFIG_CLEAN_UNVERIFIED`, with `ready: true`: health can see
  that nothing is misconfigured, and cannot see whether the journeys were
  walked. There is no `READY`, deliberately — the first real order is the
  verification.
- `paystackWebhookLastAt` — if it stops moving, payments stop confirming
- `emailSignInProven` — if this is false, nobody new can get in
- the recovery sweep's last run — a stalled sweep means stuck money is not
  being recovered

And the thing no endpoint will tell you: **phone them.** Three merchants and
three drivers is a number you can call. A driver who quietly stopped going
online because the app confused him will not appear in any of the above.

---

## Known and deliberately not done yet

- ~~**Bulk catalogue import.**~~ Built: a CSV import on `/merchant`, all or
  nothing, with optional `description` and `aisle` columns. **Photos** are
  added one product at a time on `/merchant` ("Add photo" under each product),
  uploaded to NOWWW's own storage and never taken as a typed URL. They need
  `supabase/migrations/005_product_images_storage.sql` applied first — see
  step 6 below.
- **WhatsApp.** Noah answers on WhatsApp once Meta is set up (see
  "Switching on Noah on WhatsApp" below). Nothing in the pilot depends on it.
  Start Meta Business verification anyway — the lead time is the reason.
- **Mobile on a device.** Every screen renders (`npm run smoke:screens`,
  16/16) but a browser does not exercise the secure store, the document
  picker, notifications or maps. Those need a real phone.
- **`OPERATOR` role separation.** Operators currently use admin access. That
  is an auth boundary and it deserves a decision before the pilot widens.

## Switching on Noah on WhatsApp

Follow [WHATSAPP_SETUP.md](WHATSAPP_SETUP.md) for the current configuration,
the `20261005_whatsapp_inbox` migration, scheduled recovery, retry behaviour,
test transcript and phone-friendly owner checklist. The summary below is the
shopping scope; it does not replace that activation checklist.

What he does there is exactly what he does on the website for somebody not
signed in. He finds what is listed, with NOWWW's own prices, and sends a link
to review and pay on NOWWW. He answers danger with the emergency numbers
before anything else, even if the number is sending too fast. He never takes
an order or payment in the chat and never reads the account a phone number
may belong to. He says that he cannot search the web.

Owner steps, in order:

1. Confirm Meta's current business/account verification requirements for this
   number; start any outstanding verification now.
2. In Meta for Developers, create an app with the **WhatsApp** product and add
   the business phone number.
3. In Vercel → Project → Settings → Environment Variables (Production), set
   the four names below. The values come from Meta; never paste them into a
   chat.
   - `WHATSAPP_APP_SECRET`: App settings → Basic → App secret.
   - `WHATSAPP_VERIFY_TOKEN`: any long random string you choose.
   - `WHATSAPP_PHONE_NUMBER_ID`: WhatsApp → API setup → Phone number ID.
   - `WHATSAPP_ACCESS_TOKEN`: a **System User** token with
     `whatsapp_business_messaging` (the 24-hour test token stops working
     overnight).
   Then redeploy.
4. WhatsApp → Configuration → Webhook: callback URL
   `https://nowww.co.za/api/webhooks/whatsapp`, verify token = the same string
   as step 3. Press Verify, then subscribe to the **messages** field.
5. Send "hi" from your own phone. Noah should introduce himself. Then send
   "bread". He should list what is listed, with a link.

Without `NOWWW_ALLOW_EXTERNAL_AI=true` and Vertex he uses keyword search, as
on the website. With them he reasons, and only the words typed are sent to
the model, never the number.

Control Room works on WhatsApp too, for customers who link their number
from `/help/verify`. It needs the `control_room_new_request` template
approved in Meta for responder alerts; see `docs/CONTROL_ROOM.md`, "On
WhatsApp".

Not built, on purpose: order status by WhatsApp and ordering in the chat.
Both need proof of who holds a number, because South African numbers are
recycled. See decision 5 in `docs/DIRECTIVE_DECISIONS.md`.
