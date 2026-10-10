# Merchant pickup and final catalogue verification


## 10 October 2026 — merchant pickup / final catalogue work package

Implemented, independently source-reviewed, hosted validation NOT TESTED. Delivery quotations, confirmations and new/reused payment checkout require the reviewed, unchanged merchant pickup pin. Compatible Vendor/User row locks protect merchant profile changes, re-onboarding, ownership transfer and pickup confirmation. Ownership transfer clears verification. Final order creation now validates products and prices under lock for legacy/no-cart and untracked baskets; null stock remains untracked rather than fabricated. Shared CommerceError preserves existing imports. No schema, SQL or visual changes.

Local validation: 78 focused commerce/provider/profile tests passed with no failures/skips; strict scoped TypeScript and ESLint passed. Independent reviewer ran 80 focused commerce/profile/provider/demo tests and 78 policy/migration tests. Four guarded actual-PostgreSQL tests cover routing rejection, legacy checkout/collection, observed pickup-lock races and untracked product changes/rollback; execution awaits exact-source CI.

The preceding policy/demo CI [38041362533](https://github.com/perushen/nowww-enterprise/actions/runs/38041362533), source `1ccacb3a6558a864eeaa2007040e0c4ecea1c816`, was NOT a full pass: PostgreSQL 78/78 and mobile passed, but web 1,550/1,551 passed with one Node 22 ESM eval import compatibility failure; build was skipped. The test now uses a real temporary .mts child matching the runner loading path, retaining clean/drift exit status and empty-stderr checks. Original failure was reproduced on Node 22.23.3; fixed focused policy/migration tests 78/78 passed there, and Node 24 policy tests 32/32 passed. No runtime policy/workflow/SQL change was required.

Known boundary: previously issued provider links can outlive a later pickup change. New/reused link handoff revalidates, Stripe initialization-race sessions are expired, and Paystack keeps its durable attempt for reconciliation while withholding the URL. Already-authoritative settlement must still be recorded and operationally fulfilled/cancelled/refunded; no automatic retroactive Paystack expiry is claimed. Trading hours/service-zone controls and routine stock/pack UI remain separate gaps.

No production merge/deployment, hosted mutation, real provider call, customer message, charge or onboarding occurred. NO-GO remains: hosted roles/schema/integrations, actual catalogue/staff, sandbox financial proof, physical delivery, recovery, operations and security gates are unproven. TRL 6 / TRL 7 are not certified.

Exact-source full CI: pending publication and execution. This is engineering evidence, not a hosted journey or TRL demonstration.
