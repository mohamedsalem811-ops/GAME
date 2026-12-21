#!/usr/bin/env bash
# One-off named tasks on the server, run by GitHub Actions (server-task.yml) as user wasly.
#   server-task.sh check        read-only: what the server is and what it holds. Prints no secrets.
#   server-task.sh switch       move to the real addresses (api., admin., wasl.com.ly, www); the old -test ones keep working.
#   server-task.sh maps-key     store the Google server key read from stdin (never a command-line argument) in .env.
# Only the tasks named here can run; there is no way to pass other commands.
set -uo pipefail
cd /opt/wasly

env_get() { grep "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- | tr -d "\"'" || true; }
filled() { [ -n "$(env_get "$1")" ] && echo set || echo EMPTY; }
psql_q() { docker compose exec -T postgres psql -U wasly -d wasly -tAc "$1" 2>/dev/null | tr -d '\r'; }

check() {
  echo "== Server"
  echo "hostname: $(hostname)  time zone: $(timedatectl show -p Timezone --value 2>/dev/null || cat /etc/timezone)"
  echo "cpus: $(nproc)  memory: $(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo) MB  disk free: $(df -BG --output=avail . | tail -1 | tr -d ' ')"
  echo "ssh root login rule: $(grep -h '^PermitRootLogin' /etc/ssh/sshd_config.d/*.conf /etc/ssh/sshd_config 2>/dev/null | head -1 || echo 'not set')"
  echo "sudo without password: $(sudo -n true 2>/dev/null && echo yes || echo no)"
  echo
  echo "== .env (values hidden)"
  echo "WASLY_ENV=$(env_get WASLY_ENV)  API_DOMAIN=$(env_get API_DOMAIN)  ADMIN_DOMAIN=$(env_get ADMIN_DOMAIN)  TRACK_DOMAIN=$(env_get TRACK_DOMAIN)"
  sap=$(env_get SUPER_ADMIN_PHONE)
  case "$sap" in 0910000000|+218910000000|'') echo "SUPER_ADMIN_PHONE: placeholder or empty" ;; *) echo "SUPER_ADMIN_PHONE: real number ending ${sap: -3}" ;; esac
  for k in RESALA_API_KEY RESALA_SENDER GOOGLE_MAPS_API_KEY MAP_TILE_URL RCLONE_CONFIG_OFFSITE_TYPE; do echo "$k: $(filled $k)"; done
  echo "RESALA_TEST_MODE: $(env_get RESALA_TEST_MODE)"
  echo ".env permissions: $(stat -c %a .env)"
  echo
  echo "== Running"
  docker compose ps --format '{{.Service}} {{.State}}' 2>/dev/null
  echo
  echo "== Data"
  for t in users orders ledger_entries photos driver_contracts collection_cases; do echo "$t: $(psql_q "select count(*) from $t")"; done
  echo "users by role: $(psql_q "select string_agg(role || '=' || n, ' ') from (select role, count(*) n from users group by role) x")"
  echo "login SMS switch: $(psql_q "select coalesce((select value->>'enabled' from app_settings where key = 'login_sms'), 'true')")"
  echo "settings saved: $(psql_q "select string_agg(key, ' ' order by key) from app_settings")"
  echo "zones: $(psql_q "select count(*) from zones")"
  echo
  echo "== Backups"
  ls -1t backups 2>/dev/null | head -5
  [ -f backups/.offsite-ok ] && echo "last off-site copy: $(cat backups/.offsite-ok)" || echo "no off-site copy yet"
  echo
  echo "== Production check (report only)"
  ./production-check.sh || true
}

env_set() {
  if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else echo "$1=$2" >> .env; fi
}

switch() {
  echo "== Copies before the change"
  stamp=$(date +%F-%H%M)
  cp -p .env ".env.before-switch-$stamp"
  docker compose exec -T postgres pg_dump -U wasly -Fc wasly > "backups/before-switch-$stamp.dump"
  ls -l "backups/before-switch-$stamp.dump" | awk '{print $5, $9}'

  echo "== New addresses (the server stays in test mode until the production checklist is done)"
  env_set API_DOMAIN api.wasl.com.ly
  env_set ADMIN_DOMAIN admin.wasl.com.ly
  env_set TRACK_DOMAIN wasl.com.ly
  env_set WWW_DOMAIN www.wasl.com.ly
  env_set API_ALIAS api-test.wasl.com.ly
  env_set ADMIN_ALIAS admin-test.wasl.com.ly
  env_set TRACK_ALIAS track-test.wasl.com.ly
  env_set CORS_EXTRA ,https://admin-test.wasl.com.ly
  for k in WASLY_ENV API_DOMAIN ADMIN_DOMAIN TRACK_DOMAIN WWW_DOMAIN API_ALIAS ADMIN_ALIAS TRACK_ALIAS; do echo "$k=$(env_get $k)"; done

  echo "== Restart with the new settings"
  docker compose up -d --remove-orphans 2>&1 | tail -n 20

  echo "== HTTPS on every name (certificates can take a minute)"
  ok=1
  for host in api.wasl.com.ly admin.wasl.com.ly wasl.com.ly www.wasl.com.ly api-test.wasl.com.ly admin-test.wasl.com.ly track-test.wasl.com.ly; do
    path=/; [ "${host%%.*}" = api ] || [ "${host%%.*}" = api-test ] && path=/api/health
    code=000
    for _ in $(seq 1 24); do
      code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 --resolve "$host:443:127.0.0.1" "https://$host$path" || true)
      case "$code" in 2*|3*) break ;; esac
      sleep 5
    done
    echo "$host$path -> $code"
    case "$code" in 2*|3*) ;; *) ok=0 ;; esac
  done
  [ $ok = 1 ] || { echo "Some names did not answer. Caddy log:"; docker compose logs --tail 40 caddy; exit 1; }
  echo "== Done"
}

maps_key() {
  local key
  IFS= read -r key || true
  key=$(printf '%s' "$key" | tr -d '[:space:]')
  [ -n "$key" ] || { echo "No key received: add the GOOGLE_MAPS_SERVER_KEY secret on GitHub first."; exit 1; }
  [[ "$key" =~ ^AIza[0-9A-Za-z_-]{35}$ ]] || { echo "That does not look like a Google API key (it should start with AIza and be 39 characters)."; exit 1; }
  cp -p .env ".env.before-maps-key-$(date +%F-%H%M)"
  env_set GOOGLE_MAPS_API_KEY "$key"
  echo "GOOGLE_MAPS_API_KEY: $(filled GOOGLE_MAPS_API_KEY) (ends ${key: -4})"
  echo "== Test: one address lookup for Martyrs' Square, Tripoli"
  status=$(curl -s --max-time 10 "https://maps.googleapis.com/maps/api/geocode/json?latlng=32.8955,13.1810&language=ar&key=$key" | grep -o '"status" *: *"[A-Z_]*"' | head -1)
  echo "Google answered: ${status:-nothing}"
  echo "== Restart the API with the key"
  docker compose up -d api 2>&1 | tail -n 5
}

case "${1:-}" in
  check) check ;;
  maps-key) maps_key ;;
  switch) switch ;;
  *) echo "Unknown task '${1:-}'"; exit 1 ;;
esac
