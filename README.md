# nowww

NOWWW is a South African commerce and mobility platform. Noah helps shoppers turn a request into a basket they can review. Customers, merchants, delivery partners and operators have separate workspaces for the rest of the journey.

[Product website](https://nowww.co.za) · [Architecture](docs/ARCHITECTURE.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## What’s in this repository

| Path | Responsibility |
| --- | --- |
| `app/` and `components/` | Next.js web experience, role portals and HTTP endpoints |
| `mobile/` | Expo Router application for Android and iOS |
| `lib/` | Catalogue, checkout, identity, routing and fulfilment logic |
| `prisma/` | PostgreSQL schema and versioned migrations |
| `tests/` and `scripts/` | Isolated tests, database verification and browser fixtures |

The source includes integrations and controlled rehearsal paths. A feature in Git is not necessarily enabled for real orders, payments, rides or handset distribution.

## Quick start

Use the Node version in [`.nvmrc`](.nvmrc) and npm. For the database-backed path below, install PostgreSQL server tools and use a local database only.

```bash
npm ci
npm --prefix mobile ci
npm test
npm run typecheck
npm run typecheck:mobile
```

To run the web app with a disposable database on Linux or macOS:

```bash
cp .env.example .env   # only if you do not already have a local .env
npm run db:local       # prints the local DATABASE_URL export
# Apply the printed DATABASE_URL in this shell; do not use a hosted database.
npx prisma migrate deploy
npm run dev
```

Open [localhost:3000](http://localhost:3000). Use [`.env.example`](.env.example) and [the mobile template](mobile/.env.example) as reference, not as a place for real credentials. Keep payments, external AI, messaging and live transport disabled for local development. For mobile development, use `npm run mobile` with a reachable development API. Verify the target before signing in; Expo or simulator success does not prove a store build.

## Verification

| Command | What it checks |
| --- | --- |
| `npm run ci` | Web and mobile typechecks, lint, isolated tests and the web build |
| `npm run verify:all` | Local PostgreSQL migrations, transactions, lifecycle and permissions |
| `npm run verify:pilot:browser` | Web journeys in Chromium with synthetic API responses |
| `npm run verify:native:ride:browser` | Native ride components in a browser harness, not physical-device behavior |

Browser checks require Chromium and the relevant local app or bundler. Read the script’s local prerequisites before running it. Use synthetic data; do not run development tests against the live site.

## License

This repository does not currently declare a repository-wide open-source license. Public visibility is not a license grant. Existing notices for third-party or separately licensed material remain applicable.
