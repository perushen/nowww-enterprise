# NOWWW Christmas pilot release ledger

**Demo-ready deadline:** 25 December 2026 (SAST), ahead of the FreshStop Umkomaas owner meeting in the first week of January 2027. This is not a live launch date.  
**Decision as at 3 December 2026: NO GO for live passenger rides or paid commerce today.** This status is an evidence snapshot, not a decision to cancel the target.

## January owner meeting scope

Show a labelled synthetic FreshStop shopping journey and role handoffs. FreshStop remains inactive. Real merchant agreement, on-site checks, live payments and passenger rides are post-meeting go/no-go items, not conditions for an internal demo. The owner meeting is not a promise of a pilot.

## Candidate provenance

Checkpoint: **3 December 2026, 23:00 SAST (21:00 UTC)**. All sample orders, role handoffs and road quotes used for demo verification are synthetic unless a subsequent entry explicitly proves otherwise.

| Surface | Owner | State | Commit, environment and evidence | Next action |
|---|---|---|---|---|
| Web deployment | Release lead | Verified for read-only smoke | `063639b70fdfc1d61e6867e4b53685c72630d1d8`, Vercel production, both NOWWW domains. Homepage and health returned HTTP 200, database up, WhatsApp fallback still paused. | Keep live-service gates unchanged. Prior production rollback target: `9293da0`. |
| Noah shopping brief | Concierge | Verified in CI, deployed | [PR #88](https://github.com/perushen/nowww-enterprise/pull/88), head `2c12560`, [CI 47189066278](https://github.com/perushen/nowww-enterprise/actions/runs/47189066278). The 33-person curry fixture retains a corrected R900 cap and rejects a R1,100 basket. | Exercise a verified merchant catalogue only after owner approval; no real basket or charge inferred from the test. |
| Linked demo handoff | QA | Verified on earlier synthetic browser candidate; current-main verification pending | [CI 47189362973](https://github.com/perushen/nowww-enterprise/actions/runs/47189362973), `2ae7646`: FreshStop browse-only, then a separate seeded delivery with one ID through Customer, Merchant and General. [Evidence](https://github.com/perushen/nowww-enterprise/actions/runs/47189362973/artifacts/15768357213). No storefront checkout, provider, or live backend proof. | [PR #89](https://github.com/perushen/nowww-enterprise/pull/89) combined head `d7ae38d` needs actual running checks. Both attempts stopped before allocating runners; do not bypass. |
| Android | Native QA | APK signed; latest emulator proof failed | [Android 47186800859](https://github.com/perushen/nowww-enterprise/actions/runs/47186800859), `5df1a6e`, signed internal APK; home check did not find NOWWW UI, no native crash detected, and it never reached the revised ride check. `bbcdfbc` failed separately at ride labels; archived `c662e18` is an earlier separate pass. | Use the same signed archive for a runtime-only check with [redacted diagnostics #93](https://github.com/perushen/nowww-enterprise/pull/93) when runner and dispatch access are available. Require both themes and physical handset evidence. |
| iOS | Native QA | Release simulator install and launch verified | [iOS 47188830062](https://github.com/perushen/nowww-enterprise/actions/runs/47188830062), `9293da0`, attempt 2. [Artifact 15769411884](https://github.com/perushen/nowww-enterprise/actions/runs/47188830062/artifacts/15769411884) has exact SHA and attempt in its manifest; independent ZIP, app and screenshot checksums match. | Physical iPhone, TestFlight, App Store and signed-in journeys remain unverified. |
| Operations | Release lead | Rehearsal only | [Offline walkthrough](CLIENT_DEMO_OFFLINE.md) is a labelled replay of separate test scenarios, not the merchant's real order or a verified live Ops console. | Owner meeting can demonstrate synthetic workflows. Staffed rehearsal and written go/no-go remain separate. |

Historical audit baseline: `64a6b2a`, before the combined web release in [#81](https://github.com/perushen/nowww-enterprise/pull/81) and repo hygiene [#86](https://github.com/perushen/nowww-enterprise/pull/86). Earlier release and CI runs remain evidence for their exact commits, not substitutes for current channel verification.

| Gate | State | Evidence or next action |
|---|---|---|
| Production connectivity | Verified for reads | Production database and public catalogue responded. This does not establish staffed journeys. |
| FreshStop owner, stock and pickup | Blocked | Public catalogue read: both visible listings were proposals. Do not activate. Named operator still needs to verify merchant agreement, approved checklist, a checked sellable shelf, and the shop-door pickup pin. |
| Paystack paid checkout | Blocked | Production reported test mode and no signed webhook receipt. Authorized payments owner verifies provider approval and callback; only then rehearse and reconcile one approved transaction. Do not set an override to imply receipt evidence. |
| Worker cadence | Blocked | Recovery and push preflight checks failed; WhatsApp recovery worker also unproven. Operator verifies the relevant scheduler points to the production domain and proves two consecutive heartbeats; alerting and manual pause stay in place. Do not export credentials. |
| WhatsApp | Blocked for live pilot | Production’s read-only Meta lookup reports the intended number as PENDING in live mode. The old webhook receipt is not handset proof. Confirm registration and subscription, then run a controlled reply check. Web Noah remains the fallback. |
| Native builds | Unverified for combined candidate | Earlier simulator and emulator builds are evidence only for their respective commits. Use a verified candidate per channel and keep physical handset, TestFlight, and Android distribution proof separate. |
| E-hailing eligibility | Unverified | Obtain applicable platform/operator, vehicle and driver clearance and insurance before any live passenger ride; keep real dispatch off until then. |
| Paid order and ride rehearsal | Untested | Capture redacted references, role-by-role state, provider receipts, exception recovery and sign-off for the exact release candidate. |

## Go / Limited Go / No Go

- **Go:** approved merchant and Generals, lawful ride operation, verified payment and worker recovery, completed staffed rehearsal, named ops coverage, tested distribution and rollback.
- **Limited Go:** independently cleared and rehearsed channels only; document owner approval and explicit exclusions. If rides are not cleared, disable passenger booking and dispatch.
- **No Go:** payment, recovery, merchant, safety or other critical evidence missing. Keep paid operations disabled. An invitation-only label does not waive licensing or payment requirements.

Run read-only checks with the documented preflight commands. Keep private identifiers, documents, contact details and session tokens out of this file. Do not mark an approval, real transaction, handset test or TRL milestone verified without its own evidence.

Wallet roll-out: [Apple Pay and Google Pay account and device checks](WALLET_PAYMENTS.md). The existing hosted Paystack checkout remains in place; account settings and physical-phone evidence are unverified.
