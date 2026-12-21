#!/usr/bin/env bash
# One-off named tasks on the server, run by GitHub Actions (server-task.yml) as user wasly.
#   server-task.sh check        read-only: what the server is and what it holds. Prints no secrets.
#   server-task.sh switch       move to the real addresses (api., admin., wasl.com.ly, www); the old -test ones keep working.
#   server-task.sh maps-key     store the Google server key read from stdin (never a command-line argument) in .env.
#   server-task.sh pilot-setup  the owner's approvals of 21 Dec 2026: ticks the approved Setup items, adds placeholder
#                               pilot staff (no SMS goes to them while login SMS is off), and reports the office details.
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
  for k in RESALA_API_KEY RESALA_SENDER GOOGLE_MAPS_API_KEY GOOGLE_MAPS_WEB_KEY MAP_TILE_URL RCLONE_CONFIG_OFFSITE_TYPE WHATSAPP_PHONE_NUMBER_ID WHATSAPP_ACCOUNT_ID WHATSAPP_APP_ID WHATSAPP_ACCESS_TOKEN WHATSAPP_APP_SECRET WHATSAPP_VERIFY_TOKEN; do echo "$k: $(filled $k)"; done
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
  echo "== Setup list (filled or empty only)"
  echo "office: $(psql_q "select case when coalesce(value->>'address','') <> '' and coalesce(value->>'hours','') <> '' then 'filled' else 'empty' end from app_settings where key = 'office'")"
  echo "cash point: $(psql_q "select case when coalesce(value#>>'{cashPoint,address}','') <> '' and coalesce(value#>>'{cashPoint,hours}','') <> '' then 'filled' else 'empty' end from app_settings where key = 'finance'")"
  echo "bank account: $(psql_q "select case when coalesce(value#>>'{bank,bankName}','') <> '' and coalesce(value#>>'{bank,accountName}','') <> '' then 'filled' else 'empty' end from app_settings where key = 'finance'")"
  echo "ticked by hand: $(psql_q "select coalesce(string_agg(k, ' ' order by k), 'none') from app_settings, jsonb_object_keys(value) k where key = 'setup_done'")"
  echo "staff: $(psql_q "select string_agg(role || ' ..' || right(phone, 3) || case when password_hash is null then ' (no password yet)' else '' end, ', ' order by role) from users where role not in ('seller', 'driver')")"
  echo "phones with push: $(psql_q "select coalesce(string_agg(app || ' ' || platform || '=' || n, ' '), 'none') from (select app, platform, count(*) n from push_tokens group by app, platform) x")"
  echo
  echo "== Backups"
  ls -1t backups 2>/dev/null | head -5
  [ -f backups/.offsite-ok ] && echo "last off-site copy: $(cat backups/.offsite-ok)" || echo "no off-site copy yet"
  [ -f backups/.restore-ok ] && echo "last restore test passed: $(cat backups/.restore-ok)"
  [ -f backups/.restore-failed ] && echo "restore test FAILED: $(cat backups/.restore-failed)"
  [ -f backups/restore-test.log ] && { echo "restore test log:"; tail -5 backups/restore-test.log; }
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

watch() {
  # For the hourly "Server checks" workflow: lists what the API's own checks find wrong
  # (errors, stuck orders, backups, off-site copies, restore test), and fails if anything is.
  local raw; raw=$(docker compose exec -T redis redis-cli --raw get monitor:state </dev/null 2>/dev/null || true)
  printf '%s' "$raw" | python3 -c '
import json, sys, datetime
raw = sys.stdin.read().strip()
if not raw:
    print("PROBLEM: the API has not recorded any checks (is it running?)"); sys.exit(1)
s = json.loads(raw)
at = datetime.datetime.fromisoformat(s["at"].replace("Z", "+00:00"))
age = (datetime.datetime.now(datetime.timezone.utc) - at).total_seconds() / 60
bad = [c for c in s["checks"] if c["state"] == "problem"]
for c in s["checks"]:
    print(("PROBLEM " if c["state"] == "problem" else c["state"].ljust(8)) + c["key"] + " " + json.dumps(c.get("data", {}), ensure_ascii=False) + (" since " + c["since"] if c.get("since") else ""))
if age > 20:
    print("PROBLEM: the checks last ran %d minutes ago (the API checks every 2 minutes)" % age); sys.exit(1)
sys.exit(1 if bad else 0)
'
}

offsite() {
  # Four lines on stdin: Cloudflare account id, access key id, secret, bucket.
  local account key secret bucket
  IFS= read -r account || true
  IFS= read -r key || true
  IFS= read -r secret || true
  IFS= read -r bucket || true
  account=$(echo "$account" | tr -d '[:space:]'); key=$(echo "$key" | tr -d '[:space:]')
  secret=$(echo "$secret" | tr -d '[:space:]'); bucket=$(echo "$bucket" | tr -d '[:space:]')
  bucket=${bucket:-wasly-backups}
  local bad=0
  [[ "$account" =~ ^[0-9a-f]{32}$ ]] || { echo "R2_ACCOUNT_ID does not look like a Cloudflare account id (32 letters/digits)"; bad=1; }
  [[ "$key" =~ ^[0-9A-Za-z]{20,64}$ ]] || { echo "R2_ACCESS_KEY_ID looks wrong"; bad=1; }
  [[ "$secret" =~ ^[0-9A-Za-z]{40,128}$ ]] || { echo "R2_SECRET_ACCESS_KEY looks wrong"; bad=1; }
  [[ "$bucket" =~ ^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$ ]] || { echo "R2_BUCKET looks wrong"; bad=1; }
  [ $bad = 0 ] || exit 1
  echo "Keys look right (access key ends ${key: -4})."
  cp .env ".env.bak-$(date +%s)"
  env_set RCLONE_CONFIG_OFFSITE_TYPE s3
  env_set RCLONE_CONFIG_OFFSITE_PROVIDER Cloudflare
  env_set RCLONE_CONFIG_OFFSITE_ACCESS_KEY_ID "$key"
  env_set RCLONE_CONFIG_OFFSITE_SECRET_ACCESS_KEY "$secret"
  env_set RCLONE_CONFIG_OFFSITE_ENDPOINT "https://$account.r2.cloudflarestorage.com"
  env_set RCLONE_CONFIG_OFFSITE_ACL private
  env_set RCLONE_CONFIG_OFFSITE_NO_CHECK_BUCKET true
  env_set OFFSITE_PATH "$bucket"
  echo "== Running a backup now and copying it to R2"
  /opt/wasly/backup.sh </dev/null
  echo "== What is in the bucket"
  local env_file; env_file=$(mktemp); grep '^RCLONE_' .env > "$env_file"
  docker run --rm --env-file "$env_file" rclone/rclone lsl "offsite:$bucket" --max-depth 1 </dev/null
  docker run --rm --env-file "$env_file" rclone/rclone size "offsite:$bucket" </dev/null
  rm -f "$env_file"
  echo "Last off-site copy: $(cat backups/.offsite-ok)"
  docker compose up -d api </dev/null 2>&1 | tail -2
}

maps_key() {
  # Two lines on stdin: the server key (Geocoding), then the web key (map pictures). Either may be empty.
  local server web
  IFS= read -r server || true
  IFS= read -r web || true
  server=$(printf '%s' "$server" | tr -d '[:space:]')
  web=$(printf '%s' "$web" | tr -d '[:space:]')
  [ -n "$server$web" ] || { echo "No key received: add GOOGLE_MAPS_SERVER_KEY / GOOGLE_MAPS_WEB_KEY on GitHub first."; exit 1; }
  for k in "$server" "$web"; do
    [ -z "$k" ] || [[ "$k" =~ ^AIza[0-9A-Za-z_-]{35}$ ]] || { echo "A key does not look like a Google API key (AIza…, 39 characters)."; exit 1; }
  done
  cp -p .env ".env.before-maps-key-$(date +%F-%H%M)"
  if [ -n "$server" ]; then
    env_set GOOGLE_MAPS_API_KEY "$server"
    echo "GOOGLE_MAPS_API_KEY: set (ends ${server: -4})"
    status=$(curl -s --max-time 10 "https://maps.googleapis.com/maps/api/geocode/json?latlng=32.8955,13.1810&language=ar&key=$server" | grep -o '"status" *: *"[A-Z_]*"' | head -1)
    echo "Street-name test, Google answered: ${status:-nothing}"
  fi
  if [ -n "$web" ]; then
    env_set GOOGLE_MAPS_WEB_KEY "$web"
    echo "GOOGLE_MAPS_WEB_KEY: set (ends ${web: -4})"
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -X POST -H 'Content-Type: application/json' -H "Referer: https://admin.wasl.com.ly/" \
      -d '{"mapType":"roadmap","language":"ar","region":"LY"}' "https://tile.googleapis.com/v1/createSession?key=$web")
    echo "Map-pictures test from the dashboard's address, Google answered HTTP $code"
  fi
  echo "== Restart with the keys"
  docker compose up -d api admin track 2>&1 | tail -n 8
}

pilot_setup() {
  sa=$(psql_q "select id from users where role = 'super_admin' and status = 'active' order by created_at limit 1")
  [ -n "$sa" ] || { echo "No active super admin found."; exit 1; }
  docker compose exec -T postgres pg_dump -U wasly -Fc wasly > "backups/before-pilot-setup-$(date +%F-%H%M).dump"

  echo "== Approved by the owner (still editable in the dashboard)"
  now=$(date -u +%FT%TZ)
  for item in zones_prices fees money_rules dispatch_rules contract staff push_firebase; do
    psql_q "insert into app_settings (key, value, updated_by) values ('setup_done', jsonb_build_object('$item', jsonb_build_object('at', '$now', 'by', '$sa')), '$sa')
            on conflict (key) do update set value = app_settings.value || excluded.value, updated_by = excluded.updated_by, updated_at = now()" >/dev/null
    psql_q "insert into audit_log (actor_id, action, data) values ('$sa', 'setup.mark', jsonb_build_object('key', '$item', 'done', true, 'via', 'owner approval in chat'))" >/dev/null
    echo "ticked: $item"
  done

  echo "== Pilot staff (placeholder numbers: replace them with real ones before login SMS goes on)"
  # A list, not a here-document: psql inside the loop would read the rest of it.
  for entry in '+218919990001|admin|مدير التجربة' '+218919990002|dispatcher|موزّع التجربة' '+218919990003|finance|خزينة التجربة' '+218919990004|support|دعم التجربة'; do
    IFS='|' read -r phone role name <<<"$entry"
    id=$(psql_q "insert into users (phone, name, role, status) values ('$phone', '$name', '$role', 'active') on conflict (phone) do nothing returning id" </dev/null)
    [ -n "$id" ] && psql_q "insert into audit_log (actor_id, action, target_id, data) values ('$sa', 'staff.upsert', '$id', jsonb_build_object('phone', '$phone', 'role', '$role'))" </dev/null >/dev/null
    echo "$role: $(psql_q "select name || ' ' || phone || ' ' || status from users where phone = '$phone'" </dev/null)"
  done

  echo "== Office details on the server now (these tick themselves once filled in Settings)"
  echo "driver office: $(psql_q "select coalesce(nullif(value->>'address', ''), 'EMPTY') || ' / hours: ' || coalesce(nullif(value->>'hours', ''), 'EMPTY') from app_settings where key = 'office'")"
  echo "cash point: $(psql_q "select coalesce(nullif(value#>>'{cashPoint,address}', ''), 'EMPTY') || ' / hours: ' || coalesce(nullif(value#>>'{cashPoint,hours}', ''), 'EMPTY') from app_settings where key = 'finance'")"
  echo "bank: $(psql_q "select coalesce(nullif(value#>>'{bank,bankName}', ''), 'EMPTY') || ' / ' || coalesce(nullif(value#>>'{bank,accountName}', ''), 'EMPTY') from app_settings where key = 'finance'")"
}

case "${1:-}" in
  check) check ;;
  pilot-setup) pilot_setup ;;
  maps-key) maps_key ;;
  offsite) offsite ;;
  watch) watch ;;
  restore-test) ./restore-test.sh </dev/null ;;
  switch) switch ;;
  *) echo "Unknown task '${1:-}'"; exit 1 ;;
esac
