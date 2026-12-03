# NOWWW Christmas pilot release ledger

**Target:** 25 December 2026 (SAST), invitation-only, FreshStop Umkomaas.  
**Decision as at 3 December 2026: NO GO for live passenger rides or paid commerce today.** This status is an evidence snapshot, not a decision to cancel the target.

## Candidate provenance

- Production audit baseline: `64a6b2a90730f3a5b2e793431e72513b3d752ea0` on Vercel. The Android package from `c662e18` is separately signed and archived; it is not the combined candidate.
- Review changes: [Android pilot packaging #72](https://github.com/perushen/nowww-enterprise/pull/72), [iOS header #76](https://github.com/perushen/nowww-enterprise/pull/76), [preflight #77](https://github.com/perushen/nowww-enterprise/pull/77), [Android evidence #78](https://github.com/perushen/nowww-enterprise/pull/78), [native ride pickup #79](https://github.com/perushen/nowww-enterprise/pull/79), [Noah #80](https://github.com/perushen/nowww-enterprise/pull/80). The integration commit inherits the Android evidence candidate and composes all review commits without changing main.
- Focused local checks: 19 pilot/merchant, 28 meal-planning, 7 native pickup handler and 9 Android evidence checks. These are different suites; they do not constitute a combined production journey. The Android rerun for the older candidate was still in progress at the snapshot; no third run was started.

| Gate | State | Evidence or next action |
|---|---|---|
| Production connectivity | Verified for reads | Production database and public catalogue responded. This does not establish staffed journeys. |
| FreshStop owner, stock and pickup | Blocked | Public catalogue read: both visible listings were proposals. Do not activate. Named operator still needs to verify merchant agreement, approved checklist, a checked sellable shelf, and the shop-door pickup pin. |
| Paystack paid checkout | Blocked | Production reported test mode and no signed webhook receipt. Authorized payments owner verifies provider approval and callback; only then rehearse and reconcile one approved transaction. Do not set an override to imply receipt evidence. |
| Worker cadence | Blocked | Recovery and push preflight checks failed; WhatsApp recovery worker also unproven. Operator verifies the relevant scheduler points to the production domain and proves two consecutive heartbeats; alerting and manual pause stay in place. Do not export credentials. |
| WhatsApp | Blocked for live pilot | Configured and an older inbound receipt exists; current reply plus recovery is not proven. Keep web Noah as the default. |
| Native builds | Unverified for combined candidate | The prior iOS simulator build launched and header position was checked. Build and test this integrated SHA separately. Device smoke and TestFlight/Android installation must use the exact candidate, not a different archived binary. |
| E-hailing eligibility | Unverified | Obtain applicable platform/operator, vehicle and driver clearance and insurance before any live passenger ride; keep real dispatch off until then. |
| Paid order and ride rehearsal | Untested | Capture redacted references, role-by-role state, provider receipts, exception recovery and sign-off for the exact release candidate. |

## Go / Limited Go / No Go

- **Go:** approved merchant and Generals, lawful ride operation, verified payment and worker recovery, completed staffed rehearsal, named ops coverage, tested distribution and rollback.
- **Limited Go:** independently cleared and rehearsed channels only; document owner approval and explicit exclusions. If rides are not cleared, disable passenger booking and dispatch.
- **No Go:** payment, recovery, merchant, safety or other critical evidence missing. Keep paid operations disabled. An invitation-only label does not waive licensing or payment requirements.

Run read-only checks with the documented preflight commands. Keep private identifiers, documents, contact details and session tokens out of this file. Do not mark an approval, real transaction, handset test or TRL milestone verified without its own evidence.
