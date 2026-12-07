#!/usr/bin/env bash
# One-time setup for the checks: installs the Supabase library (served to the page by the mock)
# and the Tailwind CLI next to these scripts. Playwright + Chromium come from the environment.
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -d node_modules/@supabase/supabase-js ] || [ ! -d node_modules/tailwindcss ]; then
  npm install --no-audit --no-fund --silent
fi
node -e "require('playwright')" 2>/dev/null || { echo "Playwright is not available: install it (npm i -g playwright) and its Chromium first"; exit 1; }
echo "setup ok"
