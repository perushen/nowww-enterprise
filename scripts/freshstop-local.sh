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
pg_ctl -D "$tmp/data" -o "-p $port -h 127.0.0.1 -c unix_socket_directories=''" -l "$tmp/log" start
node -e 'const url = new URL(process.env.DATABASE_URL); const db = new (require("pg").Client)({connectionString:new URL("/postgres",url).href}); db.connect().then(()=>db.query("CREATE DATABASE "+url.pathname.slice(1))).finally(()=>db.end())'
DIRECT_URL="$DATABASE_URL" prisma migrate deploy
prisma generate
NOWWW_INTEGRATION_TEST=1 node --import tsx --test tests/integration/freshstop-access-postgres.mts
env -i PATH="$PATH" DATABASE_URL="$DATABASE_URL" NODE_ENV=test ENTERPRISE_DEMO=true \
  ADMIN_REQUIRE_AUTH=true FRESHSTOP_FIXTURE=true NOWWW_PILOT_MERCHANT_SCOPE=all node --import tsx scripts/verify-freshstop-local.mts

# Optional browser pass on this same disposable cluster after the handler suite.
if [[ ${1:-} == --browser ]]; then
  export NEXT_PUBLIC_APP_URL=http://127.0.0.1:3458
  env -i PATH="$PATH" HOME="$HOME" DATABASE_URL="$DATABASE_URL" NEXT_TELEMETRY_DISABLED=1 \
    ENTERPRISE_DEMO=true FRESHSTOP_FIXTURE=true ADMIN_REQUIRE_AUTH=true \
    NEXT_PUBLIC_APP_URL="$NEXT_PUBLIC_APP_URL" next dev --webpack -H 127.0.0.1 -p 3458 >"$tmp/web.log" 2>&1 &
  web=$!
  trap 'kill "$web" 2>/dev/null || true; cleanup' EXIT
  for i in {1..45}; do
    grep -qi 'Ready in' "$tmp/web.log" && break
    kill -0 "$web" || { tail -20 "$tmp/web.log"; exit 1; }
    sleep 1
  done
  grep -qi 'Ready in' "$tmp/web.log"
  node scripts/verify-freshstop-browser.mjs
fi
