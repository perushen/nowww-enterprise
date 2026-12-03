# Noah on WhatsApp — pilot activation and recovery

Updated 5 October 2026. This channel already exists. The shopping pilot is
discovery/meal assistance and a website checkout handoff. It does not accept
shopping orders/payments in chat or send shopping order-status notifications.
Control Room is a separate guarded flow; follow its own approved setup.

## Before activation

1. Review CI and deploy the reviewed commit to a test environment first.
2. Apply the additive `20261005_whatsapp_inbox` migration using the existing
   migration workflow/process. It creates a new table; it changes no existing
   commerce rows. Do not reset a production database or edit an applied migration.
3. Establish the Meta app, WhatsApp Business Account (WABA), registered number,
   account eligibility and supported API version in the owner's dashboards.
   Confirm the supported coexistence/migration path before using an existing
   business number; do not deregister it to experiment.
4. Configure the scheduler and secrets below. Enter secret values directly in
   the provider/hosting dashboards, never in chat, source or screenshots.

## Vercel configuration (phone-friendly checklist)

Open Vercel → the project **serving nowww.co.za** → Settings → Environment
Variables. Confirm domain ownership rather than assuming the duplicate project
is the live one. Set values for the intended environment and redeploy after changes.

| Name | Where the value comes from | Secret? |
| --- | --- | --- |
| WHATSAPP_APP_SECRET | Meta app settings → Basic → App secret | Yes |
| WHATSAPP_VERIFY_TOKEN | A long random value you choose, repeated in Meta's webhook configuration | Yes |
| WHATSAPP_PHONE_NUMBER_ID | WhatsApp → API setup → registered phone-number ID | Server configuration |
| WHATSAPP_ACCESS_TOKEN | An appropriately authorised System User token; a temporary test token is insufficient for ongoing operation | Yes |
| WHATSAPP_BUSINESS_ACCOUNT_ID | Optional WABA ID, to restrict incoming routing as well as the required phone-number ID | Server configuration |
| WHATSAPP_API_VERSION | Optional supported Graph version such as the existing v21.0 pin; confirm current support before choosing | No |
| NEXT_PUBLIC_WHATSAPP_NUMBER | Public business number: country code and digits, without a plus | No |
| NEXT_PUBLIC_APP_URL | https://nowww.co.za for production | No |
| CRON_SECRET | Same server-only value used by the chosen scheduler | Yes |

The access token needs appropriate app/business assets and messaging permission,
including `whatsapp_business_messaging`. Follow current Meta guidance for token
provisioning, verification, billing and permitted use; do not assume a token is
permanent or an account is approved because it can send a dashboard test.

Noah uses existing keyword search without external AI. To use reasoning, verify
the existing Vertex configuration and `NOWWW_ALLOW_EXTERNAL_AI=true`; that
switch permits sending the customer's typed words/catalogue to the model.
No account/phone identifier is added to the model prompt.

## Meta webhook and recovery scheduler

In Meta → WhatsApp → Configuration:

1. Callback: `https://nowww.co.za/api/webhooks/whatsapp`.
2. Verify token: match `WHATSAPP_VERIFY_TOKEN` exactly.
3. Verify the challenge and subscribe to the `messages` field.
4. Test only with authorised recipients who initiate the conversation.

For reactivation, an authorized operator must confirm the exact app on the
exact WABA subscription and the intended phone number's registration state in
Meta WhatsApp Manager. The protected read-only endpoint
`/api/cron/whatsapp/diagnostic` checks token and phone resource access; a passing
check does not prove registered delivery, the `messages` subscription, or
outbound messaging. Keep the public chat pause in place until the intended
environment passes the authorized handset test below. An internal demo must not
activate production commerce or send old queued receipts as a connectivity test.

The signature is verified against the raw request. Incoming entries must carry
the configured phone-number ID; the optional WABA ID is also checked. Another
number subscribed to the same app is ignored and does not create a receipt.

Add an external scheduler job every five minutes:

| Setting | Value |
| --- | --- |
| URL | https://nowww.co.za/api/cron/whatsapp |
| Method | GET |
| Header name | Authorization |
| Header value | Bearer followed by one space and the private CRON_SECRET |

Keep the existing recovery and push jobs. Leave the GitHub scheduler disabled
when an external scheduler owns the calls. If deliberately choosing Actions,
set `NOWWW_APP_URL`, `NOWWW_CRON_SECRET`, and repository variable
`NOWWW_GITHUB_SCHEDULER_ENABLED=true`; verify current plan/minutes limits.
Manual dispatch with missing secrets now fails. No new daily Vercel cron is
added: the existing plan already has two backstops.

Check the scheduler's run history returns 200 and advances
`whatsapp.queue.workerLastRanAt` in `/api/health`. This receipt is written only
by the protected scheduled endpoint. An ordinary WhatsApp reply cannot create
that recovery proof. Continue the job when pausing the messaging token so
expired personal payloads are still removed.

## Reliability and its limits

- The complete inbound batch is committed before HTTP 200. Database failure
  returns 503 so Meta can retry; a receipt alone never acknowledges storage.
- A hashed provider-message ID deduplicates deliveries for seven days.
- Database leases and predecessor checks serialize messages in their received
  order for each phone across instances. Separate conversations can proceed.
- A composed reply is saved before sending. Retry resumes at the last confirmed
  part without calling Noah/tools again. Provider delivery is at least once:
  a network failure or process stop after provider acceptance but before the
  saved cursor can repeat a reply part. This is not an exactly-once send claim.
- Anonymous shopping failures may retry up to three compositions. Sends have
  at most five attempts with bounded backoff. Permanent refusals stop retrying.
- An interrupted/failed potentially consequential turn is never automatically
  replayed. Linking, pending tools, Control Room commands/state and uncertain
  actions go to review with a truthful support fallback. It does not say that
  nothing happened when an action might have committed.
- Free-form replies expire against the original inbound timestamp; retries
  cannot extend the service window. The worker sends no replacement template.
- Inbox phone, payload and reply are cleared when a turn ends or expires.
  Only a hashed operational receipt remains until seven-day cleanup. This does
  not change the separate thread/link/Control Room retention policy. Short
  shopping memory is still the existing scope, not permanent preferences.

Monitor `whatsapp.queue`: `pending`, `oldestPendingAgeSeconds`, `failed`,
`reviewRequired`, `workerLastRanAt`, `workerStalled`. The heartbeat becomes
stale after 15 minutes. Investigate a backlog over five minutes or a failed/
reviewed turn; check deployment logs for safe operational reason codes.
Use customer-initiated support to confirm uncertain account/case outcomes;
never edit a failed row back to PENDING to repeat a possible action blindly.
This pilot does not add an operator inbox viewer or automated replay approval.

## Owner acceptance transcript

Record redacted outcomes with date, environment and deployed commit:

1. From an authorised test phone send “hi”: Noah identifies itself and its scope.
2. Send “bread and milk”: prices/products come from eligible NOWWW listings.
3. Send a supported meal request and “make it for 10”: the follow-up uses the
   prior request. Confirm each store has a separate website checkout.
4. Follow the website link. The current handoff opens the shop/agent; it does
   not preload the WhatsApp selection. Choose/review the items on the website.
5. Send a voice note/photo: the honest typed-message fallback appears.
6. Capture the test handset's actual reply, plus the newly advancing
   `whatsapp.customerInboundLastAt` and separately advancing
   `whatsapp.queue.workerLastRanAt` from `/api/health`. The
   `whatsapp.webhookLastAt` receipt can advance on a signed status callback or
   duplicate delivery; it does not show a new message or a Noah reply.
   The customer-inbound receipt is written only after a new message is stored;
   older receipt timestamps are not backfilled as customer evidence.
7. In an isolated test environment inject a provider outage, duplicate webhook,
   worker stop and overlapping workers. Inspect bounded retries and ordering.
   The PostgreSQL integration suite exercises these guarantees without real Meta.
8. Test denied signatures, wrong-number routing and expired-message handling.

Immediate user-initiated replies do not require shopping order templates.
Check current Meta rules for service windows, consent, human escalation, AI
use and permitted goods before activating a real catalogue. Do not assume a
website listing is eligible for WhatsApp commerce. Existing separate OTP and
Control Room templates require their own approval if those features are enabled.

Read-only automated check:

```bash
NOWWW_PILOT_WHATSAPP=true SMOKE_BASE_URL=https://nowww.co.za npm run pilot:preflight
```

Passing still requires actual device/provider tests, merchant consent and an
operator on duty. If Meta setup is incomplete, keep the WhatsApp entry point
unadvertised and launch a narrower website-only canary only when its own gates pass.

## Rollback

Pause channel advertising and outbound token use if necessary; keep the protected
cleanup/recovery job. Revert to the previously verified application commit.
Leave the additive inbox table/migration in place; old code does not use it.
Do not delete paid orders, ledger entries or message/action receipts. Investigate
uncertain effects with the user before enabling a replacement flow. Restoring
the old webhook handler also restores its former durability limitations.

Official references to check at activation:
- https://developers.facebook.com/docs/whatsapp/cloud-api/
- https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks/
- https://business.whatsapp.com/policy
- https://developers.facebook.com/docs/graph-api/changelog/
