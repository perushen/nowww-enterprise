# Paid-pilot capability matrix

19 October 2026. Source base `1f83006`; candidate branch `codex/paid-pilot-experience`. Main remains `d83a013`; its merged concierge release is older than the conversational and operations work in open PRs #51/#52. This increment preserves that newer work. The tested candidate commit and source hashes are in the current evidence packet; do not substitute baseline results.

Status vocabulary: VERIFIED is limited to its stated evidence boundary; PARTIAL means implemented coverage has material gaps; BROKEN means a reproduced failing workflow; MISSING means no implementation; UNVERIFIED means no acceptance evidence; EXTERNALLY BLOCKED identifies missing provider/owner/participant access. Local fixture verification is never hosted or physical acceptance.

FreshStop is the founder's intended pilot merchant, not an agreed branch or confirmed availability. Cards, Apple Pay, Google Pay, crypto, rides/deliveries and advertised WhatsApp outcomes remain requested scope. No phased exception or paid release has been approved.

| Workflow / role | Web | WhatsApp | Backend evidence | Dependency | Pilot inclusion / blocker |
| --- | --- | --- | --- | --- | --- |
| Customer account and consent | PARTIAL | PARTIAL: account-issued LINK | Local auth/ownership and LINK tests | Real role accounts, phone sign-in | Requested; external acceptance |
| Merchant discovery / shopper | PARTIAL: both storefronts preserved | PARTIAL: shared catalogue / text | Eligibility, proposal labels, immutable quotes | FreshStop branch agreement, approved prices/stock/photos | Intended FreshStop only; unapproved checkout closed |
| Customer reviewed checkout | PARTIAL: original-reference recovery | PARTIAL: same booking/provider | Provider ownership and replay tests | Approved funds flow / account | Requested; no genuine replacement checkout yet |
| Cards | EXTERNALLY BLOCKED | EXTERNALLY BLOCKED: secure checkout handoff | Existing Stripe/Paystack controlled contracts | Payfast application not started; account permissions unknown | Required; no live acceptance |
| Apple Pay | EXTERNALLY BLOCKED | EXTERNALLY BLOCKED: eligible external browser | No account/device evidence | Provider method/domain activation + iPhone test | Required; no substitute card proof |
| Google Pay | EXTERNALLY BLOCKED | EXTERNALLY BLOCKED: eligible external browser | No account/device evidence | Provider method/domain activation + Android test | Required; no decorative wallet button |
| Crypto | MISSING / EXTERNALLY BLOCKED | MISSING / EXTERNALLY BLOCKED | Unsupported provider cannot take over existing payment | Approved processor/partner API, fees/refunds/ZAR policy | Required; no approved phased exclusion |
| Ride / customer | PARTIAL: signed fare, manual pickup, recovery | PARTIAL: contextual form handoff | Real PostgreSQL lifecycle/claim tests | Approved zone/fares, legal/vehicle/driver facts, real phones | Requested; no physical trip proof |
| Merchant delivery | PARTIAL | PARTIAL: commerce flow / handoff | New coverage checks quote→confirm→offer→claim | Stock, real merchant/General, approved zone/capacity | Requested; no physical handover proof |
| Collection | PARTIAL: merchant verifies code, no dispatch | PARTIAL: shared commerce | Existing real PostgreSQL collection tests | Staff and customer rehearsal | Requested; no assumed delivery exemption elsewhere |
| Own-order tracking / customer | PARTIAL: shared tools | PARTIAL: new native linked-account read | Fresh local web/native same-owner and replay tests | Actual official channel/provider acceptance | Requested; no phone-match privileges |
| Merchant order operations | PARTIAL: scoped fulfilment | MISSING native; dashboard handoff only | Local lifecycle/substitution/rejection tests | Staff permissions, pause/hours/capacity controls | Requested; ordinary-task parity incomplete |
| General execution | PARTIAL: approval, expiry, offers, verification | MISSING native; secure dashboard required | Local claim/OTP/earnings tests | Eligible documents/insurance, phone/GPS/push, compensation | Requested; no paid-out inference |
| Operator supervision | PARTIAL: truthful worker receipts | MISSING native privileged queue/actions | Local audit, health and account-switch tests | Named operator/backup, settings access, approved controls | Requested; no invented operator/finance role split |
| Scheduling / notifications | BROKEN recurring operations/push | Independent WhatsApp heartbeat observed | Current Actions401/token_mismatch; local worker tests | Align existing protected cron bindings; real device | Release blocker; no manual-run cadence claim |
| Voice / multilingual quality | PARTIAL text; voice not accepted | MISSING voice-note execution | Controlled intent fixtures only | Authorized transcription route, speaker/device evaluation | Requested; selector/dictation is not proof |
| Human support / cancellation | PARTIAL: existing scoped reviews | PARTIAL draft stop; native paid support/cancel missing | Local support/cancellation/refund state tests | Staff, terms, context-preserving channel resolution | Requested; no fabricated refund success |

See [payment decision](PAYMENT_PROVIDER_DECISION.md), [channel parity](WHATSAPP_PARITY_REPORT.md), [experience audit](PILOT_EXPERIENCE_AUDIT.md), [evidence register](PILOT_EVIDENCE_REGISTER.md) and [readiness](PILOT_RELEASE_READINESS.md). The older general [capability matrix](CAPABILITY_MATRIX.md) is background evidence, not a replacement paid-pilot decision.
