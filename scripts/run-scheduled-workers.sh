#!/usr/bin/env bash
# Called by the explicitly enabled Actions scheduler. Never print credentials.
set -euo pipefail
if [ -z "${APP_URL:-}" ] || [ -z "${CRON_SECRET:-}" ]; then
  echo "::error::NOWWW_APP_URL or NOWWW_CRON_SECRET is missing; no workers ran. Configure both, or disable NOWWW_GITHUB_SCHEDULER_ENABLED and use the documented external scheduler."
  exit 1
fi
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
APP_URL=$(node "$script_dir/worker-origin.mjs") || exit 1
case "$CRON_SECRET" in
  *$'\r'*|*$'\n'*) echo "::error::NOWWW_CRON_SECRET must be a single-line value; no workers ran."; exit 1 ;;
esac
case "${WORKER_CHANNELS:-all}" in
  all) workers=(recovery push whatsapp) ;;
  web) workers=(recovery push); echo "WhatsApp worker excluded by explicit web channel scope." ;;
  *) echo "::error::WORKER_CHANNELS must be all or web; no workers ran."; exit 1 ;;
esac
status=0
output=""
trap 'if [ -n "$output" ]; then rm -f -- "$output"; fi' EXIT
for worker in "${workers[@]}"; do
  output=$(mktemp)
  code=$(curl --proto '=https' --connect-timeout 10 --max-time 190 \
    -s -o "$output" -w '%{http_code}' \
    "$APP_URL/api/cron/$worker" -H "Authorization: Bearer $CRON_SECRET") || code="transport_error"
  echo "$worker status $code"
  # Provider diagnostics can contain customer details; report only status.
  rm -f "$output"
  output=""
  [ "$code" = "200" ] || status=1
done
exit "$status"
