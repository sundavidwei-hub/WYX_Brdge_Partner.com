#!/bin/zsh
# Refresh the MacBook Air standby from the current GitHub source, rebuild, and
# deploy to /Users/Shared/WYX-Web-Demo. Run this ON THE AIR after the mini's
# commits have been pushed to origin/main.
#
# Usage:  deployment/mac-air-backup/sync-source.sh [source-repo-dir]
set -euo pipefail

SRC=${1:-/Users/davidsun/CodeBuddy/20260919204047/wyx-company-website}
SRC=${SRC%/}
DEPLOY=/Users/Shared/WYX-Web-Demo
NODE_BIN=/Users/davidsun/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin
export PATH="$NODE_BIN:$PATH"

[[ -d "$SRC/.git" ]] || { echo "ABORT: not a git repo: $SRC" >&2; exit 1; }

cd "$SRC"
echo "==> fetching origin/main"
git fetch origin main
echo "==> local source before reset: $(git rev-parse --short HEAD)"
git reset --hard origin/main
echo "==> source now at origin/main: $(git rev-parse --short HEAD) $(git log -1 --format=%s)"

echo "==> building (NODE_OPTIONS cleared to avoid the Vite out-dir shim)"
env -u NODE_OPTIONS npm run build

[[ -f dist/server/__vite_rsc_assets_manifest.js ]] || { echo "ABORT: RSC manifest missing" >&2; exit 1; }

echo "==> deploying client assets additively"
mkdir -p "$DEPLOY/dist/client"
rsync -a dist/client/ "$DEPLOY/dist/client/"

echo "==> swapping server bundle"
rm -rf "$DEPLOY/dist/server.new" "$DEPLOY/dist/server.old"
mkdir -p "$DEPLOY/dist/server.new"
rsync -a dist/server/ "$DEPLOY/dist/server.new/"
[[ -d "$DEPLOY/dist/server" ]] && mv "$DEPLOY/dist/server" "$DEPLOY/dist/server.old"
mv "$DEPLOY/dist/server.new" "$DEPLOY/dist/server"

rsync -a --exclude client --exclude server dist/ "$DEPLOY/dist/"
rsync -a app/ "$DEPLOY/app/"
rsync -a public/ "$DEPLOY/public/"
mkdir -p "$DEPLOY/scripts" "$DEPLOY/deployment/mac-air"
rsync -a --exclude __pycache__ scripts/ "$DEPLOY/scripts/"
rsync -a deployment/mac-air/run-web.sh "$DEPLOY/deployment/mac-air/run-web.sh"

echo "==> deployed manifest: $(head -1 "$DEPLOY/dist/server/__vite_rsc_assets_manifest.js")"
echo "==> verifying local web"
launchctl kickstart -k gui/$(id -u)/com.wyx.web 2>/dev/null || true
for i in {1..20}; do
  curl -fsS -m 5 http://127.0.0.1:3000/api/offline-sync >/dev/null 2>&1 && { echo "web ready"; break; }
  sleep 1
done
echo "==> sync complete"
