#!/usr/bin/env bash
# A dedicated browser drives the loopback-only handoff and the delivery controls.
set -euo pipefail
cd "$(dirname "$0")/../.."
export OBHL_STRIPE_WALKTHROUGH="${1:-interactive}"
case "$OBHL_STRIPE_WALKTHROUGH" in
  interactive|verify|record) ;;
  *) echo 'Usage: bash scripts/payments/walkthrough.sh [interactive|verify|record]' >&2; exit 2 ;;
esac
if [ ! -d frontend/node_modules/vite ]; then npm --prefix frontend ci; fi
if ! node -e "require('playwright')" 2>/dev/null; then
  tools=$(mktemp -d)
  npm install --prefix "$tools" --no-audit --no-fund playwright@1.65.2
  export NODE_PATH="$tools/node_modules"
fi
if [ "$OBHL_STRIPE_WALKTHROUGH" = record ]; then
  export OBHL_WALKTHROUGH_OUTPUT="${OBHL_WALKTHROUGH_OUTPUT:-$(mktemp -d)}"
  echo "Recording and screenshots go to $OBHL_WALKTHROUGH_OUTPUT"
  node "$(node -p "require('node:path').join(require('node:path').dirname(require.resolve('playwright/package.json')), 'cli.js')")" install ffmpeg
fi
echo 'Starting the isolated practice gateway. Use the Chrome window it opens. Close that window to stop.'
bash scripts/payments/offline-stripe.sh
