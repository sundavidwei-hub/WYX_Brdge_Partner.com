#!/bin/zsh
set -eu

cd '/Users/Shared/WYX-Web-Demo'
exec /usr/bin/caffeinate -s \
  '/Users/davidsun/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node' \
  'node_modules/vinext/dist/cli.js' start --host 0.0.0.0 --port 3000
