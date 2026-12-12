#!/usr/bin/env bash
# One-off named tasks on the server, run by GitHub Actions (server-task.yml) as user wasly.
#   server-task.sh check        read-only: what the server is and what it holds. Prints no secrets.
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

case "${1:-}" in
  check) check ;;
  *) echo "Unknown task '${1:-}'"; exit 1 ;;
esac
