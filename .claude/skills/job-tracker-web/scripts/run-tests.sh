#!/usr/bin/env bash
# Run every behaviour test against the working copy of index.html (in-memory Supabase, no real data touched).
#   test.js   core features across 3 devices (jobs, chat, accept, close, sync, offline, mobile)
#   test2.js  edge cases (simultaneous notes, offline start, reload, appointment alert, failed reset)
#   test3.js  reset PIN checked by the database, unique job numbers
#   test4.js  photos stored in Supabase Storage + fallbacks, LINE share, cleanup on reset, picking several/broken/very tall photos
#   test5.js  installable app (manifest, icons, service worker, offline open)
#   test6.js  push notifications (enable/banner, save device, re-save on open/return, logout race, iPhone steps, service worker show/tap)
#   test-line-parse.js  reading a job copied/shared from LINE: booth, category, appointment time (no browser)
#   test7.js  sharing from LINE into the new-job form (paste, button, Android share menu, login, roles)
#   test8.js  list order: open jobs on top, closed jobs below by close time (latest first)
#   test-booth-items.js  booth history: reading added/removed items and quantities from job text (no browser)
#   test9.js  booth history popup: grouping, totals, status, search, CSV, LINE copy, live update, entry points
#   test10.js team-chat stickers: tray, send/receive live and after reload, fallback text, phone fit
#   test11.js report for PDF opens inside the app with photos, makes a real PDF file (share/download); motion effects keep the list correct
#   test12.js in-app notifications: banners + sound for new job/chat/accept/close/cancel, "ตามงาน" and late-job alert box, login/logout banners
#   test13.js login with LINE (LIFF, faked): name + profile picture from LINE, group still chosen, cancel/offline, shared devices
#   test14.js drag and drop from other apps: pictures + text go where dropped (form, chat, job card, edit/close popups), never sent by itself
#   test15.js used items at close: pre-filled from the job text, legend chips, saved on the job, card on every device, booth history ordered vs used
#   test16.js event plan on job cards: crop of the booth, main/nearest pit, full-plan popup, form hint, new plan on other devices, reset removes it, old database
#   test-plan-analyze.js  event plan reading on drawn plans: pit dots, used pits (rings + cables), grid and pit names, booth boxes, booth names (no browser)
# Usage: run-tests.sh [test.js test3.js ...]   (default: all). test2.js takes ~2 minutes (waits for an appointment alert).
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
"$here/setup.sh" >/dev/null || exit 1
cd "$here"
tests=("$@"); [ ${#tests[@]} -eq 0 ] && tests=(test-line-parse.js test.js test2.js test3.js test4.js test5.js test6.js test7.js test8.js test-booth-items.js test9.js test10.js test11.js test12.js test13.js test14.js test15.js test16.js test-plan-analyze.js)
failed=0
for t in "${tests[@]}"; do
  out=$(timeout 600 node "$t" 2>&1); code=$?
  summary=$(echo "$out" | grep -E "passed$" | tail -1)
  echo "== $t: ${summary:-no summary} (exit $code)"
  echo "$out" | grep -E "^FAIL" || true
  [ $code -ne 0 ] && failed=1
done
[ $failed -eq 0 ] && echo "ALL TESTS PASSED" || echo "SOME TESTS FAILED"
exit $failed
