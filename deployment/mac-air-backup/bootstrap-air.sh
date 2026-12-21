#!/bin/zsh
# bootstrap-air.sh — ONE self-contained setup script for the MacBook Air standby.
#
# Run this ON THE AIR in WorkBuddy (no SSH from the mini is required). Safe to re-run.
#
# Phases:
#   1. Detect environment and a usable Node runtime
#   2. Clone / update WYX source from GitHub at the current origin/main
#   3. Build (NODE_OPTIONS cleared) and deploy to /Users/Shared/WYX-Web-Demo
#   4. Install LaunchAgents: web, training, watchdog, standby tunnel (NOT started)
#   5. Write backup.env and a standby tunnel config
#   6. Verify local web and print PASS / BLOCKED for every prerequisite
#
# SAFETY: This script never starts com.wyx.tunnel-standby. The watchdog owns it and
# starts it only after the mini is confirmed down. The primary com.wyx.tunnel label
# is explicitly booted out if present; only one connector may be active at a time.

set -uo pipefail

SRC=${1:-/Users/davidsun/CodeBuddy/20260919204047/wyx-company-website}
DEPLOY=/Users/Shared/WYX-Web-Demo
BACKUP=/Users/Shared/WYX-Backup
TUNNEL_DIR=/Users/Shared/WYX-Tunnel
TRAIN_DIR=/Users/Shared/WYX-Training
LA="$HOME/Library/LaunchAgents"
MINI_HOST=192.168.100.75
TUNNEL_ID=eeee4991-379e-45f5-aa1d-fab8e6643d60
GH_URL=git@github.com:sundavidwei-hub/WYX_Brdge_Partner.com.git
GH_KEY="$HOME/.ssh/wyx_github_ed25519"
UID_NUM=$(id -u)

mkdir -p "$BACKUP" "$TUNNEL_DIR" "$TRAIN_DIR" "$LA" "$HOME/.ssh"
chmod 700 "$HOME/.ssh" 2>/dev/null || true
LOG="$BACKUP/bootstrap.log"
touch "$LOG"
exec > >(tee -a "$LOG") 2>&1

say()  { print -r -- "[bootstrap] $*"; }
warn() { print -r -- "[BLOCKED ] $*"; }
ok()   { print -r -- "[PASS    ] $*"; }

say "=== WYX Air standby bootstrap ==="
say "host=$(hostname) user=$(whoami) home=$HOME uid=$UID_NUM"
say "source=$SRC deploy=$DEPLOY mini=$MINI_HOST"
if [[ "$(hostname)" == *Mac-Mini* ]]; then
  warn "This looks like the Mac mini, not the Air. Aborting to avoid clobbering the primary."
  exit 1
fi

# ---------------------------------------------------------------- Node runtime
detect_node() {
  local c
  for c in \
    "$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node" \
    "$HOME/.workbuddy/binaries/node/versions/current/bin/node" \
    /usr/local/bin/node /opt/homebrew/bin/node; do
    [[ -x "$c" ]] && { print -r -- "$c"; return 0; }
  done
  local vf="$HOME/.workbuddy/binaries/node/versions/current"
  if [[ -f "$vf" ]]; then
    c="$HOME/.workbuddy/binaries/node/versions/$(cat "$vf")/bin/node"
    [[ -x "$c" ]] && { print -r -- "$c"; return 0; }
  fi
  c=$(command -v node 2>/dev/null || true)
  [[ -n "$c" && -x "$c" ]] && { print -r -- "$c"; return 0; }
  return 1
}
NODE=$(detect_node || true)
[[ -n "$NODE" ]] || { warn "No Node runtime found; cannot build or serve. Install Node 22.x then re-run."; exit 1; }
NODE_DIR=${NODE:A:h}
export PATH="$NODE_DIR:$PATH"
say "node=$NODE ($($NODE --version 2>/dev/null))"

# ---------------------------------------------------------------- GitHub access
mkdir -p "$HOME/.ssh"
if [[ ! -f "$GH_KEY" ]]; then
  ssh-keygen -q -t ed25519 -N '' -C "wyx-air-standby" -f "$GH_KEY"
  ok "generated GitHub deploy key: $GH_KEY"
fi
export GIT_SSH_COMMAND="ssh -o IdentitiesOnly=yes -i $GH_KEY -o StrictHostKeyChecking=accept-new -o BatchMode=yes -o ConnectTimeout=10"

if [[ ! -d "$SRC/.git" ]]; then
  say "cloning source from GitHub ..."
  mkdir -p "${SRC:h}"
  if ! git clone "$GH_URL" "$SRC"; then
    warn "GitHub clone failed. Add this public key to the repo's Deploy Keys, then re-run:"
    cat "$GH_KEY.pub"
    exit 1
  fi
fi
cd "$SRC" || exit 1
git config core.sshCommand "ssh -o IdentitiesOnly=yes -i $GH_KEY -o StrictHostKeyChecking=accept-new"
say "fetching origin/main ..."
if ! git fetch origin main; then
  warn "Git fetch failed. Authorize this deploy key on the GitHub repo, then re-run:"
  cat "$GH_KEY.pub"
  exit 1
fi
git reset --hard origin/main
say "source now at $(git rev-parse --short HEAD): $(git log -1 --format=%s)"

# ---------------------------------------------------------------- Build
say "building (NODE_OPTIONS cleared) ..."
if ! env -u NODE_OPTIONS npm run build; then
  warn "Build failed. See output above; nothing was deployed."
  exit 1
fi
[[ -f dist/server/__vite_rsc_assets_manifest.js ]] || { warn "RSC manifest missing after build."; exit 1; }
ok "build complete"

# ---------------------------------------------------------------- Deploy runtime
say "deploying to $DEPLOY ..."
mkdir -p "$DEPLOY/dist/client" "$DEPLOY/dist/server.new" \
         "$DEPLOY/scripts" "$DEPLOY/deployment/mac-air" "$DEPLOY/deployment/mac-air-backup"

# The deployed runtime needs node_modules. Symlink to the source checkout rather
# than copying ~750 MB; the source checkout is persistent and stays current.
if [[ ! -e "$DEPLOY/node_modules" ]]; then
  ln -s "$SRC/node_modules" "$DEPLOY/node_modules"
  say "linked $DEPLOY/node_modules -> $SRC/node_modules"
fi
cp "$SRC/package.json" "$DEPLOY/package.json"

rsync -a "$SRC/dist/client/" "$DEPLOY/dist/client/"
rm -rf "$DEPLOY/dist/server.new" "$DEPLOY/dist/server.old"
mkdir -p "$DEPLOY/dist/server.new"
rsync -a "$SRC/dist/server/" "$DEPLOY/dist/server.new/"
[[ -d "$DEPLOY/dist/server" ]] && mv "$DEPLOY/dist/server" "$DEPLOY/dist/server.old"
mv "$DEPLOY/dist/server.new" "$DEPLOY/dist/server"
rsync -a --exclude client --exclude server "$SRC/dist/" "$DEPLOY/dist/"
rsync -a "$SRC/app/" "$DEPLOY/app/"
rsync -a "$SRC/public/" "$DEPLOY/public/"
rsync -a --exclude __pycache__ "$SRC/scripts/" "$DEPLOY/scripts/"

# Generate the web launcher with the detected Node path (mini path may differ on Air).
cat > "$DEPLOY/deployment/mac-air/run-web.sh" <<EOF
#!/bin/zsh
set -eu
cd '$DEPLOY'
exec /usr/bin/caffeinate -s \\
  '$NODE' \\
  --require '$DEPLOY/scripts/no-store-asset-404.cjs' \\
  'node_modules/vinext/dist/cli.js' start --host 0.0.0.0 --port 3000
EOF
chmod +x "$DEPLOY/deployment/mac-air/run-web.sh"

# The watchdog plist runs this exact path; sync-source.sh never copied it.
cp "$SRC/deployment/mac-air-backup/backup-watchdog.sh" \
   "$DEPLOY/deployment/mac-air-backup/backup-watchdog.sh"
chmod +x "$DEPLOY/deployment/mac-air-backup/backup-watchdog.sh"
ok "deployed dist/app/public/scripts and launchers"

# ---------------------------------------------------------------- Config files
cat > "$BACKUP/backup.env" <<EOF
# Watchdog settings for the MacBook Air standby.
MINI_HOST=$MINI_HOST
FAIL_THRESHOLD=3
UP_THRESHOLD=2
EOF
ok "wrote $BACKUP/backup.env (MINI_HOST=$MINI_HOST)"

CRED="$HOME/.cloudflared/$TUNNEL_ID.json"
if [[ ! -f "$TUNNEL_DIR/config.yml" ]]; then
  mkdir -p "$HOME/.cloudflared"
  sed -e "s|credentials-file:.*|credentials-file: $CRED|" \
      -e 's|http://\[::1\]:3001|http://127.0.0.1:3001|' \
      "$SRC/deployment/mac-air/cloudflared-config.yml" > "$TUNNEL_DIR/config.yml"
  say "wrote tunnel config from repo template"
fi
[[ -x "$TUNNEL_DIR/bin/cloudflared" ]] && ok "cloudflared binary present" \
  || warn "cloudflared binary missing at $TUNNEL_DIR/bin/cloudflared — failover cannot expose the tunnel"
[[ -f "$TUNNEL_DIR/config.yml" ]] && ok "tunnel config present" \
  || warn "tunnel config missing"
[[ -f "$CRED" ]] && ok "tunnel credentials present" \
  || warn "tunnel credentials missing at $CRED — copy this file from the mini (it is a secret, not in Git)"

TRAIN_SRC="$HOME/Documents/WYX Systems/vtraining-clone"
if [[ -d "$TRAIN_SRC" ]]; then
  cat > "$TRAIN_DIR/run-training.sh" <<EOF
#!/bin/zsh
set -eu
cd '$TRAIN_SRC'
exec /usr/bin/caffeinate -s '$NODE' 'node_modules/vinext/dist/cli.js' start --port 3001 --host 127.0.0.1
EOF
  chmod +x "$TRAIN_DIR/run-training.sh"
  ok "training launcher written for $TRAIN_SRC"
else
  warn "training clone missing at $TRAIN_SRC — training subdomain will not fail over"
fi

# ---------------------------------------------------------------- LaunchAgents
install_agent() {
  local label=$1 src=$2
  cp "$src" "$LA/$label.plist"
  launchctl bootout "gui/$UID_NUM/$label" >/dev/null 2>&1 || true
  if launchctl bootstrap "gui/$UID_NUM" "$LA/$label.plist" 2>/dev/null; then
    ok "loaded $label"
  else
    warn "$label.plist written but launchctl bootstrap was blocked (likely sandbox)."
    say "  Run in a normal Terminal if needed: launchctl bootstrap gui/$UID_NUM $LA/$label.plist"
  fi
}

# Ensure only the standby connector exists; never leave the primary label active here.
launchctl bootout "gui/$UID_NUM/com.wyx.tunnel" >/dev/null 2>&1 || true
[[ -e "$LA/com.wyx.tunnel.plist" ]] && rm -f "$LA/com.wyx.tunnel.plist"

install_agent com.wyx.web "$SRC/deployment/mac-air/com.wyx.web.plist"
install_agent com.wyx.backup-watchdog "$SRC/deployment/mac-air-backup/com.wyx.backup-watchdog.plist"
if [[ -d "$TRAIN_SRC" ]]; then
  cat > "$LA/com.wyx.training.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.wyx.training</string>
  <key>ProgramArguments</key><array>
    <string>/bin/zsh</string><string>$TRAIN_DIR/run-training.sh</string>
  </array>
  <key>WorkingDirectory</key><string>$TRAIN_SRC</string>
  <key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$TRAIN_DIR/training-out.log</string>
  <key>StandardErrorPath</key><string>$TRAIN_DIR/training-error.log</string>
</dict></plist>
EOF
  plutil -lint "$LA/com.wyx.training.plist" >/dev/null 2>&1 || warn "training plist lint failed"
  install_agent com.wyx.training "$LA/com.wyx.training.plist"
fi

# Standby plist installed but NOT loaded — watchdog is the sole owner.
cp "$SRC/deployment/mac-air-backup/com.wyx.tunnel-standby.plist" "$LA/com.wyx.tunnel-standby.plist"
launchctl bootout "gui/$UID_NUM/com.wyx.tunnel-standby" >/dev/null 2>&1 || true
ok "standby tunnel plist installed (not started)"

[[ -f "$BACKUP/role" ]] || echo standby > "$BACKUP/role"
say "current role: $(cat "$BACKUP/role")"

# ---------------------------------------------------------------- Verify local web
launchctl kickstart -k "gui/$UID_NUM/com.wyx.web" >/dev/null 2>&1 || true
web_ok=0
for i in {1..20}; do
  curl -fsS -m 5 http://127.0.0.1:3000/api/offline-sync >/dev/null 2>&1 && { web_ok=1; break; }
  sleep 1
done
(( web_ok )) && ok "local web ready on :3000" \
             || warn "local web not ready on :3000 — check $DEPLOY/deployment/mac-air/wyx-web-error.log"

say "=== summary ==="
say "source=$(git -C "$SRC" rev-parse --short HEAD)  local_web=$([[ $web_ok -eq 1 ]] && echo ready || echo NOT_READY)  role=$(cat "$BACKUP/role")"
say "Watchdog probes http://$MINI_HOST:3000/api/offline-sync every 30s; after 3 failures it starts the standby connector."
say "Bootstrap complete. Re-run this script after any future push to origin/main to refresh the Air."
