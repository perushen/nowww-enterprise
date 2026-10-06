# Owner to-do: what only you can do

Updated from main and the pilot reliability changes on 5 October 2026.
The code side and account setup are separate. Everything here
needs your accounts, your money or your judgement. In order of what blocks
the first real order soonest.

Last updated: 2026-10-05. Source and automated checks do not certify live operations.

## 1. Get the code live

- [x] The post-merge audit fixes landed in main as PR #23 (`c53a27b`).
- [ ] Review the pilot reliability changes, including the new
      `20261005_whatsapp_inbox` migration. Apply the additive migration to the
      target database before deploying code that uses the inbox. Never reset
      the production database. Verify the correct Vercel project's deployed commit.
- [ ] After the deploy, open https://nowww.co.za, sign in, and ask Noah one
      thing. Functions now run in Cape Town (`cpt1`); this has not been
      checked on a production deploy.
- [ ] Quick checks after the deploy, each a minute:
      - a pilot-proposal store's products show "Pilot proposal · ordering
        unavailable" in Noah's basket, with no Add button;
      - a store owner who signs in (email link or password) lands on
        `/merchant`, sees "Your payouts", "Confirm your prices" (proposal
        stores) and "Turn on alerts";
      - a General on `/driver` sees "Turn on alerts", and the screen stays on
        while online (Chrome on Android, Safari 16.4+ on iPhone).

## 2. Settings in Vercel (Project → Settings → Environment Variables)

Payments: nothing can be bought without these.
- [ ] `PAYMENT_PROVIDER=paystack`
- [ ] `PAYSTACK_SECRET_KEY` (test key first, see `docs/PAYSTACK_SETUP.md`)
- [ ] In the Paystack dashboard, set the webhook URL to
      `https://nowww.co.za/api/webhooks/paystack`, send a test event, then
      verify `paystackWebhookProven` and its receipt timestamp in health.
      `PAYSTACK_WEBHOOK_CONFIGURED=true` asserts configuration only; it does
      not prove delivery. Repeat provider verification after switching modes.
- [ ] When moving to live keys: `PAYSTACK_LIVE_ENABLED=true`
- [ ] Only after Paystack enables Transfers on your account:
      `PAYSTACK_TRANSFERS_ENABLED=true` (until then, pay stores by hand)

Site:
- [ ] `NEXT_PUBLIC_APP_URL=https://nowww.co.za` (otherwise Paystack returns
      customers to a per-deployment address where they are not signed in)
- [ ] `NOAH_QUOTE_SECRET`: a random string of at least 32 characters
- [ ] `ADMIN_EMAILS`: the operators' emails, comma-separated
- [ ] Make sure `ENTERPRISE_DEMO` is **not** set in Production
- [ ] `CRON_SECRET`: a random string

Delivery:
- [ ] `NEXT_PUBLIC_MAPBOX_TOKEN` (needed to price any delivery or ride)
- [ ] `NOWWW_LIVE_TRANSPORT=true` once you accept the pilot area and fares
- [ ] `NOWWW_DISPATCH_MAX_SECONDS=2700`: a ready order is auto-cancelled and
      refunded if no General takes it in this time. The default is 10
      minutes, which is tight with three Generals. 45 minutes is suggested.

Notifications when a page is closed:
- [ ] `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.
      Run `npx tsx scripts/generate-vapid-keys.mts` on your computer and
      paste the three lines it prints. (Not `npx web-push`: its private key
      is in a format the server cannot read.) Keep the private key secret.

Noah on WhatsApp:
- [ ] `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` (any long random
      string you choose), `WHATSAPP_PHONE_NUMBER_ID`,
      `WHATSAPP_ACCESS_TOKEN` (a System User token with
      `whatsapp_business_messaging`), `NEXT_PUBLIC_WHATSAPP_NUMBER` (digits
      only, for the "Open WhatsApp" link)
- [ ] In Meta (WhatsApp → Configuration): webhook URL
      `https://nowww.co.za/api/webhooks/whatsapp`, the same verify token,
      and subscribe to the **messages** field
- [ ] Send "hi" to the number from your own phone: Noah introduces himself.
      Then "bobotie for 6", then "make it for 10".
- No message templates are needed for the pilot. Order updates are not
  sent on WhatsApp (pilot decision); customers get them on the website.

Then **redeploy** so the new values are used.

## 3. Choose and verify the scheduler

- [ ] Follow `docs/PILOT.md`: configure external GET jobs for
      `/api/cron/recovery` and `/api/cron/push` every five minutes, using
      `Authorization: Bearer <CRON_SECRET>`.
- [ ] If using WhatsApp, add `/api/cron/whatsapp` and follow
      `docs/WHATSAPP_SETUP.md` before activation.
- [ ] Verify actual recent recovery/push/WhatsApp scheduler heartbeats. A
      configured CRON_SECRET, empty queue or green skipped workflow is insufficient.

If you deliberately choose GitHub Actions instead, set repository secrets
`NOWWW_APP_URL=https://nowww.co.za` and `NOWWW_CRON_SECRET` to the application
secret, then repository variable `NOWWW_GITHUB_SCHEDULER_ENABLED=true`.
Check the current minutes budget first. A manual run validates the setup;
missing secrets fail it. Leave the variable unset for an external scheduler.

## 4. Supabase

- [ ] Apply migration 005 if it is not applied yet
- [ ] Email sign-up with Supabase switched on has not been tested end to end:
      sign up once yourself before the store owner does

## 5. Your first store (pilot proposal → live)

Store ids: `vendor_freshstop_umkomaas`, `vendor_kfc_umkomaas`,
`vendor_copper_chimney_umkomaas`, `vendor_engen_allys_umkomaas`.

1. [ ] The owner signs up at `/onboard/customer`. **Not** `/onboard/merchant`,
       which would make a second store.
2. [ ] Link them:
       `npx tsx --env-file=.env scripts/wire-pilot-accounts.mts --vendor <store id> --merchant <their email>`
3. [ ] The owner signs in and opens `/merchant`. They:
       - upload their documents (CIPC, ID, bank);
       - save the pickup point;
       - confirm their prices ("Confirm your prices" list: untick any that
         is wrong and fix it with Edit);
       - tap "Turn on alerts".
4. [ ] Stand at the shop door, then:
       `npx tsx --env-file=.env scripts/wire-pilot-accounts.mts --vendor <store id> --confirm-pickup`
5. [ ] In `/admin/approvals`, press "Check readiness to go live" on the store,
       type its name, and press **Switch live**.

## 6. Your Generals (drivers)

- [ ] Each signs up at `/onboard/driver` and uploads documents
- [ ] Approve each in `/admin/approvals`
- [ ] On their phone: open `/driver`, tap "Turn on alerts", go online, keep
      the screen on and the phone charging. Add the site to the home screen
      on iPhone (needed for notifications on iOS 16.4+).

## 7. Before the first customer

- [ ] One low-value live order end to end: order → pay → store accepts →
      General delivers with the code → refund it if you like. This is the
      only check that proves real money moves correctly.

## Decided and built (2026-10-04)

You approved these; each is on the branch with a test that fails without it.
- A customer can't cancel a store order once the store is preparing it or a
  General has taken it; "Contact support" instead. Operators still can.
- Operators: **Cancel & refund** (with a written reason) on every stuck list
  in `/admin/operations`, including orders stuck after pickup.
- Test-mode payments (Paystack test key, demo, test quotes) never count as
  owed to stores or Generals and earn no rewards.
- A store adding liquor, cannabis or pharmacy goes back to Approvals.
- A General releasing a job: the order gets a fresh dispatch window and is
  offered again at once (it used to be auto-cancelled).
- Payments that land after a cancellation are refunded (Stripe; Paystack
  with credit applied).
- Two simultaneous payouts can't pay the same balance twice.
- A double tap on "apply credit" can't give a discount nobody paid for.

Before going live, once: if rewards were ever switched on
(`NOWWW_REWARDS_ENABLED=true`) on the production database, ask Claude to run
the one-off check for orders the old credit bug left with a discount and no
reservation. If rewards were never on, there is nothing to check.

## Still waiting on your decision

Not built; tell Claude yes or no to each.

1. **Paystack fees.** The books record the full charge; Paystack pays out
   net of its fee, so the platform absorbs the fee and reconciliation
   drifts by it. Record the fee?
2. **Accept races a location update.** If a General's location update lands
   at the instant they press Accept, Accept can fail with a misleading
   message. Fixing it means changing the claim rule; approve?
3. **Collection orders the customer forgets to confirm.** A collection
   order completes only when the customer taps "I have collected my order".
   If they forget, it stays at "ready" and the store's money never becomes
   payable. Let the store mark it handed over (with the customer's code), or
   auto-complete after a set time?
4. **Account deletion in the app.** Required by the App Store and Google
   Play before submission. It removes or anonymises a person's data; approve
   the approach (anonymise, keep order records for tax)?
5. **WhatsApp memory.** Noah keeps a customer's last WhatsApp message
   (at most 300 characters) for 30 minutes so a follow-up like "make it
   for 10" works; the next message replaces it. A daily sweep that clears
   it after 30 minutes would keep even less. Add it?
6. **Operator reassign / force-complete.** Cancel & refund is built;
   reassigning a job to a named General, or completing an order without the
   handover code, are not. Needed?

## Known, not blocking the pilot
- `/tech-brief` is public (no sign-in), marked temporary in the code. It
  holds no keys or secrets; lock or remove it when you no longer need it.
- Operator pages admit only addresses in `ADMIN_EMAILS`; an account with the
  ADMIN role that is not listed there is turned away. Keep the list current.
- Noah's product match is keyword-based: "rice" can match a cooked meal
  ("Dhal & rice"), and a list summary can name one store when items come
  from two. Wording, not money: nothing is ordered without the customer
  reviewing the basket.
- "I need help now" is read as "unsafe", not "emergency", so Noah's reply
  gives 10111 and 112 but not 10177 (ambulance); words like "hurt" or
  "ambulance" get all three. Say if every safety reply should list 10177.

## Mobile app (after the pilot, unless you want it sooner)

In order:
1. [ ] Create an Expo account, `eas login`, then `eas init` in `mobile/`.
       Paste the project id and owner into `mobile/app.config.ts`.
2. [ ] Add EAS environment variables `EXPO_PUBLIC_SUPABASE_URL` and
       `EXPO_PUBLIC_SUPABASE_ANON_KEY` for preview and production.
3. [ ] Firebase Android app for `co.za.nowww.app`, upload its
       `google-services.json` as the EAS file variable `GOOGLE_SERVICES_JSON`.
4. [ ] Apple Developer Program (a company needs a D-U-N-S number) and a
       Google Play Console account.
5. [ ] `eas build --profile preview` and install on real phones.
6. [ ] Store listings: privacy policy URL, data safety, screenshots,
       background-location declaration (Play), demo logins for reviewers.
