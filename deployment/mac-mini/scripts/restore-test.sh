#!/bin/zsh
set -euo pipefail
if [[ $# -ne 1 ]]; then
  print "Usage: restore-test.sh /absolute/path/to/wyx-backup.tar.gz.enc"
  exit 2
fi
ARCHIVE=$1
CHECKSUM="$ARCHIVE.sha256"
SCRIPT_DIR=${0:A:h}
DEPLOY_DIR=${SCRIPT_DIR:h}
source "$DEPLOY_DIR/.env"
[[ -f "$ARCHIVE" && -f "$CHECKSUM" ]] || { print "Backup or checksum is missing."; exit 1; }
(cd "${ARCHIVE:h}" && shasum -a 256 -c "${CHECKSUM:t}")
TEST_DIR=$(mktemp -d /tmp/wyx-restore-test.XXXXXX)
trap 'rm -rf "$TEST_DIR"' EXIT
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in "$ARCHIVE" -out "$TEST_DIR/backup.tar.gz" -pass "file:$WYX_BACKUP_PASSPHRASE_FILE"
tar -xzf "$TEST_DIR/backup.tar.gz" -C "$TEST_DIR"
tar -tzf "$TEST_DIR/documents.tar.gz" >/dev/null
[[ -s "$TEST_DIR/database.dump" ]] || { print "Database dump is empty."; exit 1; }
print "Backup checksum, database dump, and document archive verification passed."
