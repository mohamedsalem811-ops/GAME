#!/usr/bin/env bash
# Daily backup: the database (kept 14 days) and the photos (kept 7 days). Installed as a cron job by the deploy.
set -euo pipefail
mkdir -p /opt/wasly/backups
cd /opt/wasly
docker compose exec -T postgres pg_dump -U wasly -Fc wasly > "backups/wasly-$(date +%F).dump"
find backups -name 'wasly-*.dump' -mtime +14 -delete
# Photos: one archive a day, kept 7 days (photos only grow, so fewer copies than the database).
docker compose exec -T api tar -czf - -C /data files > "backups/files-$(date +%F).tar.gz"
find backups -name 'files-*.tar.gz' -mtime +7 -delete
