#!/usr/bin/env bash
# Stamp the app version: a short hash of index.html and hall/ goes into <meta name="jt-build"> and into version.txt.
# Phones that keep the app open compare the two and show the "new version" banner when version.txt changes.
# The hall's files are requested with ?v=<version>, so a new version also replaces the copies kept on the phones.
# Run it after every change to index.html or hall/, before committing (test19.js fails if you forget).
set -euo pipefail
node "$(cd "$(dirname "$0")" && pwd)/version.js" --write
