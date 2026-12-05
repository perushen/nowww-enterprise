# Migration baseline

Established and repaired 8 September 2026 against the configured Neon database
(`neondb` on `ep-round-dust-aiq31x0k.c-4.us-east-1.aws.neon.tech`).

## Starting position (measured, read-only)

```
npx prisma migrate status
npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script
```

| Question | Result |
|---|---|
| Did the live database match `prisma/schema.prisma`? | **Yes.** The diff was empty. |
| Was the migration history complete? | **No.** Only `20260906_transport_lifecycle` was recorded; `_prisma_migrations` held one row. |
| Would replaying the recorded history reproduce the live schema? | **No.** |

## The defect

The live database was correct; the *history* was not. `0_init` was written before
several changes that later reached the database through `prisma db push`, and
those changes were never written back into a migration. Comparing
`prisma/migrations/0_init/migration.sql` against `prisma/schema.prisma`:

| Missing from `0_init` | Consequence on a clean database |
|---|---|
| `ServiceType` values `LIQUOR`, `CANNABIS`, `FASHION`, `BEAUTY` | Category marketplaces cannot be written |
| `BookingStatus` value `ARRIVED` | The driver arrival stage cannot be recorded |
| `Booking.paymentProvider`, `otpCode`, `otpVerified` | Payment provenance and handover codes are lost |
| `Booking.ozowTransactionId`, `ozowReference` and their unique indexes | Prisma client and database disagree |
| The entire `Notification` table, its index and its foreign key | Every notification write fails at runtime |

## What was applied

Eight additive, idempotent migrations were applied with the owner's explicit
approval, using `prisma db execute` (never `migrate deploy`, which would have
tried to replay `0_init`).

| Migration | Purpose | Effect on the live database |
|---|---|---|
| `20260908_baseline_repair` | Adds the missing enum values, `Booking` columns, unique indexes and the `Notification` table, all guarded by `IF NOT EXISTS` | **No-op** — the schema already had them |
| `20260908_actor_approval` | Adds `ApprovalStatus`, and `approvalStatus` / `approvalNote` / `approvalUpdatedAt` / `approvedById` plus indexes on `Vendor` and `Driver` | Applied |
| `20260908_payment_events` | Adds `PaymentEventStatus` and the `PaymentEvent` table with a unique `providerEventId` | Applied |
| `20260908_order_lines_ledger` | Adds `Booking.totalCents` (backfilled from the float), the `OrderLine` table, and the `LedgerEntry` table with a unique `reference` | Applied |
| `20260908_booking_events` | Adds `ActorType` and the append-only `BookingEvent` table | Applied |
| `20260909_dispatch_offers` | Adds `OfferStatus`, the `DispatchOffer` table, and `Booking.dispatchOpenedAt` / `dispatchWave` / `paidAt` (backfilled) | Applied |
| `20260909_push_devices` | Adds `DevicePlatform`, `DeliveryChannel`, `DeliveryStatus`, and the `PushDevice` and `NotificationDelivery` tables | Applied |
| `20260909_support_cases` | Adds `SupportCategory`, `SupportSeverity`, `SupportStatus`, and the `SupportCase` and `SupportMessage` tables | Applied |

The hand-written `20260908_actor_approval` and `20260908_payment_events` SQL was
checked against Prisma's own `migrate diff` output before each was run; they
matched statement for statement.

Existing rows fell to the `SUBMITTED` default. That is the fail-closed position
and it is deliberate: **every existing merchant and driver must now be approved
at `/admin/approvals` before it can trade or be dispatched.** At the time of the
change the database held 0 vendors and 6 drivers, all of them e2e/smoke/pilot
test artefacts with no reported location, so nothing real was interrupted.

Each was then recorded with `prisma migrate resolve --applied`, along with
`0_init`. That command writes only to `_prisma_migrations`.

## Verified state

```
npx prisma migrate status
  10 migrations found in prisma/migrations
  Database schema is up to date!

npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script
  -- This is an empty migration.
```

`prisma migrate deploy` is now usable against this database.

## Still outstanding

1. **Execution proof on a clean database.** The full sequence
   `0_init -> 20260906_transport_lifecycle -> 20260908_baseline_repair ->
   20260908_actor_approval -> 20260908_payment_events ->
   20260908_order_lines_ledger -> 20260908_booking_events ->
   20260909_dispatch_offers -> 20260909_push_devices -> 20260909_support_cases`
   has not been replayed from empty and diffed against
   `schema.prisma`. There is no local PostgreSQL on this machine (`psql` absent)
   and the Docker daemon is not running. The owner is installing PostgreSQL; run
   the replay against it and record the result here before treating this as a
   release gate.
2. **`SHADOW_DATABASE_URL` currently equals `DATABASE_URL`** in the local `.env`.
   Prisma treats the shadow database as disposable and resets it during
   `migrate dev`, so running that command today would destroy the live database.
   Nothing in the repository reads the variable, so the risk is latent rather
   than active. `npm run env:check` and `/api/health` now both report it and the
   check fails. Unset it, or repoint it at the new local PostgreSQL.

## Notes from applying these

- `20260908_order_lines_ledger` backfills `Booking.totalCents` with
  `ROUND(total * 100)`, the same rule the application already used when
  talking to the payment provider. All 33 existing bookings were backfilled
  with zero drift against the legacy float.
- `prisma migrate resolve` failed once with a transient connection error to
  Neon and succeeded on retry. The DDL had already been applied; only the
  history row was missing. Check `migrate status` after any resolve rather
  than assuming it recorded.

- `20260909_dispatch_offers` backfills `Booking.paidAt` from `createdAt` for
  orders already settled. That is the closest honest proxy available; nothing
  more precise was recorded at the time, and the merchant clock needs something
  to measure from.

- `20260909_support_cases` was first written with a database default on
  `SupportCase.updatedAt`. Prisma manages `@updatedAt` from the client and the
  datamodel declares no default, so the parity check reported it as drift
  straight away. The default was dropped from both the database and the
  migration file. This is exactly what the check after every apply is for.

## Rules that still hold

- Do not run `prisma migrate reset`, `db push --accept-data-loss`, or
  `migrate dev` against the live database.
- Do not re-run `20260906_transport_lifecycle`; it is already applied.
- Keep every future migration additive and idempotent until the clean-database
  replay above is passing in CI.

## Applied 22 September 2026, through the migration workflow

Production's `/api/health` reported that the `OpsHeartbeat` table could not be
read. `migrate status` (run #7) listed seven pending migrations; each was read
first and is additive only. Applied by the owner with `mode=deploy` (run #9,
20:26 UTC):

    20260921_driver_vehicle_identity
    20260921_onboarding_documents
    20260921_payouts
    20260922_payout_in_flight_key
    20260922_payout_recipients
    20260923_ops_heartbeat
    20260924_whatsapp_thread

Result, from the run's own log: all seven applied, `migrate status` reports
"30 migrations found … Database schema is up to date!", and `migrate diff`
against `schema.prisma` reports "No difference detected."

`20260921_rate_limit_counter` had been applied separately between 21 and 22
September; it was recorded as `ok` before this run.

Why it mattered beyond the sweep: the deployed code already selected the new
`Driver` vehicle columns, and the same `OpsHeartbeat` table holds the Paystack
webhook receipt and the email sign-in receipt, so neither of those blockers
could have cleared however correctly the provider side was configured.

Run #8 before it failed at "Decide whether to apply" with an empty
confirmation. Nothing was applied by that run; the guard did what it is for.
