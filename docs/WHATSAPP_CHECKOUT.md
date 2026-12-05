# WhatsApp merchant checkout

Customers use the same commerce catalogue, quote signature, price/eligibility checks and provider checkout helpers as the website. Website review links remain an optional read-only handoff. Branding and homepage copy are unchanged.

1. Sign in at https://nowww.co.za/whatsapp and generate a ten-minute LINK code. Send it to Noah. A matching account phone number alone grants no checkout privileges.
2. Ask Noah for products or a shopping/meal plan. Reply BASKET for numbered choices. Search results start at zero; a plan carries its quantities. ADD 1, SET 1 TO 3 and REMOVE 1 edit the draft.
3. CHECKOUT selects one merchant/category. Choose COLLECTION or DELIVERY. For delivery, share a pin or type an address, then CONFIRM ADDRESS. Location/address data goes to geocoding and checkout, never the discovery model.
4. Noah shows current item prices, delivery fee, full total and test-mode label. A signed quote expires in ten minutes. CONFIRM ORDER creates one deterministic order, rechecking price, availability and account ownership. A generic yes without a current quote does nothing.
5. Noah sends an HTTPS provider-hosted payment link. PAY retries the same saved order through the existing idempotent payment helpers. Card data is never requested in WhatsApp. CANCEL before order confirmation discards the draft; after confirmation, Orders owns cancellation/refunds.
6. Only verified provider settlement can mark an order paid. PAYMENT STATUS reads that backend result; typing PAID is not proof. A confirmed result releases the chat checkout for another order.

## Receipts and recovery

A separate durable WhatsAppInbox row is saved before the payment link. AWAITING_PAYMENT rows never block customer messages. Verified provider webhooks schedule recovery; the existing five-minute authenticated worker recovers a paid receipt if scheduling fails. Payment callbacks are not undone by messaging failure.

The receipt uses the existing leased queue, saved reply parts and bounded send retries. Identity and paid status are rechecked before every receipt send. Saved checkout replies are also bound to the linked account, so a delayed payment link or address quote cannot be sent after unlinking or account re-binding. Inactive checkout addresses and signed quotes are removed after 24 hours. Unlinked/rebound accounts, cancelled/refunded payments and expired customer-initiated 24-hour windows are suppressed, with phone/payload data cleared. One outbox row per order prevents duplicate webhook activation; provider/API delivery ambiguity can still result in a repeated WhatsApp message, never another order or charge. Outside the window, the customer checks Orders or sends PAYMENT STATUS; no unapproved template is sent.

Receipt wording distinguishes test settlement from real payment and labels the order total rather than assuming card amount equals the total after reward credit. Production sending still requires a working Meta token and sender. Preview merchants and unconfirmed prices remain unable to transact. A successful software test is not evidence of merchant approval or a live card charge.

## Verification

Unit tests exercise the real signed quote/confirmation logic: account binding, quantities, current prices, expiry, provider unavailability, retry ownership, delivery address confirmation and false PAID claims. PostgreSQL tests exercise the actual JSON receipt lookup, deduplication, dormant/ready states, send ownership and expiry cleanup. Integration files run serially against the shared disposable database; simultaneous worker/transaction tests still exercise concurrency within each scenario.

Pilot rehearsal: link a customer account, select products from an approved non-preview merchant with confirmed prices, confirm a collection quote, complete a provider test checkout, verify one PAID order and its WhatsApp receipt, retry the provider webhook, unlink and verify no subsequent receipt leaks. A business sender and stable token must be configured before public rollout.
