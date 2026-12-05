#!/usr/bin/env bash
#
# A throwaway PostgreSQL for the database-backed checks.
#
# `npm test` is hermetic and proves the logic is coherent. It cannot prove the
# domain survives PostgreSQL, because the unique indexes, the row-level security
# policies and the transaction isolation the platform relies on only exist
# there. Those checks -- verify:db, verify:rls, verify:lifecycle,
# verify:ratelimit, test:integration -- therefore need a real server, and for a
# long stretch of this build they ran nowhere but CI, which meant a fix took a
# push and a wait to find out whether it worked.
#
# It does not need Docker. Most images that carry the Postgres client also carry
# the server, so this starts a cluster from those binaries directly, on port
# 5433 so it cannot collide with a docker-compose Postgres on 5432.
#
#   scripts/local-postgres.sh start     # prints what to export
#   scripts/local-postgres.sh all       # start, migrate, run every db-backed check
#   scripts/local-postgres.sh status
#   scripts/local-postgres.sh reset     # drop and recreate the databases
#   scripts/local-postgres.sh stop
#
# The cluster is trust-auth on loopback only and holds nothing but fabricated
# fixtures, so there is no credential here worth protecting. Do not point
# anything at it that you would not throw away.

set -euo pipefail

PORT="${NOWWW_PG_PORT:-5433}"
PGDATA_DIR="${NOWWW_PGDATA:-/var/lib/postgresql/nowww-local}"
DB_USER="nowww"
DB_PASS="nowww_local_only"
MAIN_DB="nowww_ci"
RLS_DB="nowww_rls"

find_bin() {
  if command -v pg_ctl >/dev/null 2>&1; then
    dirname "$(command -v pg_ctl)"
    return
  fi
  # Newest version wins; -V sorts 9 after 16 without it.
  local newest
  newest=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)
  if [ -z "$newest" ]; then
    echo "No PostgreSQL server binaries found. Install postgresql, or use docker compose up -d postgres." >&2
    exit 1
  fi
  echo "$newest"
}

BIN="$(find_bin)"

# The server refuses to run as root, so as root everything goes through the
# postgres account. As anyone else, we are already that somebody.
if [ "$(id -u)" = "0" ]; then
  if ! getent passwd postgres >/dev/null; then
    echo "Running as root and there is no postgres account to drop to. Create one, or run this as an ordinary user." >&2
    exit 1
  fi
  as_pg() { su postgres -s /bin/bash -c "$1"; }
  OWNER="postgres"
else
  as_pg() { bash -c "$1"; }
  OWNER="$(id -un)"
fi

psql_super() { as_pg "$BIN/psql -h 127.0.0.1 -p $PORT -U postgres -v ON_ERROR_STOP=1 $*"; }

url_for() { echo "postgresql://$DB_USER:$DB_PASS@127.0.0.1:$PORT/$1"; }

running() { as_pg "$BIN/pg_ctl -D '$PGDATA_DIR' status" >/dev/null 2>&1; }

ensure_cluster() {
  if [ ! -f "$PGDATA_DIR/PG_VERSION" ]; then
    mkdir -p "$PGDATA_DIR"
    chown "$OWNER" "$PGDATA_DIR"
    chmod 700 "$PGDATA_DIR"
    echo "Creating a cluster in $PGDATA_DIR"
    as_pg "$BIN/initdb -D '$PGDATA_DIR' -A trust -U postgres" >/dev/null
  fi
}

ensure_running() {
  running && return 0
  as_pg "$BIN/pg_ctl -D '$PGDATA_DIR' -l '$PGDATA_DIR/server.log' -o '-p $PORT -c listen_addresses=127.0.0.1' -w start" >/dev/null
}

ensure_databases() {
  # `create role` and `create database` have no IF NOT EXISTS, so ask first.
  local have_role
  have_role=$(psql_super "-tAc \"select 1 from pg_roles where rolname = '$DB_USER'\"" | tr -d '[:space:]')
  if [ "$have_role" != "1" ]; then
    # Superuser because verify:rls creates schemas and functions, sets role, and
    # applies the Supabase files, which a plain owner cannot do.
    psql_super "-c \"create role $DB_USER login superuser password '$DB_PASS'\"" >/dev/null
  fi
  for db in "$MAIN_DB" "$RLS_DB"; do
    local have_db
    have_db=$(psql_super "-tAc \"select 1 from pg_database where datname = '$db'\"" | tr -d '[:space:]')
    if [ "$have_db" != "1" ]; then
      psql_super "-c \"create database $db owner $DB_USER\"" >/dev/null
    fi
  done
}

case "${1:-start}" in
  start)
    ensure_cluster
    ensure_running
    ensure_databases
    cat <<EOF
PostgreSQL is up on 127.0.0.1:$PORT ($PGDATA_DIR).

Export these, then run the database-backed checks:

  export DATABASE_URL="$(url_for "$MAIN_DB")"
  export ALLOW_MOCK_DATA=true
  export NOWWW_INTEGRATION_TEST=1

  npx prisma migrate deploy
  npm run verify:db
  npm run verify:lifecycle
  npm run verify:onboarding
  npm run verify:ratelimit
  npm run test:integration

verify:rls drops and recreates schemas, so give it its own database:

  DATABASE_URL="$(url_for "$RLS_DB")" npm run verify:rls

Or run all of it: scripts/local-postgres.sh all
EOF
    ;;
  all)
    ensure_cluster
    ensure_running
    ensure_databases
    # Exactly what the CI database job runs, in the same order, with the same
    # environment. If this is green and CI is red, the difference is CI's, not
    # a check that was never run here.
    export ALLOW_MOCK_DATA=true
    export NOWWW_INTEGRATION_TEST=1
    export NOWWW_DRIVER_KEEP_RATE="${NOWWW_DRIVER_KEEP_RATE:-0.8}"
    export DATABASE_URL="$(url_for "$MAIN_DB")"
    echo "== prisma migrate deploy"
    npx prisma migrate deploy
    echo "== prisma migrate diff (schema and migrations must agree)"
    npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
    echo "== test:integration"
    npm run --silent test:integration
    echo "== verify:db"
    npm run --silent verify:db
    echo "== verify:lifecycle"
    npm run --silent verify:lifecycle
    echo "== verify:onboarding"
    npm run --silent verify:onboarding
    echo "== verify:ratelimit"
    npm run --silent verify:ratelimit
    echo "== verify:rls"
    DATABASE_URL="$(url_for "$RLS_DB")" npm run --silent verify:rls
    echo
    echo "Every database-backed check passed against PostgreSQL on 127.0.0.1:$PORT."
    ;;
  stop)
    running || { echo "Not running."; exit 0; }
    as_pg "$BIN/pg_ctl -D '$PGDATA_DIR' -m fast -w stop" >/dev/null
    echo "Stopped."
    ;;
  status)
    if running; then
      echo "Running on 127.0.0.1:$PORT ($PGDATA_DIR)"
    else
      echo "Not running ($PGDATA_DIR)"
      exit 1
    fi
    ;;
  reset)
    ensure_cluster
    ensure_running
    for db in "$MAIN_DB" "$RLS_DB"; do
      psql_super "-c \"drop database if exists $db\"" >/dev/null
    done
    ensure_databases
    echo "Dropped and recreated $MAIN_DB and $RLS_DB. Migrations need applying again."
    ;;
  url)
    url_for "${2:-$MAIN_DB}"
    ;;
  *)
    echo "usage: scripts/local-postgres.sh [start|all|stop|status|reset|url [db]]" >&2
    exit 2
    ;;
esac
