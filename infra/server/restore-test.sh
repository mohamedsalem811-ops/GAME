#!/usr/bin/env bash
# Weekly, installed as a cron job by the deploy: proves the newest backup can be brought back.
# Restores it into a throwaway database in its own container (never the live one), checks it,
# then removes the container. The result goes to backups/.restore-ok or backups/.restore-failed,
# which the dashboard shows on the Error log page.
set -euo pipefail
cd "${WASLY_DIR:-/opt/wasly}"
name=wasly-restore-test
result=backups/.restore-ok
failed=backups/.restore-failed

fail() {
  echo "restore test FAILED: $*" >&2
  echo "$(date -Is) $*" > "$failed"
  exit 1
}

dump=$(ls -1t backups/wasly-*.dump 2>/dev/null | head -1 || true)
[ -n "$dump" ] || fail "no backup file found"

docker rm -f "$name" >/dev/null 2>&1 || true
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
docker run -d --name "$name" -e POSTGRES_USER=wasly -e POSTGRES_PASSWORD=restore-test -e POSTGRES_DB=wasly postgis/postgis:16-3.5 >/dev/null
# Over TCP: the image's first start runs a socket-only server that is not ready yet.
for _ in $(seq 1 90); do
  docker exec "$name" pg_isready -h 127.0.0.1 -U wasly -d wasly >/dev/null 2>&1 && break
  sleep 2
done
docker exec "$name" pg_isready -h 127.0.0.1 -U wasly -d wasly >/dev/null 2>&1 || fail "test database did not start"

# Into a truly empty database: the image's default one already has PostGIS schemas
# (such as tiger) that the backup brings back itself.
docker exec "$name" createdb -h 127.0.0.1 -U wasly -T template0 restored || fail "could not create the empty test database"
docker exec -i "$name" pg_restore -h 127.0.0.1 -U wasly -d restored --no-owner --exit-on-error < "$dump" \
  || fail "pg_restore of $dump failed"

q() { docker exec "$name" psql -h 127.0.0.1 -U wasly -d restored -tAX -c "$1"; }

# Every table the app needs came back.
for t in users orders order_events ledger_entries driver_profiles seller_profiles zones zone_prices photos support_tickets app_settings; do
  [ "$(q "select to_regclass('public.$t') is not null")" = "t" ] || fail "table $t missing"
done
[ "$(q "select count(*) from drizzle.__drizzle_migrations")" -gt 0 ] || fail "migration history missing"

# The books balance: every money transaction sums to zero, and so does everything.
unbalanced=$(q "select count(*) from (select tx_id from ledger_entries group by tx_id having sum(amount) <> 0) x")
[ "$unbalanced" = "0" ] || fail "$unbalanced unbalanced money transactions"
[ "$(q "select coalesce(sum(amount), 0) from ledger_entries")" = "0" ] || fail "ledger does not sum to zero"

# Every photo and voice note the database points to is in the file copy.
missing=0
while read -r key; do
  [ -z "$key" ] && continue
  [ -f "backups/files/$key" ] || missing=$((missing + 1))
done < <(q "select storage_key from photos union all select voice_key from messages where voice_key is not null union all select voice_key from support_messages where voice_key is not null")
[ "$missing" = "0" ] || fail "$missing photo or voice files missing from backups/files"

users=$(q "select count(*) from users")
orders=$(q "select count(*) from orders")
photos=$(q "select count(*) from photos")
voices=$(q "select (select count(*) from messages where voice_key is not null) + (select count(*) from support_messages where voice_key is not null)")
echo "$(date -Is) $(basename "$dump"): $users users, $orders orders, $photos photos, $voices voice notes, books balanced" | tee "$result"
rm -f "$failed"
