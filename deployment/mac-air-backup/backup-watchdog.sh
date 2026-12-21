#!/bin/zsh
# MacBook Air standby watchdog.
#
# Decides whether the Mac mini primary is reachable on the LAN. When the mini
# is confirmed down for FAIL_THRESHOLD consecutive probes, the Air starts its
# standby cloudflared connector so the shared Cloudflare tunnel is served from
# the Air. When the mini returns for UP_THRESHOLD probes, the Air connector is
# stopped again, returning the tunnel to the mini only.
#
# IMPORTANT: only ONE connector for tunnel eeee4991-... should be active at a
# time. Two simultaneously active connectors with different content caused the
# earlier stale-origin incident. Keep this watchdog as the sole owner of the
# standby connector; do not also enable com.wyx.tunnel on the Air.
set -u

BASE=/Users/Shared/WYX-Backup
ENV_FILE="$BASE/backup.env"
CFG=/Users/Shared/WYX-Tunnel/config.yml
CRED=/Users/davidsun/.cloudflared/eeee4991-379e-45f5-aa1d-fab8e6643d60.json
LABEL=com.wyx.tunnel-standby
UID_NUM=$(id -u)

mkdir -p "$BASE"
touch "$BASE/watchdog.log"
log() { print -r -- "$(date '+%Y-%m-%dT%H:%M:%S%z') $*" >> "$BASE/watchdog.log"; }

# Single-instance lock.
if ! mkdir "$BASE/.watchdog.lock" 2>/dev/null; then exit 0; fi
trap 'rmdir "$BASE/.watchdog.lock" 2>/dev/null' EXIT

[[ -f "$ENV_FILE" ]] || { log "ABORT missing $ENV_FILE"; exit 1; }
source "$ENV_FILE"

MINI_HOST=${MINI_HOST:-192.168.100.75}
FAIL_THRESHOLD=${FAIL_THRESHOLD:-3}
UP_THRESHOLD=${UP_THRESHOLD:-2}
PROBE_URL="http://${MINI_HOST}:3000/api/offline-sync"

[[ -f "$CFG" ]] || { log "ABORT missing tunnel config $CFG"; exit 1; }
[[ -f "$CRED" ]] || { log "ABORT missing tunnel credentials $CRED"; exit 1; }

probe_ok=0
curl -fsS -m 4 "$PROBE_URL" >/dev/null 2>&1 && probe_ok=1

fails=0; ups=0
[[ -f "$BASE/fails" ]] && fails=$(cat "$BASE/fails")
[[ -f "$BASE/ups" ]] && ups=$(cat "$BASE/ups")

role="standby"
[[ -f "$BASE/role" ]] && role=$(cat "$BASE/role")

connector_running() {
  launchctl print "gui/$UID_NUM/$LABEL" >/dev/null 2>&1
}

start_standby() {
  log "starting standby connector ($LABEL)"
  # Warm services first, then expose the tunnel.
  launchctl kickstart -k "gui/$UID_NUM/com.wyx.web" 2>/dev/null || true
  launchctl kickstart -k "gui/$UID_NUM/com.wyx.training" 2>/dev/null || true
  local plist="$HOME/Library/LaunchAgents/$LABEL.plist"
  if connector_running; then
    launchctl kickstart -k "gui/$UID_NUM/$LABEL" 2>/dev/null || true
  else
    launchctl bootstrap "gui/$UID_NUM" "$plist" 2>/dev/null || true
  fi
  echo active > "$BASE/role"
  log "role=active (serving tunnel from Air)"
}

stop_standby() {
  log "stopping standby connector ($LABEL)"
  launchctl bootout "gui/$UID_NUM/$LABEL" 2>/dev/null || true
  echo standby > "$BASE/role"
  log "role=standby (tunnel returned to mini)"
}

if (( probe_ok )); then
  fails=0
  ups=$((ups + 1))
  if [[ "$role" == "active" ]] && (( ups >= UP_THRESHOLD )); then
    stop_standby
    ups=0
  fi
else
  ups=0
  fails=$((fails + 1))
  if [[ "$role" != "active" ]] && (( fails >= FAIL_THRESHOLD )); then
    start_standby
    fails=0
  fi
fi

echo "$fails" > "$BASE/fails"
echo "$ups" > "$BASE/ups"
