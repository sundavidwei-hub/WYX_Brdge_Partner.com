#!/bin/zsh
set -euo pipefail

SCRIPT_DIR=${0:A:h}
DEPLOY_DIR=${SCRIPT_DIR:h}
ENV_FILE="$DEPLOY_DIR/.env"

if ! command -v docker >/dev/null 2>&1; then
  print "Docker Desktop is required. Install it on the Mac Mini, start it, then rerun this script."
  exit 1
fi

if [[ ! -f "$ENV_FILE" ]]; then
  cp "$DEPLOY_DIR/.env.example" "$ENV_FILE"
  print "Created $ENV_FILE. Replace every REPLACE_WITH value before continuing."
  exit 1
fi

if grep -q 'REPLACE_WITH' "$ENV_FILE"; then
  print "The .env file still contains placeholder secrets. Replace them before continuing."
  exit 1
fi

set -a
source "$ENV_FILE"
set +a

if [[ "$WYX_DATA_ROOT" == *"Mobile Documents"* || "$WYX_DATA_ROOT" == *"CloudDocs"* ]]; then
  print "Refusing to place active WYX data inside iCloud Drive. Choose a local non-synchronized path."
  exit 1
fi

mkdir -p "$WYX_DATA_ROOT/postgres" "$WYX_DATA_ROOT/documents" "$WYX_DATA_ROOT/caddy/data" "$WYX_DATA_ROOT/caddy/config" "$WYX_DATA_ROOT/logs/caddy" "$WYX_BACKUP_ROOT"
chmod 700 "$WYX_DATA_ROOT" "$WYX_BACKUP_ROOT"
if [[ ! -f "$WYX_BACKUP_PASSPHRASE_FILE" ]]; then
  print "Create a strong backup passphrase in $WYX_BACKUP_PASSPHRASE_FILE, protect it with mode 600, and store a sealed recovery copy separately."
  exit 1
fi
chmod 600 "$WYX_BACKUP_PASSPHRASE_FILE"
docker compose --env-file "$ENV_FILE" -f "$DEPLOY_DIR/docker-compose.yml" config >/dev/null
docker compose --env-file "$ENV_FILE" -f "$DEPLOY_DIR/docker-compose.yml" build
docker compose --env-file "$ENV_FILE" -f "$DEPLOY_DIR/docker-compose.yml" up -d
"$SCRIPT_DIR/healthcheck.sh"
print "WYX local pilot services started."
