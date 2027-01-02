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
#   test16.js header booth plan waits until the first job cards are on screen (faster first load on slow phones); logout before it starts
#   test17.js works with every outside CDN down (Supabase library is part of the site); installed-app colours match the page
#   test18.js login page with the crew badge: welcome back / switch user / back, group buttons, photo menu, badge swing,
#             sign-in flip-scan-stamp, logout mid-exit, phones/iPhone SE/computer/keyboard, reduced motion, LINE-only mode
#   test19.js "new version" banner: shows when a newer page is published, later / reload, fits a phone, no extra requests
#   test20.js computer page = the phone page on a wide screen: same parts and words, jobs in 2-3 steady columns, sticky form,
#             team chat at the right, search "/", keyboard, mouse drag never accepts a job, 120 jobs, phones unchanged
#   test21.js who has read: team chat + job chat, only when the newest message is really on screen, names sheet, reload,
#             offline, two devices of one person, database without the table
#   test-hall-where.js  3D hall: finding a job's booth in the plan from what staff typed (no browser)
#   test22.js 3D hall: button, setting up an event (PIN, plan + Excel), real jobs at their booths, live changes, open job,
#             phone Back button, real pit, two people editing the plan, reset, failed loading
#   test-booth-files.js  booth-files.py: contact details really covered, crop, turn, the list the page reads (no browser)
#   test23.js installation / pit drawings per booth: button on the job card, viewer (zoom, save, Back, failed picture),
#             3D hall (papers, button, list of all booths), reset, broken data
#   test24.js phone look (opening scene continues into the page): greeting + progress line, chips, cards per role, spark on accept,
#             all-closed finale, tab bar, every popup dark and readable, chat, phone <-> computer width, reduced motion, 320 px
#   test25.js sharp photos: pixels kept for wide/tall/long pictures, note about tiny pictures, time to upload, closing with a
#             slow photo, a save that fails, no upload possible, photo viewer (pinch, double tap, drag, mouse wheel, sideways phone)
#   test26.js phone look, everyday situations: nothing printed over the booth number, small delete buttons on photos, overdue alert
#              waits for the entrance, slow first load, a spark on every closed job
#   test27.js health check of 24 Dec 2026: live channels after a lost signal (no pile of old joins, a refused connection is replaced),
#              the ringing alert above an open photo, time wording
#   test28.js saves that overlap: accept/edit while the job's photo is still being sent, close right after accepting,
#              weak signal while sending a job or a chat message, logging out in the middle of a save, a quiet login page
#   test29.js no signal for longer than half a minute (accept, cancel before the job is sent), a lost answer, a reset
#              while something is still being saved, logging out right after accepting
#   test30.js computer page in the night look: every text readable against the pixels behind it (page, each kind of job, form, chat,
#              popups, alerts), late frame, long booth names, hover, light that rests, phone <-> computer width, empty and loading page
#   test31.js newest first although the real tables have created_at = 0 in every row: list order after loading, more than
#              500 jobs or 180 chat messages, typed dates around the end of a month or year; long links and colours on a phone
# Every test's browser goes through a trap proxy (mock.js) that refuses all outside traffic; a request for the real
# Supabase project that slips past the mock is printed as LEAK and fails the run.
# Usage: run-tests.sh [test.js test3.js ...]   (default: all). JT_ENGINE=webkit run-tests.sh ... = same tests in WebKit (iPhone). test2.js takes ~2 minutes (waits for an appointment alert).
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
"$here/setup.sh" >/dev/null || exit 1
cd "$here"
# JT_ENGINE=webkit runs every test in WebKit (Safari's engine on iPhone/iPad) through webkit-shim.js
if [ "${JT_ENGINE:-}" = "webkit" ]; then export NODE_OPTIONS="${NODE_OPTIONS:-} -r $here/webkit-shim.js"; echo "Engine: WebKit (iPhone/iPad Safari)"; fi
tests=("$@"); [ ${#tests[@]} -eq 0 ] && tests=(test-line-parse.js test.js test2.js test3.js test4.js test5.js test6.js test7.js test8.js test-booth-items.js test9.js test10.js test11.js test12.js test13.js test14.js test15.js test16.js test17.js test18.js test19.js test20.js test21.js test-hall-where.js test-booth-files.js test22.js test23.js test24.js test25.js test26.js test27.js test28.js test29.js test30.js test31.js)
failed=0
for t in "${tests[@]}"; do
  # test5/test6/test7 need the service worker (offline app, push, Android share menu). In WebKit, Playwright cannot pass
  # a service worker's requests through the mock, so the WebKit switch blocks it. test16 slows the CPU through Chromium's
  # own debugging protocol. These run in Chromium only.
  if [ "${JT_ENGINE:-}" = "webkit" ] && [[ "$t" =~ ^test(5|6|7|16)\.js$ ]]; then echo "== $t: skipped in WebKit (Chromium only)"; continue; fi
  out=$(timeout 600 node "$t" 2>&1); code=$?
  summary=$(echo "$out" | grep -E "passed$" | tail -1)
  echo "== $t: ${summary:-no summary} (exit $code)"
  echo "$out" | grep -E "^FAIL" || true
  [ $code -ne 0 ] && failed=1
  # a request for the real Supabase project slipped past the mock (blocked by the trap proxy in mock.js)
  if echo "$out" | grep -E "^LEAK"; then failed=1; fi
done
[ $failed -eq 0 ] && echo "ALL TESTS PASSED" || echo "SOME TESTS FAILED"
exit $failed
