#!/bin/zsh
set -euo pipefail
SCRIPT_DIR=${0:A:h}
DEPLOY_DIR=${SCRIPT_DIR:h}
ENV_FILE="$DEPLOY_DIR/.env"
docker compose --env-file "$ENV_FILE" -f "$DEPLOY_DIR/docker-compose.yml" ps
docker compose --env-file "$ENV_FILE" -f "$DEPLOY_DIR/docker-compose.yml" exec -T postgres pg_isready
curl --fail --silent --show-error --insecure "https://$(grep '^WYX_PUBLIC_HOST=' "$ENV_FILE" | cut -d= -f2)/platform" >/dev/null
print "Application, database, and HTTPS gateway checks passed."

