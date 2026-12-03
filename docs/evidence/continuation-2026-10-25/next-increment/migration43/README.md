# Final migration 43 and restoration drill

The earlier 42-migration drill remains in `../migration/`. Independent QA then identified a deployment overlap risk: an older confirmation binary sharing the advisory lock would not know to inspect the new recovery tables. Migration `20261025_transport_recovery_resolution_guard` closes that path at the database boundary.

The `transport_recovery_booking_fence` trigger checks every new `trip_` booking identity, regardless of service type, and identity-changing booking updates. It acquires the same original-reference advisory lock as confirmation and operator resolution and rejects the matching owner's closed recovery request or recorded decision. Existing lifecycle/payment updates retain their behavior. The guard must remain during application rollback.

Fresh source verification, 2026-10-25:

- Confirmed database names 35/36 absent; created only local disposable `nowww_web_20261035` and `nowww_web_20261036` on loopback PostgreSQL17.
- Applied all 43 canonical migrations to database35 from empty. Applied42→43 successfully to existing synthetic database32 separately.
- Seeded one synthetic owner-bound fence/audit transaction. `pg_dump` custom format preserved ACLs and omitted ownership; `pg_restore --no-owner --exit-on-error` restored into database36.
- All43 migration checksums match source. Actual application customer recovery returns the original definitive resolution only for its owner; actual confirmation fence rejects reuse.
- Five direct audit/request mutation attempts fail. Allthree guards are enabled after restoration; both private recovery tables retain RLS with no browser-role grants.
- Direct legacy-style booking inserts for RIDE, DELIVERY and GROCERY are all rejected by the restored database guard. This verifies the guard does not depend on current application code or a claimed transport service type.
- Structured results and source hashes: `restore-verification.json`; exact executed verification code: `restore-verifier-source.txt`; successful CLI logs: `fresh-migrations.log`, `restore.log` (empty means successful restore).
- Both disposable databases35/36 and the dump were removed after verification. No provider calls, remote database changes or production data were involved.

Independent contention and identity-change scenarios are separately recorded in `../recovery-qa/`. This local drill is not evidence of hosted backup scheduling, production role restoration, PITR, RPO/RTO or signed-in device acceptance. Do not drop recovery decisions, fences or the Booking guard during rollback. Restoring a backup predating decisions requires write quiescence and explicit reconciliation of newer confirmations/decisions.
