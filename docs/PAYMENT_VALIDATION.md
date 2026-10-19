# Payment validation register

19 October 2026. Requested methods remain all four. No authentic replacement-provider sandbox or real-money test occurred. Controlled local provider transports are engineering evidence only.

| Method | Account / method | Authentic sandbox | Supported physical device | Authorized live canary / settlement |
| --- | --- | --- | --- | --- |
|Card|Payfast registered; activation, verification and funds flow unconfirmed|UNVERIFIED|UNVERIFIED|NOT AUTHORIZED / UNVERIFIED|
|Apple Pay|Provider/domain enablement unconfirmed|UNVERIFIED|iPhone/Safari acceptance unverified|NOT AUTHORIZED / UNVERIFIED|
|Google Pay|Provider/domain enablement unconfirmed|UNVERIFIED|Android/Chrome acceptance unverified|NOT AUTHORIZED / UNVERIFIED|
|Crypto|Approved processor/partner API not selected|UNVERIFIED|Same-phone checkout/deep link + supported wallet unverified|NOT AUTHORIZED / UNVERIFIED|

Current candidate controlled tests cover saved Stripe initialization without session ID, legacy Paystack reference retention, owner-specific options, unavailable/unknown/conflicting providers, default switch, malformed browser responses, late old-provider success and exactly-once payment/ledger effects. Web/WhatsApp share provider routing and original resource. Read current frozen-source packet for actual counts; no successful fixture event is labelled an authentic provider callback.

Required provider tests: exact signature/encoding/raw payload and account/environment validation; authoritative expected integer amount/currency/reference; duplicate/out-of-order events; abandoned/failed authentication; timeout/unknown result; delayed legacy success; stock/dispatch failure compensation; partial/refund/reversal reconciliation. Payfast ITN must follow its own current server-validation contract once approved, not another gateway's HMAC rules.

Wallet proof must include actual eligible devices/browser/domain enablement; a card success is insufficient. Crypto proof must include invoice/quote expiry, observed versus confirmed state, under/over/partial payment and unsupported/wrong-network outcomes where supported, ZAR accounting and provider-specific refunds. Never request or store seed phrases, keys, PAN/CVV or chat payment secrets.

Canary plan remains pending account/method facts: use the smallest provider-permitted amount for a genuine reviewed pilot transaction; obtain applicable approval of amount, participant, fees/refund policy and monitoring before charging. Record sanitized references/time/build/mode and settlement, with original private evidence held securely. No token/configuration override may substitute for acceptance.
