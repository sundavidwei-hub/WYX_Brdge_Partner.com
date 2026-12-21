#!/bin/zsh
# Install the MacBook Air standby watchdog and standby tunnel LaunchAgents.
# Run this ON THE AIR once, after sync-source.sh has deployed current content.
set -euo pipefail

SRC=${1:-/Users/davidsun/CodeBuddy/20260919204047/wyx-company-website}
SRC=${SRC%/}
PKG="$SRC/deployment/mac-air-backup"
BASE=/Users/Shared/WYX-Backup
LA="$HOME/Library/LaunchAgents"
UID_NUM=$(id -u)

echo "==> preparing $BASE"
mkdir -p "$BASE" /Users/Shared/WYX-Tunnel /Users/Shared/WYX-Training
[[ -f "$BASE/backup.env" ]] || cp "$PKG/backup.env.example" "$BASE/backup.env"

echo "==> installing LaunchAgents"
for label in com.wyx.tunnel-standby com.wyx.backup-watchdog com.wyx.training com.wyx.web; do
  src="$PKG/$label.plist"
  [[ -f "$src" ]] || src="$SRC/deployment/mac-air/$label.plist"
  [[ -f "$src" ]] || { echo "ABORT: missing plist for $label" >&2; exit 1; }
  cp "$src" "$LA/$label.plist"
  launchctl bootout "gui/$UID_NUM/$label" 2>/dev/null || true
  launchctl bootstrap "gui/$UID_NUM" "$LA/$label.plist"
  echo "  installed $label"
done

echo "==> prerequisites to verify manually"
echo "  - cloudflared binary: /Users/Shared/WYX-Tunnel/bin/cloudflared"
echo "  - tunnel config:      /Users/Shared/WYX-Tunnel/config.yml"
echo "  - tunnel credentials: /Users/davidsun/.cloudflared/eeee4991-379e-45f5-aa1d-fab8e6643d60.json"
echo "  - training source:    /Users/davidsun/Documents/WYX Systems/vtraining-clone"
echo "  - MINI_HOST in $BASE/backup.env must be the mini's current LAN IP"
echo "==> NOTE: com.wyx.tunnel (primary label) must NOT be enabled on the Air."
echo "==> standby installed; watchdog owns com.wyx.tunnel-standby only."
launchctl print "gui/$UID_NUM/com.wyx.backup-watchdog" >/dev/null 2>&1 && echo "watchdog loaded OK"
