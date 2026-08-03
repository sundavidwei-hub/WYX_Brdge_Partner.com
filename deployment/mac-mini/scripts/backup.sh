#!/bin/zsh
set -euo pipefail
umask 077
SCRIPT_DIR=${0:A:h}
DEPLOY_DIR=${SCRIPT_DIR:h}
ENV_FILE="$DEPLOY_DIR/.env"
set -a
source "$ENV_FILE"
set +a
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
WORK_DIR=$(mktemp -d /tmp/wyx-backup.XXXXXX)
PLAIN_ARCHIVE="$WORK_DIR/wyx-${WYX_REGION}-${STAMP}.tar.gz"
ARCHIVE="$WYX_BACKUP_ROOT/wyx-${WYX_REGION}-${STAMP}.tar.gz.enc"
trap 'rm -rf "$WORK_DIR"' EXIT

docker compose --env-file "$ENV_FILE" -f "$DEPLOY_DIR/docker-compose.yml" exec -T postgres pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB" > "$WORK_DIR/database.dump"
tar -C "$WYX_DATA_ROOT" -czf "$WORK_DIR/documents.tar.gz" documents
printf 'environment=%s\nregion=%s\ncreated_utc=%s\nrpo_hours=%s\nrto_hours=%s\n' "$WYX_ENVIRONMENT" "$WYX_REGION" "$STAMP" "$WYX_RPO_HOURS" "$WYX_RTO_HOURS" > "$WORK_DIR/backup-metadata.txt"
tar -C "$WORK_DIR" -czf "$PLAIN_ARCHIVE" database.dump documents.tar.gz backup-metadata.txt
openssl enc -aes-256-cbc -salt -pbkdf2 -iter 200000 -in "$PLAIN_ARCHIVE" -out "$ARCHIVE" -pass "file:$WYX_BACKUP_PASSPHRASE_FILE"
shasum -a 256 "$ARCHIVE" > "$ARCHIVE.sha256"
chmod 600 "$ARCHIVE" "$ARCHIVE.sha256"
print "$ARCHIVE"
