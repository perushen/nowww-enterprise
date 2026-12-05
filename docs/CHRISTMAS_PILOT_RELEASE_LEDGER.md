# NOWWW Christmas pilot release ledger

**Demo-ready deadline:** 25 December 2026 (SAST), ahead of the FreshStop Umkomaas owner meeting in the first week of January 2027. This is not a live launch date.  
**Decision as at 3 December 2026: NO GO for live passenger rides or paid commerce today.** This status is an evidence snapshot, not a decision to cancel the target.

## January owner meeting scope

Show a labelled synthetic FreshStop shopping journey and role handoffs. FreshStop remains inactive. Real merchant agreement, on-site checks, live payments and passenger rides are post-meeting go/no-go items, not conditions for an internal demo. The owner meeting is not a promise of a pilot.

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
| WhatsApp | Blocked for live pilot | Production’s read-only Meta lookup reports the intended number as PENDING in live mode. The old webhook receipt is not handset proof. Confirm registration and subscription, then run a controlled reply check. Web Noah remains the fallback. |
| Native builds | Unverified for combined candidate | The prior iOS simulator build launched and header position was checked. Build and test this integrated SHA separately. Device smoke and TestFlight/Android installation must use the exact candidate, not a different archived binary. |
| E-hailing eligibility | Unverified | Obtain applicable platform/operator, vehicle and driver clearance and insurance before any live passenger ride; keep real dispatch off until then. |
| Paid order and ride rehearsal | Untested | Capture redacted references, role-by-role state, provider receipts, exception recovery and sign-off for the exact release candidate. |

## Go / Limited Go / No Go

- **Go:** approved merchant and Generals, lawful ride operation, verified payment and worker recovery, completed staffed rehearsal, named ops coverage, tested distribution and rollback.
- **Limited Go:** independently cleared and rehearsed channels only; document owner approval and explicit exclusions. If rides are not cleared, disable passenger booking and dispatch.
- **No Go:** payment, recovery, merchant, safety or other critical evidence missing. Keep paid operations disabled. An invitation-only label does not waive licensing or payment requirements.

Run read-only checks with the documented preflight commands. Keep private identifiers, documents, contact details and session tokens out of this file. Do not mark an approval, real transaction, handset test or TRL milestone verified without its own evidence.

Wallet roll-out: [Apple Pay and Google Pay account and device checks](WALLET_PAYMENTS.md). The existing hosted Paystack checkout remains in place; account settings and physical-phone evidence are unverified.

## Dependency checks, 5 December 2026 (SAST)

The public npm advisory scan ran against the exact QA lockfile, also present at the current production SHA `063639b`. It reported 20 critical dependency entries in the complete graph and 7 with dev-only dependencies omitted. Many entries are parent packages counted through transitive advisories. The critical advisory sources were the Next.js runtime and the shared `cross-spawn` dependency. ESLint-only paths are development scope; `cross-spawn` was also resolved through non-dev Vercel/Prisma chains, so treating every occurrence as dev-only would be incorrect. The critical advisory for `cross-spawn` is Windows-specific; static dependency membership does not prove production reachability. [Next.js security advisories](https://github.com/vercel/next.js/security/advisories) · [cross-spawn advisory](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)

QA candidate: Next.js and its matching ESLint config pinned to 16.4.6; `cross-spawn` pinned to 7.1.2 within all three locked parent ranges. Generated the updated lockfile using npm, with no force update. The candidate passed clean installation and ordinary process-start smoke. The local registry rescans showed 0 critical entries in both scopes; the complete graph still reported 16 high and the production-dependency graph still reported 13 high. Do not generalize these results to the live deployment or mobile packages. Review remaining high advisories for actual runtime use before any production promotion. No exploit or reproduction tests, permission change, real transaction, or production release.

### High-severity follow-up

On 5 December, the exact QA baseline still reported 13 high and zero critical entries with development dependencies omitted (16 high across all dependencies). Aligned Prisma CLI/client/adapter on stable 7.10.1 and updated the Vercel functions package to 3.12.1; pinned the affected transitives to compatible patched release lines. Rebuilt the lock with npm without forcing a bulk upgrade. The candidate report had **zero high or critical entries** across the complete graph and **zero entries of any severity** with development dependencies omitted. Seven moderate entries remain in the complete graph. This is a point-in-time dependency scan, not proof of deployed exposure. No production change, real credentials or exploit reproduction.
