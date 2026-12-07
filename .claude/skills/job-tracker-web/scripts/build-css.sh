#!/usr/bin/env bash
# Rebuild tailwind.css from the classes used in index.html (same version and options as the GitHub Action).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../../../.." && pwd)"
"$here/setup.sh" >/dev/null
cd "$repo"
"$here/node_modules/.bin/tailwindcss" -c tailwind/tailwind.config.js -i tailwind/input.css -o tailwind.css --minify 2>&1 | tail -1
git --no-pager diff --stat -- tailwind.css || true
