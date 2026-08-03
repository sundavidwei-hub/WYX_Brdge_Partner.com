#!/bin/zsh
set -euo pipefail
if [[ $# -ne 2 ]]; then
  print "Usage: copy-backup-to-icloud.sh /absolute/path/to/backup.tar.gz.enc /absolute/path/to/iCloud/WYX-Backups"
  exit 2
fi
SOURCE=$1
DESTINATION=$2
[[ -f "$SOURCE" && -f "$SOURCE.sha256" ]] || { print "Backup and checksum are required."; exit 1; }
mkdir -p "$DESTINATION"
rsync -a --protect-args "$SOURCE" "$SOURCE.sha256" "$DESTINATION/"
(cd "$DESTINATION" && shasum -a 256 -c "${SOURCE:t}.sha256")
print "Verified backup copy completed. Do not run the live database from this folder."
