#!/usr/bin/env bash
# Called by the explicitly enabled Actions scheduler. Never print credentials.
set -euo pipefail
if [ -z "${APP_URL:-}" ] || [ -z "${CRON_SECRET:-}" ]; then
  echo "::error::NOWWW_APP_URL or NOWWW_CRON_SECRET is missing; no workers ran. Configure both, or disable NOWWW_GITHUB_SCHEDULER_ENABLED and use the documented external scheduler."
  exit 1
fi
case "$APP_URL" in
  https://*) ;;
  *) echo "::error::NOWWW_APP_URL must use HTTPS."; exit 1 ;;
esac
APP_URL="${APP_URL%/}"
status=0
for worker in recovery push whatsapp; do
  output=$(mktemp)
  code=$(curl --proto '=https' --connect-timeout 10 --max-time 190 \
    -sS -o "$output" -w '%{http_code}' \
    "$APP_URL/api/cron/$worker" -H "Authorization: Bearer $CRON_SECRET") || code="transport_error"
  echo "$worker status $code"
  # All three endpoints return operational summaries/diagnostics, not chat data.
  head -c 800 "$output" || true
  echo
  rm -f "$output"
  [ "$code" = "200" ] || status=1
done
exit "$status"
