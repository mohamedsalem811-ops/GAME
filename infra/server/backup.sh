#!/usr/bin/env bash
# Daily backup, installed as a cron job by the deploy.
#  - Database: one dump a day, kept 14 days here and 60 days off the server.
#  - Photos: one growing copy (photos never change once taken), so space grows only by new photos.
#  - Off the server: when .env names an RCLONE_CONFIG_OFFSITE_* storage, both are copied there.
set -euo pipefail
cd /opt/wasly
mkdir -p backups/files

docker compose exec -T postgres pg_dump -U wasly -Fc wasly > "backups/wasly-$(date +%F).dump.part"
mv "backups/wasly-$(date +%F).dump.part" "backups/wasly-$(date +%F).dump"
find backups -maxdepth 1 -name 'wasly-*.dump' -mtime +14 -delete
# Older daily photo archives from before the growing copy: no longer needed.
find backups -maxdepth 1 -name 'files-*.tar.gz' -delete

docker run --rm -v wasly_files:/src:ro -v /opt/wasly/backups/files:/dst alpine cp -an /src/. /dst/

if grep -q '^RCLONE_CONFIG_OFFSITE_TYPE=' .env; then
  env_file=$(mktemp)
  trap 'rm -f "$env_file"' EXIT
  grep '^RCLONE_' .env > "$env_file"
  bucket=$(grep '^OFFSITE_PATH=' .env | cut -d= -f2- || true)
  bucket=${bucket:-wasly-backups}
  rclone() { docker run --rm --env-file "$env_file" -v /opt/wasly/backups:/backups:ro rclone/rclone "$@"; }
  rclone copy /backups "offsite:$bucket" --exclude '*.part'
  rclone delete "offsite:$bucket" --include 'wasly-*.dump' --min-age 60d
  date -Is > backups/.offsite-ok
fi
