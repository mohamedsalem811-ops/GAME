#!/usr/bin/env bash
# Is this server ready for real customers? Runs before every production deploy, which stops on
# any FAIL. WARN lines are worth fixing but don't stop it. Prints no secret values.
#   ./production-check.sh
set -uo pipefail
cd "${WASLY_DIR:-/opt/wasly}"

fails=0
pass() { echo "ok    $*"; }
warn() { echo "WARN  $*"; }
fail() { echo "FAIL  $*"; fails=$((fails + 1)); }
env_get() { grep "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- | tr -d "\"'" || true; }

[ -f .env ] || { echo "FAIL  /opt/wasly/.env is missing"; exit 1; }

# --- Settings
[ "$(env_get WASLY_ENV)" = production ] && pass "WASLY_ENV is production" || fail "WASLY_ENV must be production in .env"
for key in API_DOMAIN ADMIN_DOMAIN TRACK_DOMAIN POSTGRES_PASSWORD JWT_ACCESS_SECRET SUPER_ADMIN_PHONE RESALA_API_KEY RESALA_SENDER; do
  [ -n "$(env_get "$key")" ] && pass "$key is set" || fail "$key is empty in .env"
done
for key in API_DOMAIN ADMIN_DOMAIN TRACK_DOMAIN; do
  case "$(env_get "$key")" in *-test.*|*localhost*) fail "$key is a test address" ;; esac
done
[ "$(env_get RESALA_TEST_MODE)" = true ] && fail "RESALA_TEST_MODE is on: login codes would not be sent"
[ "$(env_get POSTGRES_PASSWORD | wc -c)" -gt 32 ] && pass "Database password is long" || fail "POSTGRES_PASSWORD must be at least 32 characters"
[ "$(env_get JWT_ACCESS_SECRET | wc -c)" -gt 48 ] && pass "Login secret is long" || fail "JWT_ACCESS_SECRET must be at least 48 characters"
perms=$(stat -c %a .env)
case "$perms" in 600|640) pass ".env is private ($perms)" ;; *) fail ".env can be read by others ($perms); run: chmod 600 /opt/wasly/.env" ;; esac
[ -n "$(env_get RCLONE_CONFIG_OFFSITE_TYPE)" ] && pass "Off-site backups are configured" || fail "Off-site backups are not configured (RCLONE_CONFIG_OFFSITE_*)"
[ -n "$(env_get GOOGLE_MAPS_API_KEY)" ] && pass "Google Maps key is set" || warn "GOOGLE_MAPS_API_KEY is empty: maps in the apps may not load"
if [ -n "$(env_get GOOGLE_MAPS_WEB_KEY)" ]; then pass "Google map key for the websites is set"
elif [ -n "$(env_get MAP_TILE_URL)" ]; then pass "Map tile provider is set"
else warn "No web map key: the dashboard and recipient pages use the free test tiles"; fi

# --- Domains point here
ips=" $(hostname -I 2>/dev/null) "
for key in API_DOMAIN ADMIN_DOMAIN TRACK_DOMAIN; do
  domain=$(env_get "$key")
  [ -n "$domain" ] || continue
  addr=$(getent ahostsv4 "$domain" 2>/dev/null | awk 'NR==1 {print $1}')
  if [ -z "$addr" ]; then fail "$domain has no DNS record yet"
  elif [[ "$ips" == *" $addr "* ]]; then pass "$domain points to this server"
  else warn "$domain points to $addr, not to one of this server's own addresses (fine behind a provider's public IP)"
  fi
done

# --- Server
grep -qs '^ENABLED=yes' /etc/ufw/ufw.conf && pass "Firewall is on" || fail "Firewall (ufw) is off"
sshd_conf=$(cat /etc/ssh/sshd_config.d/*.conf 2>/dev/null)
grep -q '^PasswordAuthentication no' <<<"$sshd_conf" && pass "SSH passwords are off" || fail "SSH password logins are on"
grep -q '^PermitRootLogin no' <<<"$sshd_conf" && pass "SSH root login is off" || fail "SSH root login is on"
[ "$(timedatectl show -p Timezone --value 2>/dev/null || cat /etc/timezone 2>/dev/null)" = Africa/Tripoli ] && pass "Time zone is Tripoli" || warn "Time zone is not Africa/Tripoli"
free_gb=$(df -BG --output=avail . | tail -1 | tr -dc 0-9)
[ "${free_gb:-0}" -ge 20 ] && pass "Disk: ${free_gb} GB free" || { [ "${free_gb:-0}" -ge 8 ] && warn "Disk: only ${free_gb} GB free" || fail "Disk: only ${free_gb} GB free"; }
mem_mb=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
[ "${mem_mb:-0}" -ge 3500 ] && pass "Memory: ${mem_mb} MB" || warn "Memory: ${mem_mb} MB; 4 GB or more is advised"

# --- Login codes by SMS: on before the first real user (only the super admin gets one while off)
if sms=$(docker compose exec -T postgres psql -U wasly -d wasly -tAc "select coalesce((select value->>'enabled' from app_settings where key = 'login_sms'), 'true')" 2>/dev/null); then
  [ "$(echo "$sms" | tr -d '[:space:]')" = false ] && fail "Login SMS is off: turn it on in the dashboard (Settings) before real users sign in" || pass "Login SMS is on"
else
  warn "Could not read the login SMS switch (database not running yet?)"
fi

# --- Backups (after the first day)
if [ -f backups/.offsite-ok ]; then
  age=$(( ($(date +%s) - $(date -d "$(cat backups/.offsite-ok)" +%s)) / 3600 ))
  [ "$age" -le 30 ] && pass "Last off-site copy ${age} h ago" || fail "Last off-site copy was ${age} h ago"
else
  warn "No off-site copy yet (the first one runs at 03:30)"
fi
if [ -f backups/.restore-failed ]; then fail "The last restore test failed: see backups/restore-test.log"; fi

echo
if [ "$fails" -gt 0 ]; then echo "$fails problem(s) to fix before going live."; exit 1; fi
echo "Ready."
