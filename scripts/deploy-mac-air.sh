#!/bin/zsh
# Deploy a staged WYX build to the MacBook Air production directory.
#
# Usage: scripts/deploy-mac-air.sh <staged-build-dir> [source-repo-dir]
#
# Ordering matters: client assets are copied additively BEFORE the server bundle is
# swapped. Otherwise a request can hit the new HTML while the new hashed asset is still
# missing; Cloudflare caches that 404 under an immutable URL and the platform stops
# hydrating. Old client assets are deliberately kept so browsers holding an older HTML
# snapshot keep working.
set -euo pipefail

BUILD=${1:?usage: deploy-mac-air.sh <staged-build-dir> [source-repo-dir]}
SRC=${2:-/Users/davidsun/CodeBuddy/20260919204047/wyx-company-website}
DEPLOY=/Users/Shared/WYX-Web-Demo
PUBLIC_HOST=${WYX_PUBLIC_HOST:-https://www.wyxbionexus.com}
export PUBLIC_HOST

BUILD=${BUILD%/}
SRC=${SRC%/}

if [[ ! -f "$BUILD/dist/server/__vite_rsc_assets_manifest.js" ]]; then
  echo "ABORT: missing RSC assets manifest in $BUILD/dist/server" >&2
  exit 1
fi

TOKEN=$(python3 "$SRC/scripts/version-client-assets.py" --dist "$BUILD/dist" --print-token)
echo "==> Asset cache key: $TOKEN"
python3 "$SRC/scripts/version-client-assets.py" --dist "$BUILD/dist" --token "$TOKEN"
# Keep older /platform HTML snapshots bootable by aliasing their asset hashes.
python3 "$SRC/scripts/alias-legacy-assets.py" --dist "$BUILD/dist"

# 1. New client assets first, additively. No --delete here.
echo "==> Publishing client assets"
mkdir -p "$DEPLOY/dist/client"
rsync -a "$BUILD/dist/client/" "$DEPLOY/dist/client/"

# 2. Stage the server bundle, then swap it in one move.
echo "==> Swapping server bundle"
rm -rf "$DEPLOY/dist/server.new" "$DEPLOY/dist/server.old"
mkdir -p "$DEPLOY/dist/server.new"
rsync -a "$BUILD/dist/server/" "$DEPLOY/dist/server.new/"
if [[ -d "$DEPLOY/dist/server" ]]; then
  mv "$DEPLOY/dist/server" "$DEPLOY/dist/server.old"
fi
mv "$DEPLOY/dist/server.new" "$DEPLOY/dist/server"

# 3. Remaining build metadata and source files.
rsync -a --exclude client --exclude server "$BUILD/dist/" "$DEPLOY/dist/"
rsync -a --delete "$SRC/app/" "$DEPLOY/app/"
rsync -a "$SRC/public/" "$DEPLOY/public/"

# 3b. Runtime helpers: the 404 no-store preload and the launcher that loads it.
echo "==> Publishing runtime helpers"
mkdir -p "$DEPLOY/scripts" "$DEPLOY/deployment/mac-air"
rsync -a --exclude __pycache__ "$SRC/scripts/" "$DEPLOY/scripts/"
rsync -a "$SRC/deployment/mac-air/run-web.sh" "$DEPLOY/deployment/mac-air/run-web.sh"

if [[ ! -f "$DEPLOY/dist/server/__vite_rsc_assets_manifest.js" ]]; then
  echo "ABORT: deployed RSC assets manifest missing" >&2
  exit 1
fi
echo "==> Deployed manifest:"
head -1 "$DEPLOY/dist/server/__vite_rsc_assets_manifest.js"

# 4. Restart and verify locally.
echo "==> Restarting com.wyx.web"
launchctl kickstart -k gui/$(id -u)/com.wyx.web
ready=0
for attempt in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
  if curl -fsS -m 5 http://127.0.0.1:3000/platform -o /tmp/wyx-deploy-platform.html; then ready=1; break; fi
  sleep 1
done
if [[ $ready -ne 1 ]]; then
  echo "ABORT: com.wyx.web did not become ready after restart" >&2
  exit 1
fi
python3 - <<'PY'
import re, subprocess, sys
html = open('/tmp/wyx-deploy-platform.html').read()
urls = sorted(set(re.findall(r'/assets/[A-Za-z0-9_.\-]+\.(?:js|mjs|css)(?:\?v=[A-Za-z0-9_.\-]+)?', html)))
print(f'    platform HTML references {len(urls)} assets')
unversioned = [u for u in urls if '?v=' not in u]
if unversioned:
    print('    FAIL unversioned:', unversioned, file=sys.stderr)
    sys.exit(1)
failed = []
for url in urls:
    r = subprocess.run(['curl','-s','-m','10','-o','/dev/null','-w','%{http_code}',
                        'http://127.0.0.1:3000'+url], capture_output=True, text=True)
    if r.stdout.strip() != '200':
        failed.append((url, r.stdout.strip()))
print(f'    local asset check: {len(urls)-len(failed)}/{len(urls)} 200')
for url, code in failed:
    print(f'    FAIL {code} {url}', file=sys.stderr)
sys.exit(1 if failed else 0)
PY

python3 - <<'PY'
import subprocess, sys
def head(url):
    r = subprocess.run(['curl','-s','-m','10','-D','-','-o','/dev/null',
                        'http://127.0.0.1:3000'+url], capture_output=True, text=True)
    return r.stdout.lower()
platform = head('/platform')
miss = head('/assets/definitely-missing-from-deploy.js')
html = open('/tmp/wyx-deploy-platform.html').read()
import re as _re
first_asset = _re.search(r'/assets/[A-Za-z0-9_.\-]+\.(?:js|mjs|css)(?:\?v=[A-Za-z0-9_.\-]+)?', html)
asset_ok = head(first_asset.group(0)) if first_asset else ''
ok_platform = 'cache-control: no-store' in platform
ok_miss = 'cache-control: no-store' in miss and 'cdn-cache-control: no-store' in miss
ok_asset = 'cdn-cache-control: no-store' in asset_ok
print(f'    /platform no-store: {ok_platform}; asset 404 no-store: {ok_miss}; asset 200 CDN no-store: {ok_asset}')
if not (ok_platform and ok_miss and ok_asset):
    print('    FAIL: origin header guard is not active', file=sys.stderr)
    sys.exit(1)
PY

# 5. Verify the public path too; retries cover transient edge PoP misses.
echo "==> Verifying public platform and versioned assets"
python3 - <<'PY'
import os, re, subprocess, sys, time
from urllib.parse import urlparse
host = os.environ.get('PUBLIC_HOST','https://www.wyxbionexus.com').rstrip('/')
hostname = urlparse(host).hostname or 'www.wyxbionexus.com'

# Use the authoritative Cloudflare answer for verification. Local resolvers can
# briefly keep the old parking A records after a nameserver cutover.
edge_ip = None
for ns in ('audrey.ns.cloudflare.com','marvin.ns.cloudflare.com'):
    r = subprocess.run(['dig','+short',f'@{ns}',hostname,'A'],
                       capture_output=True, text=True)
    candidates = [line.strip() for line in r.stdout.splitlines()
                  if re.fullmatch(r'\d+\.\d+\.\d+\.\d+', line.strip())]
    if candidates:
        edge_ip = candidates[0]
        break
print('    authoritative edge IP:', edge_ip or 'unavailable')

def curl(args):
    cmd = ['curl','-s','--tlsv1.2','--noproxy','*','-m','45']
    if edge_ip:
        cmd += ['--resolve',f'{hostname}:443:{edge_ip}']
    return subprocess.run(cmd + args, capture_output=True, text=True)

r = curl([host+'/platform','-o','/tmp/wyx-deploy-public.html','-w','%{http_code}'])
if r.stdout.strip() != '200':
    print('    FAIL /platform', r.stdout.strip() or 'no response', file=sys.stderr); sys.exit(1)
print('    using public host:', host)

# A second cloudflared connector on the same tunnel serves whatever build that
# machine happens to hold. Cloudflare load-balances between connectors, so /platform
# can look healthy on one request and return a stale HTML snapshot or a bare 404 on
# the next. Our origin stamps every response, so a missing marker is a reliable
# signal that a stale origin is still taking traffic. (Seen 2026-11-15: a 2026.7.3
# connector served an older build alongside the current 2026.11.0 connector.)
origin_samples = 6
origin_bad = 0
for attempt in range(origin_samples):
    h = curl([host+'/platform','-D','-','-o','/dev/null','-H',
              'User-Agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) '
              'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'])
    if 'x-wyx-origin: mac-air' not in h.stdout.lower():
        origin_bad += 1
print(f'    origin marker check: {origin_samples-origin_bad}/{origin_samples} responses from mac-air')
if origin_bad:
    print('    FAIL: another cloudflared connector is serving this tunnel (stale build).',
          file=sys.stderr)
    print('    Run "cloudflared tunnel info <tunnel-id>"; rotate the tunnel secret and',
          file=sys.stderr)
    print('    clean up the stale connector before deploying.', file=sys.stderr)
    sys.exit(1)

html = open('/tmp/wyx-deploy-public.html').read()
urls = sorted(set(re.findall(r'/assets/[A-Za-z0-9_.\-]+\.(?:js|mjs|css)(?:\?v=[A-Za-z0-9_.\-]+)?', html)))
print(f'    public HTML references {len(urls)} assets')
missing = [u for u in urls if '?v=' not in u]
failed = []
warnings = []
for url in urls:
    code = ''
    for attempt in range(5):
        r = curl([host+url,'-o','/dev/null','-w','%{http_code}'])
        code = r.stdout.strip()
        if code == '200':
            break
        time.sleep(2)
    if code != '200':
        # A cache-busting request that succeeds means the origin is healthy and
        # only the edge entry is stale; do not abort an otherwise good deploy.
        probe = curl([host+url+f'&diag={time.time_ns()}','-o','/dev/null','-w','%{http_code}'])
        if probe.stdout.strip() == '200':
            warnings.append(f'{url} (edge cache stale; origin 200)')
        else:
            failed.append((url, code))
print(f'    public asset check: {len(urls)-len(failed)}/{len(urls)} 200')
for warning in warnings:
    print(f'    WARN {warning}')
for url, code in failed:
    print(f'    FAIL {code} {url}', file=sys.stderr)
sys.exit(1 if (failed or missing) else 0)
PY

rm -rf "$DEPLOY/dist/server.old" 2>/dev/null || true
echo "==> Deploy complete"
exit 0
