# NOWWW TRL 7 evidence register

Engineering candidate: [`58c2705c5c30a460b2e449a36577d5e5dd2abed5`](https://github.com/perushen/nowww-enterprise/commit/58c2705c5c30a460b2e449a36577d5e5dd2abed5); [CI 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) completed successfully at **2026-10-09 09:53:08 UTC**. Actions tested synthetic PR merge `39fdf92ea7f12bcffb6eb94868f835751e6435d5` against base `a29c07e0329371ffe7b92a36780cc0a9fb4ba196`. This is source verification, not a production merge, deployment, provider transaction or TRL certification. The document commit records this tested candidate. Structured results: [CI evidence summary](docs/evidence/20261009-ci-summary.json).

Current reviewed runtime source: `58c2705c5c30a460b2e449a36577d5e5dd2abed5`; [CI run 37913705286](https://github.com/perushen/nowww-enterprise/actions/runs/37913705286) passed web, actual disposable PostgreSQL and mobile checks. These are engineering results, not deployed/provider/merchant/delivery or TRL proof.
Assessment: 9 October 2026. **TRL 7 DEMONSTRATED: NOT DEMONSTRATED.** No real-world pilot transactions are asserted. NO-GO launch verdict is separate from this demonstration register.

Repository records must contain only redacted evidence references, not private customer data, documents, card details, tokens, full addresses or secrets. Store original evidence in access-controlled storage under agreed retention. Hash integrity cannot prove an operator assertion true; an independent reviewer checks the originals.

| ID | Required representative evidence | Current state | Capture and reviewer |
| --- | --- | --- | --- |
| TRL7-01 | Exact deployed approved SHA, environment, release/rollback record | BLOCKED | SRE release record + independent auditor |
| TRL7-02 | Merchant agreement, approved catalogue, prices/stock/hours/zone and dietary source provenance | BLOCKED | Merchant authorised sign-off + marketplace reviewer |
| TRL7-03 | Real consenting customer shopping intent/Noah plan/approved cart/address | NOT TESTED | Redacted session capture, cart version and quote reference + QA |
| TRL7-04 | Explicitly authorised live provider payment with matching mode/amount/currency/order and signed event | BLOCKED | Provider/order/receipt references, timestamp and masked finance export + payment reviewer |
| TRL7-05 | Merchant receipt/accept/prepare/ready using ordinary staffed portal | NOT TESTED | Actor-role audit and timestamped operational observation + pilot lead |
| TRL7-06 | Actual driver assignment/acceptance/collection/physical delivery and handover proof | NOT TESTED | Redacted owned-job events/OTP verification outcome + logistics reviewer |
| TRL7-07 | Customer received updates, delivery confirmation and support availability | NOT TESTED | Consented device observation/delivery receipts and staffed support case + QA |
| TRL7-08 | Provider transaction, order, ledger, fee/credit and settlement reconcile | NOT TESTED | Independent integer-cent comparison and daily signed reconciliation + finance |
| TRL7-09 | Real or safely controlled operational exceptions and recovery | NOT TESTED | Decline/rejection/driver absence/delivery failure/refund procedure; no manufactured live charges + independent auditor |
| TRL7-10 | Monitoring, worker cadence, alerts, recovery/restore in operational environment | NOT TESTED | Correlated alert/case/heartbeat and approved drill + SRE reviewer |
| TRL7-11 | Measured volume, completion/latency/error rates and merchant/customer feedback | NOT TESTED | Defined denominator/window, consented feedback, actual measurements + pilot analyst |
| TRL7-12 | Independent evidence review and explicit demonstration verdict | NOT TESTED | Reviewer identity/date/scope/limitations and discrepancies, founder acknowledgement |

## Minimum evidence record

For each item record evidence ID, UTC and South African local timestamp, exact SHA/environment, actor role (opaque references), scenario/expected vs actual result, cart/order/provider reference, relevant amount in ZAR cents, source artifact path/access classification/hash, synthetic/sandbox/live classification, reviewer and unresolved exception. Use `docs/DEMO_EVIDENCE_TEMPLATE.json` for full Section 17, or the new `docs/DEMO_WEB_PILOT_TEMPLATE.json` for an explicitly approved `first-merchant-web` profile (one merchant, typed English web, all six excluded capabilities disclosed). Both are blank unverified templates. Use a private per-scenario manifest and `npm run demo:acceptance`; repository references alone do not prove complete acceptance.

A real commercial canary requires explicit approval for live financial commitment and actual merchant/customer/driver participation. Do not simulate a live receipt, treat proposal inventory as real, send unsolicited customer messages or retain unnecessary personal data. Sandbox completion supports TRL 6 relevant-environment evidence, not TRL 7 live-payment demonstration.

The baseline includes engineering CI and a founder-reported sign-in only (NOWWW_TRL_EVIDENCE_BASELINE.md). None fills the real-world rows above. Complete mandatory core web delivery first; if WhatsApp/voice/research are explicitly deferred, record the signed scope and do not claim the full Noah signature. A formal TRL rating should state the assessment framework and demonstration context; this register does not silently assign a level from a website.
