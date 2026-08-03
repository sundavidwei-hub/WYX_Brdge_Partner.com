#!/bin/zsh
set -euo pipefail
if [[ $# -ne 1 ]]; then
  print "Usage: copy-project-to-icloud.sh /absolute/path/to/iCloud/WYX-Systems"
  exit 2
fi
SCRIPT_DIR=${0:A:h}
PROJECT_DIR=${SCRIPT_DIR:h:h:h}
DESTINATION=$1
mkdir -p "$DESTINATION/wyx-company-website"
rsync -a --delete-delay --protect-args \
  --exclude '.git/' \
  --exclude 'node_modules/' \
  --exclude 'dist/' \
  --exclude '.next/' \
  --exclude 'deployment/mac-mini/.env' \
  --exclude 'deployment/mac-mini/secrets/' \
  --exclude '*.log' \
  "$PROJECT_DIR/" "$DESTINATION/wyx-company-website/"
print "Project source copied to $DESTINATION/wyx-company-website"
print "Active clinical data and secrets were not copied."

