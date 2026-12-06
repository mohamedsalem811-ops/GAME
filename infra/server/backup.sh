#!/usr/bin/env bash
# Daily database backup, keeps 14 days. Installed as a cron job by the deploy.
set -euo pipefail
mkdir -p /opt/wasly/backups
cd /opt/wasly
docker compose exec -T postgres pg_dump -U wasly -Fc wasly > "backups/wasly-$(date +%F).dump"
find backups -name 'wasly-*.dump' -mtime +14 -delete
