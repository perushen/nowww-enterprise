#!/usr/bin/env bash
# Called by the explicitly enabled Actions scheduler. Never print credentials.
set -euo pipefail
if [ -z "${APP_URL:-}" ] || [ -z "${CRON_SECRET:-}" ]; then
  echo "::error::NOWWW_APP_URL or NOWWW_CRON_SECRET is missing; no workers ran. Configure both, or set NOWWW_GITHUB_SCHEDULER_ENABLED=false and use the documented external scheduler."
  exit 1
fi
case "$APP_URL" in
  https://*) ;;
  *) echo "::error::NOWWW_APP_URL must use HTTPS."; exit 1 ;;
esac
APP_URL="${APP_URL%/}"
# An operator may restore notification workers without running commerce
# recovery, which can retry refunds/transfers. Validate the complete selection
# before the first request; a typo must not cause a partially selected run.
read -r -a workers <<< "${NOWWW_SCHEDULED_WORKERS:-operations push}"
if [ "${#workers[@]}" -eq 0 ]; then
  echo "::error::No scheduled workers selected; no workers ran."
  exit 1
fi
for worker in "${workers[@]}"; do
  case "$worker" in
    operations|recovery|push|whatsapp) ;;
    *) echo "::error::Unknown scheduled worker; no workers ran."; exit 1 ;;
  esac
done
status=0
for worker in "${workers[@]}"; do
  output=$(mktemp)
  code=$(curl --proto '=https' --connect-timeout 10 --max-time 190 \
    -sS -o "$output" -w '%{http_code}' \
    "$APP_URL/api/cron/$worker" -H "Authorization: Bearer $CRON_SECRET") || code="transport_error"
  echo "$worker status $code"
  if [ "${GITHUB_ACTIONS:-}" = "true" ]; then
    echo "::notice title=Scheduled worker::$worker status $code"
    if [ "$code" = "401" ]; then
      node "$(dirname "$0")/report-scheduler-response.mjs" "$output"
    fi
  fi
  # Keep HTTP evidence without copying upstream error text, credentials or
  # user data into a scheduler's logs. Diagnose failures in protected Ops.
  rm -f "$output"
  [ "$code" = "200" ] || status=1
done
exit "$status"
