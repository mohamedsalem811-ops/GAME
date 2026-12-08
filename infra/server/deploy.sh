#!/usr/bin/env bash
# Runs on the server, called by GitHub Actions (deploy-server.yml) after the new images are uploaded.
#   deploy.sh deploy   <test|production> <git sha> [rehearsal]
#   deploy.sh rollback <test|production>
# "rehearsal" lets the production steps run on the test server, to try them before launch.
set -euo pipefail
cd /opt/wasly

action=${1:?deploy or rollback}
target=${2:?test or production}
sha=${3:-}
[ "$sha" = - ] && sha=""
rehearsal=${4:-}
IMAGES=(wasly-api wasly-admin wasly-track)

env_get() { grep "^$1=" .env | tail -1 | cut -d= -f2- | tr -d "\"'" || true; }
log() { echo "== $*"; }

# The server says what it is; a test deploy never lands on production, nor the other way round.
here=$(env_get WASLY_ENV)
if [ -z "$here" ]; then
  # Servers set up before WASLY_ENV existed are test servers.
  echo "WASLY_ENV=test" >> .env
  here=test
fi
if [ "$here" != "$target" ] && [ "$rehearsal" != "rehearsal" ]; then
  echo "REFUSED: this server is '$here', but this deploy is for '$target'." >&2
  exit 1
fi
if [ "$here" = test ] && [ -z "$(env_get TRACK_DOMAIN)" ]; then
  echo "TRACK_DOMAIN=track-test.wasl.com.ly" >> .env
fi

if [ "$action" = rollback ]; then
  for i in "${IMAGES[@]}"; do
    docker image inspect "$i:previous" >/dev/null 2>&1 || { echo "No previous $i image to go back to." >&2; exit 1; }
  done
  log "Rolling back to the previous images"
  for i in "${IMAGES[@]}"; do docker tag "$i:previous" "$i:latest"; done
  docker compose up -d --remove-orphans
  log "Rolled back. The database is not rolled back: its changes only ever add, so the older code still runs on it."
  exit 0
fi

[ -f images.tar.gz ] || { echo "images.tar.gz is missing" >&2; exit 1; }
chmod +x backup.sh restore-test.sh production-check.sh
mkdir -p backups

if [ "$target" = production ]; then
  log "Production checks"
  if [ "$rehearsal" = rehearsal ]; then
    ./production-check.sh || log "Rehearsal: the checks above would stop a real production deploy."
  else
    ./production-check.sh
  fi
fi

# A copy of the database from just before this version's migrations run.
if docker compose ps --status running --services 2>/dev/null | grep -qx postgres; then
  log "Database copy before the update"
  docker compose exec -T postgres pg_dump -U wasly -Fc wasly > "backups/predeploy-${sha:-unknown}.dump.part"
  mv "backups/predeploy-${sha:-unknown}.dump.part" "backups/predeploy-${sha:-unknown}.dump"
  ls -1t backups/predeploy-*.dump 2>/dev/null | tail -n +6 | xargs -r rm -f
fi

# Keep what is running now, to go back to in one step.
for i in "${IMAGES[@]}"; do
  docker image inspect "$i:latest" >/dev/null 2>&1 && docker tag "$i:latest" "$i:previous"
done

log "Loading the new images"
gunzip -c images.tar.gz | docker load && rm images.tar.gz
docker compose up -d --remove-orphans
# Graceful reload: picks up a new site at once instead of waiting out
# the certificate retry back-off from while its DNS was missing.
docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --force || true
# Removes only untagged images: :previous stays.
docker image prune -f >/dev/null

# Daily backup; every Sunday after it, a test that the newest backup restores.
# (grep finding nothing else to keep is fine: "|| true", or the whole schedule would be wiped.)
(crontab -l 2>/dev/null | grep -v -e backup.sh -e restore-test.sh || true
 echo "30 3 * * * /opt/wasly/backup.sh > /opt/wasly/backups/backup.log 2>&1"
 echo "30 4 * * 0 /opt/wasly/restore-test.sh > /opt/wasly/backups/restore-test.log 2>&1") | crontab -

log "Waiting for the API to run version ${sha:-?}"
for _ in $(seq 1 24); do
  health=$(docker compose exec -T api wget -qO- http://127.0.0.1:4000/api/health 2>/dev/null || true)
  case "$health" in *"\"version\":\"$sha\""*) echo "$health"; docker compose ps; exit 0 ;; esac
  sleep 5
done
echo "The API did not come up on the new version. Last answer: ${health:-none}" >&2
docker compose logs --tail 60 api >&2
exit 1
