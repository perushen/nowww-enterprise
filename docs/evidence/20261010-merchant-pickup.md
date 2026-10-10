# Merchant pickup and final catalogue verification


## 10 October 2026 — merchant pickup / final catalogue work package

Implemented, independently source-reviewed, hosted validation NOT TESTED. Delivery quotations, confirmations and new/reused payment checkout require the reviewed, unchanged merchant pickup pin. Compatible Vendor/User row locks protect merchant profile changes, re-onboarding, ownership transfer and pickup confirmation. Ownership transfer clears verification. Final order creation now validates products and prices under lock for legacy/no-cart and untracked baskets; null stock remains untracked rather than fabricated. Shared CommerceError preserves existing imports. No schema, SQL or visual changes.

Local validation: 78 focused commerce/provider/profile tests passed with no failures/skips; strict scoped TypeScript and ESLint passed. Independent reviewer ran 80 focused commerce/profile/provider/demo tests and 78 policy/migration tests. Four guarded actual-PostgreSQL tests cover routing rejection, legacy checkout/collection, observed pickup-lock races and untracked product changes/rollback; execution awaits exact-source CI.

The preceding policy/demo CI [38041362533](https://github.com/perushen/nowww-enterprise/actions/runs/38041362533), source `1ccacb3a6558a864eeaa2007040e0c4ecea1c816`, was NOT a full pass: PostgreSQL 78/78 and mobile passed, but web 1,550/1,551 passed with one Node 22 ESM eval import compatibility failure; build was skipped. The test now uses a real temporary .mts child matching the runner loading path, retaining clean/drift exit status and empty-stderr checks. Original failure was reproduced on Node 22.23.3; fixed focused policy/migration tests 78/78 passed there, and Node 24 policy tests 32/32 passed. No runtime policy/workflow/SQL change was required.

Known boundary: previously issued provider links can outlive a later pickup change. New/reused link handoff revalidates, Stripe initialization-race sessions are expired, and Paystack keeps its durable attempt for reconciliation while withholding the URL. Already-authoritative settlement must still be recorded and operationally fulfilled/cancelled/refunded; no automatic retroactive Paystack expiry is claimed. Trading hours/service-zone controls and routine stock/pack UI remain separate gaps.

No production merge/deployment, hosted mutation, real provider call, customer message, charge or onboarding occurred. NO-GO remains: hosted roles/schema/integrations, actual catalogue/staff, sandbox financial proof, physical delivery, recovery, operations and security gates are unproven. TRL 6 / TRL 7 are not certified.

Exact-source full CI: pending publication and execution. This is engineering evidence, not a hosted journey or TRL demonstration.


### Exact-source CI result: b1565a0 / run38042017448

CI tested merge `8c9baf13a2397a1f328a64c2cbf691b85b5b1b00`, with parents main `a29c07e0329371ffe7b92a36780cc0a9fb4ba196` and source `b1565a0af40645d0a91e44b73267b104e776a2ab`. Merge/source tree equality: `c5a74678c58d2991925fb6f936979c9961a7c801`. Full result FAILURE: web typecheck/lint passed, 1,562/1,564 unit tests passed, two failed and none skipped; build skipped. Failures were older proposal-store checkout and regulated merchant re-review fixture seams. Repair and fresh exact-source CI are required; successful database/mobile jobs do not establish full CI success.

Actual database results: 82/82 PostgreSQL tests, zero failures/skips, including all four new merchant tests and seven policy tests. Additional suites107+42+32+22+14=217 passed. Fresh35 and33→35 upgrade/schema agreement passed. Mobile typecheck and18/18 Expo Web screen probes passed. These counts overlap focused checks and are not summed with them.

Separate mobile install audit reported34 vulnerabilities:11 moderate,22 high,1 critical. The root web lock's9 high/4 moderate assessment does not cover mobile. Advisory reachability and remediation remain unverified; no repository-wide security clearance or native pilot approval follows from passing mobile screen probes. Hosted operations, financial proof, physical delivery and TRL remain unverified.


### Repaired candidate full CI — 10 October 2026

[CI38042454302](https://github.com/perushen/nowww-enterprise/actions/runs/38042454302) passed source `6096e2556f8fec0c54913d43ef94d07fe5058b46`, completed 2026-10-10T09:47:31Z. Exact checkout merge `6215154b2579c9262715aca8d6ab09681a22a87d` parents main `a29c07e0329371ffe7b92a36780cc0a9fb4ba196` and source6096 share tree `38a48bb67fbda592ff6095fcd82e8a970744e40f`. All three job logs independently retrieved. Web1,565/1,565 unit tests, zero fail/skip; typecheck/build passed; lint0 errors/3 existing warnings. PostgreSQL82/82 zero fail/skip,217 additional checks,35 fresh/33→35 upgrade/schema agreement. Mobile typecheck and18/18 Expo Web screen probes passed.

The two older fixture failures were repaired without relaxing runtime guards: explicit synthetic reviewed merchant/pin and reciprocal lock seams, response checks for every regulated re-review case, independent saved state, and a new unverified delivery refusal. Root and Node22 targeted checks8/8; strict scoped checks passed. This supersedes pending/failed CI for the repaired source, while retaining failures for audit history.

Code verification is not hosted or operational proof. The approved visual identity remains unchanged. Isolated Preview configuration, actual catalogue, hosted provider/delivery/refund/recovery, ordinary merchant controls and security/operations assessment remain required. No video has been recorded and no TRL certification or release approval is claimed.
