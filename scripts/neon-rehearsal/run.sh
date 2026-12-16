#!/usr/bin/env bash
set -euo pipefail
# Supply only the dedicated direct URL via stdin. Keep provider, auth, and
# production credentials out of the test process.
if [[ -n "${VERCEL_ENV:-}" || "${NODE_ENV:-}" == production ]]; then
  echo "Run only from a private test shell" >&2
  exit 1
fi
env -i PATH="$PATH" NODE_EXTRA_CA_CERTS="${NODE_EXTRA_CA_CERTS:-}" NODE_USE_SYSTEM_CA="${NODE_USE_SYSTEM_CA:-}" HTTPS_PROXY="${HTTPS_PROXY:-}" \
  NODE_ENV=test ENTERPRISE_DEMO=true FRESHSTOP_FIXTURE=true ADMIN_REQUIRE_AUTH=true \
  FRESHSTOP_NEON_TEST=br-snowy-rice-aqkkebpb bash -c '
    IFS= read -rs DATABASE_URL || exit 1
    export DATABASE_URL
    exec node --import tsx scripts/neon-rehearsal/run.mjs "$@"
  ' rehearsal "$@"
