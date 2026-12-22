---
name: job-tracker-web
description: How to change the Job-Tracker web app (index.html + Supabase + prebuilt tailwind.css + installable app) safely, so it keeps working on phones and computers. Use this skill for ANY change to this repo's page — new features, new or renamed buttons/labels/text, layout or colour tweaks, chat or job-card changes, popups, mobile/iPhone/Android problems, speed problems, photos, reset, Supabase SQL — and also when the request is in Thai, e.g. "แก้หน้าเว็บ", "เพิ่มปุ่ม", "เปลี่ยนชื่อ", "ใช้บนมือถือไม่ได้", "ปุ่มหาย", "หน่วง", "อัปเดตเว็บจริง", even if the user doesn't mention files, CSS, tests or deployment.
---

# Changing the Job-Tracker web app

The whole app is one file, `index.html` (HTML + inline JS), styled by a prebuilt `tailwind.css`, backed by Supabase
(tables `jobs`, `chat_messages`, `online_users`, `system_alerts`, photos in Storage bucket `job-media`), hosted on
GitHub Pages from `main`, and installable as an app (`manifest.webmanifest`, `sw.js`). Real staff use it all day on
phones (Android and iPhone) and computers, often several devices at once. A change that looks fine on a laptop can hide
a button on a phone, and a change that works alone can break real-time sync between devices — this workflow exists
because both have happened. The 3D hall is a separate page in `hall/` (table `event_plans`), loaded only when its button
is pressed.

Before a bigger change (sync, photos, reset, SQL, service worker), read `references/architecture.md`.

## Workflow

1. **Work on the session's development branch**, never directly on `main`. `main` is the live site.

2. **Make the change in `index.html`** (or `supabase-setup.sql`, `sw.js`, …). Keep every existing feature working.
   Follow the patterns in `references/architecture.md` (escape HTML, keyed rendering, optimistic updates, no photos
   inside broadcasts).

3. **If you added or changed any Tailwind class, rebuild the CSS**:
   `bash .claude/skills/job-tracker-web/scripts/build-css.sh`
   The page uses a prebuilt `tailwind.css`, not the live CDN, so a class that isn't in the file simply has no effect.
   Classes must appear as complete strings in `index.html` (`'bg-rose-500'`, never `` `bg-${c}-500` ``), because the
   build scans the file's text. Commit `tailwind.css` together with `index.html`. (A GitHub Action also rebuilds it on
   `main`, but the live site would briefly be unstyled for the new classes.)
   **Then stamp the version** (after every change to `index.html` or `hall/`, last thing before the checks):
   `bash .claude/skills/job-tracker-web/scripts/stamp-version.sh`. It writes a short hash of the page into
   `<meta name="jt-build">` and `version.txt`. Phones that keep the app open fetch `version.txt` every 5 minutes and
   show a "มีเวอร์ชันใหม่ / โหลดใหม่" banner when it differs. Commit `version.txt` with `index.html`; `test19.js` fails if
   the stamp is stale.

4. **Check phones**: `node .claude/skills/job-tracker-web/scripts/mobile-check.js`
   It opens the app as iPhone SE/13 and Android (portrait and landscape), opens every popup and the team chat, and
   fails if any button or field sticks out past the screen edge or is covered by something. Add `<folder>` as the
   second argument to save screenshots, and look at a few. Common causes and fixes:
   - a text input in a flex row pushing its Send button off screen → `min-w-0` on the input, `shrink-0` on buttons;
   - a toolbar that scrolls sideways hiding buttons → let it wrap/grid on phones (`grid grid-cols-3 sm:flex`);
   - a popup taller than the screen → popups (`id` ending in `Modal`) already scroll; keep that structure;
   - something covering popup buttons → popups are `z-40`, the chat bar `z-[35]`, notifications `z-50`.

5. **Check the computer layout didn't change by accident**:
   `node .claude/skills/job-tracker-web/scripts/desktop-diff.js` (compares with `HEAD`; pass another git ref to compare
   with something else, `--width=390` for phone width). Every listed difference should be one you intended.

6. **Run the behaviour tests**: `bash .claude/skills/job-tracker-web/scripts/run-tests.sh` (all, ~5 minutes) or name
   specific ones (`run-tests.sh test.js test3.js`). They run the real page against an in-memory Supabase with several
   simulated devices, so they never touch the user's real data. All must pass. A logged `PGRST202` error in test2 is
   expected (it simulates an outdated database). For a change that could affect speed, also run `node perf.js` in the
   scripts folder: a burst of 20 jobs should reach the other device in well under 0.5 s.
   For a change to polling, heartbeats or realtime subscriptions, also run `node usage.js`: it keeps 5 devices idle and
   projects a month of realtime messages and downloads against the free plan (2 million messages, 5 GB). Idle devices
   should cost about 0 realtime messages and about 1 KB a minute each.

7. **Commit and push the branch**, then **ask the user before merging to `main`** ("ให้รวมเข้า main ให้เว็บจริงอัปเดต
   เลยไหมครับ?"). Merging publishes to every user's phone, so it needs their go-ahead each time. After they agree:
   `git push origin HEAD:main` (fast-forward), then confirm the deploy finished:
   `gh api "repos/<owner>/<repo>/actions/runs?per_page=4" --jq '.workflow_runs[] | "\(.name) | \(.head_sha[0:7]) | \(.status) | \(.conclusion)"'`
   and look for `pages build and deployment | <sha> | completed | success`.

8. **Tell the user in Thai**, briefly: what changed, what was checked (phones, computer, tests), and that they should
   refresh the page once (or close and reopen the installed app).

## Never

- Never write test data to, or run `reset_all_workspace_data` against, the real Supabase project. Use the tests' mock.
- Never put the reset PIN or any service-role key in the page; the page only has the public publishable key.
- Never push to `main` without the user's go-ahead for that change.

## Talking with this user

The owner is Thai and not a programmer. Reply in Thai, plainly, with short steps they can follow (e.g. exact SQL to
paste into the Supabase SQL Editor, where to click in GitHub). Check work thoroughly before answering, fix exactly what
was asked, and mention anything else you noticed separately instead of silently changing it.
