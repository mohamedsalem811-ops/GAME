#!/usr/bin/env bash
# After a deploy: each public site answers through Caddy, as a visitor would, quickly and
# without a server error. Run on the server by deploy-server.yml.
set -uo pipefail
cd /opt/wasly
env_get() { grep "^$1=" .env | tail -1 | cut -d= -f2- | tr -d "\"'" || true; }
API=$(env_get API_DOMAIN); ADMIN=$(env_get ADMIN_DOMAIN); TRACK=$(env_get TRACK_DOMAIN)

ok=0
check() {
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 20 "$1"); code=${code:-000}
  case "$code" in 000|5*) echo "FAIL $code $1"; ok=1 ;; *) echo "ok   $code $1" ;; esac
}
# $2 is the header line's start, or with $3=exact the whole line.
header() {
  pattern="^$2"; [ "${3:-}" = exact ] && pattern="^$2[[:space:]]*\$"
  if curl -sI --max-time 20 "$1" | tr -d '\r' | grep -qiE "$pattern"; then echo "ok   $2 on $1"; else echo "FAIL no $2 on $1"; ok=1; fi
}

sleep 5
check "https://$API/api/health"
check "https://$ADMIN/login"
check "https://$TRACK/"
check "https://$TRACK/privacy"
check "https://$TRACK/terms?lang=en"
check "https://$TRACK/delete-account"
check "https://$TRACK/t/smoke-test-0000"
check "https://$TRACK/api/track/smoke-test-0000"
check "https://$TRACK/p/smoke-test-0000"
header "https://$ADMIN/login" "strict-transport-security"
header "https://$ADMIN/login" "x-frame-options"
header "https://$TRACK/" "referrer-policy: strict-origin" exact
header "https://$API/api/health" "strict-transport-security"

[ $ok = 0 ] || { docker compose logs --tail 40 admin track; exit 1; }
