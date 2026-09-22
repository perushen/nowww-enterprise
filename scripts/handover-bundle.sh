#!/usr/bin/env bash
# Assemble the handover bundle.
#
# A script rather than a one-off, because the bundle is only useful if it can
# be regenerated when the state it describes has moved on. Everything it puts
# in is either a file in the repository or a fact measured at run time; nothing
# is written from memory.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
OUT="${1:-$ROOT/nowww-handover.zip}"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
B="$STAGE/nowww-handover"
mkdir -p "$B"/{docs,state}

echo "Collecting documents..."
cp docs/HANDOVER_MASTER_PROMPT.md "$B/START_HERE.md"
for d in PILOT MOBILE_BUILD DNS CUSTOMER_LOGIN SOCIAL_SIGN_IN PAYSTACK_SETUP \
         SSO_SETUP OPS TECH_BRIEF PLATFORM_TECHNICAL_DOCUMENT MILESTONES; do
  [ -f "docs/$d.md" ] && cp "docs/$d.md" "$B/docs/" || echo "  (no docs/$d.md)"
done
cp AGENTS.md "$B/docs/AGENTS.md" 2>/dev/null || true
[ -f .env.example ] && cp .env.example "$B/docs/env.example.txt"

echo "Recording repository state..."
{
  echo "# Repository state at handover"
  echo
  echo "Generated: $(date -u '+%Y-%m-%d %H:%M UTC')"
  echo
  echo "## Branch"
  echo '```'
  echo "branch:   $(git rev-parse --abbrev-ref HEAD)"
  echo "head:     $(git rev-parse HEAD)"
  echo "main:     $(git rev-parse origin/main 2>/dev/null || echo 'unknown')"
  echo '```'
  echo
  # Unmerged work when there is any; otherwise the history that just landed.
  # An empty "commits ahead" is accurate and useless -- a successor reading it
  # learns nothing about what they have inherited.
  if [ -n "$(git log --oneline origin/main..HEAD 2>/dev/null)" ]; then
    echo "## Commits ahead of main (not yet merged)"
    echo '```'
    git log --oneline origin/main..HEAD
    echo '```'
    echo
    echo "## Files changed against main"
    echo '```'
    git diff --stat origin/main..HEAD 2>/dev/null | tail -40 || true
    echo '```'
  else
    echo "## Nothing unmerged. Most recent work on this branch:"
    echo '```'
    git log --oneline -20 2>/dev/null || echo "(no history)"
    echo '```'
  fi
  echo
  echo "## Uncommitted changes at bundle time"
  echo '```'
  git status --porcelain | head -40 || true
  echo '```'
} > "$B/state/REPOSITORY.md"

echo "Measuring the live deployment..."
{
  echo "# Live deployment at handover"
  echo
  echo "Generated: $(date -u '+%Y-%m-%d %H:%M UTC')"
  echo
  echo "Measured against https://nowww.co.za, not asserted."
  echo
  echo '## /api/health'
  echo '```json'
  curl -s -m 30 https://nowww.co.za/api/health 2>/dev/null | python3 -m json.tool 2>/dev/null \
    || echo '(the deployment could not be reached when this bundle was made)'
  echo '```'
  echo
  echo '## DNS'
  echo '```'
  for t in NS A MX TXT; do
    printf '%-4s ' "$t"
    curl -s -m 15 -H 'accept: application/dns-json' \
      "https://dns.google/resolve?name=nowww.co.za&type=$t" 2>/dev/null \
      | python3 -c 'import sys,json;d=json.load(sys.stdin);print(", ".join(x["data"] for x in (d.get("Answer") or [])) or "(none)")' 2>/dev/null \
      || echo "(query failed)"
  done
  echo '```'
} > "$B/state/DEPLOYMENT.md"

echo "Recording verification results..."
{
  echo "# Verification at handover"
  echo
  echo "Generated: $(date -u '+%Y-%m-%d %H:%M UTC')"
  echo
  echo "Run these yourself. A number here that you cannot reproduce is the"
  echo "most interesting thing in the repository."
  echo
  echo '## Tests'
  echo '```'
  npm test 2>&1 | grep -E '^# (tests|pass|fail|skipped)' || echo '(test run failed)'
  echo '```'
  echo
  echo '## Lint'
  echo '```'
  npm run lint 2>&1 | tail -3 || true
  echo '```'
  echo
  echo '## Mobile screens'
  echo 'Needs `npx expo start --web --port 8081 --clear` running, then:'
  echo '```'
  echo 'cd mobile && npm run smoke:screens     # 16/16 expected'
  echo '```'
} > "$B/state/VERIFICATION.md"

echo "Packing..."
rm -f "$OUT"
( cd "$STAGE" && zip -qr "$OUT" nowww-handover )
echo "Wrote $OUT ($(du -h "$OUT" | cut -f1))"
