#!/usr/bin/env bash
set -euo pipefail
# Run from repository root with PostgreSQL tools on PATH, as a non-root user.
tmp=$(mktemp -d)
port=56589
export DATABASE_URL="postgresql://pilot@127.0.0.1:$port/nowww_freshstop_$$"
export PATH="$PWD/node_modules/.bin:$PATH"
initdb -D "$tmp/data" -U pilot -A trust >/dev/null
cleanup() {
  pg_ctl -D "$tmp/data" -m immediate stop >/dev/null
  node -e 'require("node:fs").rmSync(process.argv[1], {recursive:true})' "$tmp"
}
trap cleanup EXIT
pg_ctl -D "$tmp/data" -o "-p $port -h 127.0.0.1 -k $tmp" -l "$tmp/log" start
node -e 'const url = new URL(process.env.DATABASE_URL); const db = new (require("pg").Client)({connectionString:new URL("/postgres",url).href}); db.connect().then(()=>db.query("CREATE DATABASE "+url.pathname.slice(1))).finally(()=>db.end())'
git show 45412e99143fd57b3c96b69d0ae2136c6276e476:prisma/schema.prisma >"$tmp/base.prisma"
prisma db push --schema "$tmp/base.prisma"
prisma db execute --file prisma/migrations/20261215_freshstop_review/migration.sql
prisma db execute --file prisma/migrations/20261216_freshstop_access/migration.sql
prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
prisma generate
NOWWW_INTEGRATION_TEST=1 node --import tsx --test tests/integration/freshstop-access-postgres.mts
env -i PATH="$PATH" DATABASE_URL="$DATABASE_URL" NODE_ENV=test ENTERPRISE_DEMO=true \
  ADMIN_REQUIRE_AUTH=true FRESHSTOP_FIXTURE=true tsx scripts/verify-freshstop-local.mts
