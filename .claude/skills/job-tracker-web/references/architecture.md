# How Job-Tracker is built (read before changing sync, photos, reset, SQL or the service worker)

## Files
| File | What it is |
|---|---|
| `index.html` | The whole app: markup, a `<style>` block, and inline scripts. Functions are global and called from `onclick`. |
| `hall/` | The 3D hall and its setup screen, a separate page loaded only when its button is pressed. See "3D hall" below. |
| `tailwind.css` | Prebuilt Tailwind 3.4.19 output. Linked at the **end of `<head>`**, after the page's own `<style>`, so utilities win over custom CSS exactly as the old CDN did. If it fails to load, an `onerror` falls back to the CDN script. |
| `tailwind/` | Build config + input. `.github/workflows/build-css.yml` rebuilds `tailwind.css` on `main` when `index.html` changes. |
| `vendor/` | Libraries served from the site itself: `supabase.js` (supabase-js 2.120.0 UMD, loaded in `<head>`; if it fails, an `onerror` loads the same version from jsDelivr) and `motion.js`, plus the 3D hall's `three.js`, `xlsx.js` and `libredwg/` (see `vendor/README.md`). Keep a library's licence next to it. To update supabase-js, copy `dist/umd/supabase.js` of the new npm version, change the version in the fallback URL too, and bump `VERSION` in `sw.js`. |
| `manifest.webmanifest`, `icons/`, `sw.js` | Installable app. `sw.js` is network-first for the site's own files (always fresh when online, cached copy when offline or >4 s), cache-first for the CDN fallbacks (supabase-js, Google Fonts), and never touches Supabase traffic. Bump `VERSION` in `sw.js` if you change what it caches. |
| `version.txt` + `<meta name="jt-build">` | The page's version, written by `scripts/stamp-version.sh` (hash of `index.html` and `hall/`). An open page fetches `version.txt` from the site (not Supabase) after 20 s, every 5 min while visible, on return to the app and when back online; a different value shows the "มีเวอร์ชันใหม่" banner (`checkForNewVersion`, `showUpdateBar`). "โหลดใหม่" waits for jobs/photos still being sent, fetches the new page first so the service worker caches it, then reloads. Only changes to `index.html` or `hall/` change the version, so pushing docs or SQL shows no banner. |
| `supabase-setup.sql` | Re-runnable setup for the user's Supabase project (tables, RLS, grants, reset function, numbering trigger, Storage bucket, realtime, cleanup). The user runs it themselves in the SQL Editor. |
| `.github/workflows/keep-alive.yml` | Reads one row every 3 days so the free Supabase project isn't paused. |

## Data and Supabase
- `event_plans` (read-only for everyone): row `plan` holds the 3D hall's booths (see "3D hall"), row `files` the list of
  booth drawings (see "Booth drawings").
- Tables `jobs`, `chat_messages`, `online_users`, `system_alerts`: `id text`, `data jsonb` (the record), `created_at`.
  The user's real project has `created_at` as **bigint**, and in `jobs` and `chat_messages` it is **0 in every row**
  (default 0, nothing sets it). Never sort or filter these two by `created_at`: use `data->>createdAt` (jobs) and
  `data->>timestamp` (chat). Sorting by it once put the newest jobs at the bottom after loading, and would have left the
  newest ones out past 500 jobs or 180 messages. The tests' mock stores 0 there too (`ZeroTimeRows` in `mock.js`).
- Past `JOBS_FETCH_LIMIT` (500) jobs, `fetchJobs` also asks for every job that is still open, so an old open job never
  disappears. `jobsPollSeen` keeps a change to an old job that isn't loaded from costing a full list every 12 s.
- The page uses the public publishable key (`sb_publishable_…`), so RLS is the only protection: anon may select/insert/
  update jobs, select/insert chat and alerts, full access to online_users; no deletes on jobs/chat.
- anon statements time out after ~3 s; Supabase requires a `WHERE` on deletes (`where true`); objects are reached via
  the Data API, so after DDL run `notify pgrst, 'reload schema'`. The `private` schema is not exposed.
- **Reset**: `rpc('reset_all_workspace_data', { p_pin })` returns `'ok' | 'invalid_pin' | 'locked'` (5 wrong tries in
  10 min → locked). It archives jobs+chat to `private.reset_archive` (kept 7 days) then deletes. PIN lives in
  `private.app_settings` (default `9999`). Restore: `select private.restore_last_reset();` (owner runs it).
- **Every function that checks the PIN goes through `private.pin_check`.** A wrong try only counts if it can be written
  down, and the Data API runs `GET /rpc/...` in a read-only transaction. A function that answers "right PIN" without
  writing would therefore let anyone guess forever, so `pin_check` answers `locked` in a read-only transaction. It also
  takes a lock, so guesses sent at the same moment are counted one by one.
- **Job numbers**: trigger `jobs_assign_number` (BEFORE INSERT) sets `seqNumber`/`jobLabel` from `private.job_counters`;
  the page shows a local number instantly, then adopts the database's number (`adoptServerJobNumber`).
- **Photos**: new photos are uploaded to bucket `job-media` (`media/<yyyy-mm-dd>/…`, avatars at `avatars/<sha256>`)
  by `uploadMediaDataUrl`; rows keep only the link. If Storage is missing or an upload fails, the photo stays inside the
  row as a data URL (nothing is lost). The sender keeps showing its own copy (`localMediaPreview`) so nothing flickers.
  Old rows may still contain base64 photos; everything that displays images goes through `safeMediaSrc`/`safeImgSrc`.
- **Photo sharpness**: every attached photo (job, closing, both chats) goes through `compressPhoto`: about 3 million pixels
  (`PHOTO_KEEP_PIXELS`, e.g. 2000x1500 or 1500x2000), never narrower than 1280 px, JPEG 0.85, roughly 300-700 KB. Smaller
  pictures keep their size. It can't add detail: LINE shrinks photos to about 1706x960, and a preview copied from a chat
  is only about 500 px, so `noteSmallPhoto` tells the sender when the longer side is under 800 px.
  - The upload may take up to 60 s, by the total size of everything sent together (`mediaUploadLimitMs`; team chat passes
    the total itself, because each photo is its own message). `LIVE_ARRIVAL_GRACE_MS` (90 s) must stay well above that,
    or a job still sending its photos disappears from the other devices.
  - When the upload fails, the row gets a lighter copy (`lighterPhoto`: 1280 px, 0.8), because a full-size data URL would
    take as long again to send and fill the database.
  - Thumbnails load the full file, so lists of photos need `loading="lazy"`.
  - The photo viewer (`#lightboxModal`) zooms up to 6x with `setPhotoZoom`, which uses the CSS properties `scale` and
    `translate`; the opening animation uses `transform`, so the two don't fight. Fingers may land anywhere in the viewer
    (a wide photo is a thin strip on a phone); turning the phone shows the whole photo again.

## Real-time sync (the part that breaks most easily)
- Two channels: a broadcast/presence bus (`jt-instant-bus`) for instant updates between devices, and `postgres_changes`
  as the durable source. Every change is broadcast first, then written; receivers dedupe by id/`updatedAt`.
- **A save that fails** is undone: `fetchSingleJob(id, failedAt)` puts the database's version back even though the local
  one is newer, and a `sync` broadcast tells the other devices, which already showed the change. Without `failedAt` a job
  that arrived live in the last 90 s keeps its newer local version (its sender is still uploading).
  With no signal it keeps trying every few seconds until the database answers or the job changes. After
  `LIVE_ARRIVAL_GRACE_MS` the normal background check would put it right anyway.
- **Never broadcast photo data**: `makeLightweightJobForBroadcast` strips data-URL images; receivers mark the job
  incomplete and fetch it after `job_media_ready`. Links are fine to broadcast.
- **Who has read a chat** (`chat_reads`, "ใครอ่านแล้ว" in `index.html`): one row per person per thread with a "read up
  to" position, never one per message. Thread `team` = timestamp of the newest message seen; a job id = number of notes
  seen (notes have no id and are append-only). Read-only for the page; writes go through RPC `mark_chat_reads`, which
  never moves a position back. Devices tell each other with one batched `chat_read` broadcast; the table is not in the
  realtime publication and is fetched on start, reconnect and every 3 minutes (only rows changed since last time).
  A thread counts as read only when its newest message is really visible on screen for about 0.7 s (`rdOnScreen`,
  `messageOnScreen`). Labels are patched in place by `paintReads`; reads must never change a job card's render key.
- Job edits go through `optimisticUpdateJob(jobId, mutator, actionType)`: applies locally, broadcasts, then a per-job
  queue reads the latest row, re-applies the mutator and writes with compare-and-swap on `data->>updatedAt`
  (retries on conflict, falls back to a plain update if the server rejects the filter). Mutators must be pure and may
  return `null` to mean "nothing to do" (e.g. someone else already accepted).
- **Rebuilding the channels after a lost signal** (`buildRealtimeChannels`): each retry leaves its join in the library's
  `sendBuffer`, and all of them used to go out together when the signal came back (18 joins in one second), so the
  server refused the connection for good ("Too many joins on this socket"). The buffer is emptied while the socket is
  down, and a refusal like that (`noteRealtimeRefusal`) stops the library's own retry and opens a new connection
  (after `disconnect()` has really finished: its late clean-up would stop the new connection's heartbeat).
  `test27.js` plays both cases with `mock.rt` (`down`, `onJoin`, `joins`).
- `pendingWriteOps` / `pendingChatOps` suppress echoes of our own writes for ~1.5 s. Take a mark away only with
  `releasePendingWrite(jobId, stamp)`: a newer save of the same job may still be uploading its photo.
- **A job can be on every screen before it is in the database** (its sender is still uploading the photo). An update of
  a row that isn't there answers "success" with 0 rows, so an accept or a note made in that time used to vanish.
  `optimisticUpdateJob` now waits for the row (`JOB_ROW_WAIT_MS`, 90 s) and tells the person if it never comes.
- With no signal, everything keeps trying for 90 s: new jobs and chat messages through `saveWithPatience`
  (`SAVE_WAIT_MS`), changes to a job inside `optimisticUpdateJob` (`JOB_ROW_WAIT_MS`, counted from the press, so a queue of
  changes gives up together). Both must be patient: when only the new job was, a job cancelled before it could be sent
  came back as a live job. A real refusal from the database (`isPassingError` false) stops at once.
- An error without a code means "no answer", not "not saved": read again before writing again. "Already there" (23505)
  and `wasSaved` (our stamp or our note is in the row) count as saved. Only a PGRST1xx error may switch the conditional
  update off (`conditionalWriteDisabled`); a blind update overwrites what someone else wrote meanwhile.
- During a reset, saves wait until it is over and then save only what was made after it. Local photos in a change are
  swapped for links just before the write (the edit window holds the photo of a job that is still uploading).
- A photo upload cut by a lost signal is tried again until its time limit, and once more when the database answers again
  (`sendMedia`: `links` replace the photo for good, `inline` smaller copies are used only in the row being written). A
  photo ends up inside a row only when files can't be sent while the database works.
- When a job has several changes waiting, neither the first one's result nor its echo (`ownJobRevs`) replaces the card.
- A mutator runs again when the upload is done, so it runs as the person who pressed (`actor`), even after a logout.
- Live events alert only when someone is logged in (`isFromOthers`): the channels are open on the login page too.
- Quota-aware background work (free plan: 2 M realtime messages, 5 GB egress a month, shared by all devices):
  the 12 s background check asks only for count + latest (`pollJobsIfChanged` / `pollChatIfChanged`, with
  `Prefer: count=exact`) and fetches heads only when that differs from local state, plus every 3 min. Online status:
  DB heartbeat every 30 s (`ONLINE_HEARTBEAT_MS`), no `postgres_changes` subscription on `online_users`, presence is
  re-tracked only when this device's entry is missing (`ensurePresenceTracked`). The socket heartbeat (15 s,
  `heartbeatCallback('ok')`) is what keeps the watchdog from rebuilding channels during quiet periods.
- Jobs/chat that arrived live from another device (`recentJobArrivals` / `recentChatArrivals`) are kept by the 12 s
  background check for up to 90 s even if the database doesn't have them yet (sender still uploading the photo), and
  a newer live update isn't rolled back by an older server snapshot. Without this, photo messages vanished on other
  devices for a few seconds.
- Rendering is incremental: job cards are keyed (`buildJobCardHtml` + a content signature), chat messages are keyed
  (`buildChatMessageHtml`); stats use `setHtmlIfChanged`. Re-rendering everything on each event made busy days lag —
  keep updates targeted.
- On 1280 px and up the cards are placed in 2-3 columns by `jobWall` (after the list is updated, never by reading the layout
  of every card). See "Wide screen" in `design-system.md` before touching card positions, heights or the width of the page.
- Device backup: IndexedDB per item via `createLocalBackup` (`jobsBackup`, `chatBackup`), debounced; restored on start
  so the app opens with data even offline.
- Always escape user text with `escapeHtml`, and pass values into inline handlers with `jsArg`.

## Booth names and used items
- Booth names live in `line-parse.js`: `normalizeBooth` gives the name people see (`c 08.1` → `C08.1`; the dot and the
  dash between digits must stay, C2.2 is not C22), `boothId` groups spellings (C2.2 = C02.2, B2 = B02), `boothMatches`
  searches. A tap on a booth sets the search box with `setBoothSearch`, which means "this booth only" until someone
  types in it. A phone may still have the old cached `line-parse.js`, so `index.html` has a short fallback.
- Dates in text: `findDate` in `line-parse.js` reads both LINE messages and the typed box (`parseThaiDate` in `index.html`
  only leaves out `วันนี้`). Any date found in the typed box turns the job into an appointment, which hides an urgent job
  until that time, so a wrong date matters. `test-line-parse.js` holds about 50 example sentences; add one for every fix.
  - No year: at most 60 days back, otherwise ahead (`2/1` on 30 Dec is next year). Only a day, more than 7 days ago: next
    month. Two-digit years from 40 up are Buddhist.
  - A number after a month name is a year only if it is within one year of today (`2 ม.ค. 10:00` once became the year 2010).
  - `HB2/4` is a booth and `ท่อ 1/2` a size, not dates, but `ท่อ 25/1` and `TV 25/1` are dates. A filter that is too wide
    silently sets the appointment to today.
  - Dates of what already happened (`แจ้งเมื่อ 3/1`, `ไฟดับตั้งแต่ 10 ม.ค.`) are skipped and the next one is read.
- Used items (`USED_ITEM_CHIPS`): breakers have `ask: true`, so a tap opens `#closeUsedAsk` and the type (Power, Lighting
  or NCC = our own main) becomes part of the name (`Ⓑ 60/T Power`). Cards, booth history, LINE and CSV show it without
  extra code. Older jobs have no type. When the question closes, the chips slide up under the finger, so `holdUsedBox`
  ignores taps in the box for 0.4 s; without it a double tap added the wrong item.

## 3D hall ("ฮอลล์ 3D", folder `hall/`)

The button `#btnHall3d` calls `openHall()` in `index.html`, which fetches `hall/hall.html` and puts it in an iframe's
`srcdoc` over the page. Nothing in `hall/` or its libraries is downloaded before that.

- **Never point an iframe or link at `hall/hall.html`.** The service worker keeps every navigation as the start page
  (`./`), so the hall would replace the app on that phone. In a `srcdoc` page, addresses count from the site's root:
  `hall/app.js`, `vendor/three.js`.
- **The bridge is `window.JTHall`** in `index.html`. The hall reads a plain copy of the jobs about once a second and can
  write one thing: `setPit` (Electrical only), through `optimisticUpdateJob`, as `job.pits = { booth: { p, by, t } }`.
  The hall itself has no realtime channel.
- **Plan**: table `event_plans`, row `plan`, `data = { id, name, ev, recheck }`. Everyone may read it. It is written
  only by RPC `save_event_plan(pin, base, plan, draft)`, which checks the reset PIN and answers `conflict` when someone
  saved in between. `open_event_plan(pin)` returns the draft (kept in `private.event_plan_history`). Reset clears the
  plan. The last plan is kept on the device in `jt_hall_plan`; an open hall asks only for the plan's id once a minute.
- **Setup** (`hall/setup-ui.js`): PIN, choose the DWG/DXF and the Excel, check what does not match, save. The files are
  read in a web worker on the device (`hall/setup/`) and never uploaded. DWG needs about 2.5 MB of library.
- **Finding a job's booth**: `hall/where.js` (tests in `test-hall-where.js`). It never picks a booth with other digits or
  letters than what was typed; anything it had to guess is labelled in the job's details.
- **Back button**: opening the hall reserves 3 history steps, so Android's Back closes one layer at a time (setup or
  job, then the hall) and never leaves the app.
- Files are requested with `?v=<jt-build>` (libraries: `?v=<library version>`, so change it when a library changes). The
  service worker serves the stored copy of that version without asking the site again, and deletes older versions. It
  stores a file of `hall/` only while `version.txt` still equals that version: a page left open over a release would
  otherwise mix new files into its old set. If the hall fails because the page is older than the site, it asks to reload.
- **Phones take WebGL memory back** when the app sits in the background. `lost()` in `hall/app.js` builds the scene again
  by itself (at most twice a minute, then a button). A canvas can't be used twice, so `hallUp()` always starts from a
  fresh one.
- **Leaving the hall for something else** (a tapped notification, "open job") goes through `leaveHall()`, which stays when
  a plan in the setup is not saved yet.
- Client plans, booth names and real files never go in this public repository. Tests make their own event with
  `scripts/hall-sample.js`.

## Booth drawings (แบบติดตั้ง / แบบหลุมไฟ)

Booths with an installation or pit drawing show it on their job cards (`jobDrawHtml`) and in the 3D hall (small paper on
the booth, button in the booth's details, list of all booths that have one). Both open the same viewer, `#drawView`.

- **Data**: `event_plans` row `files`, `data = { id, names: [every booth on the plan], files: { booth: [{ k: 'install' |
  'pit', t: title, note?, p: [[path, width, height], ...] }] } }`. Change `id` whenever the content changes: devices ask
  only for the id (at start and every 10 minutes) and download the list when it differs. The last list is kept in
  `jt_booth_files`. Paths must look like `media/YYYY-MM-DD/<random>.jpg` in bucket `job-media`.
- **After changing the plan** (booths renumbered or moved, or another event's files without a reset) make the list again:
  the drawings follow the booth's name, nothing checks that it is still the same booth.
- **Which booth a job belongs to** comes from `hall/where.js`, loaded only when there is a list. When it had to guess, the
  button is amber and asks to check the booth number.
- **Adding or changing drawings**: nobody uploads from the page. `scripts/booth-files.py prepare` turns PDFs and pictures
  into masked JPEGs and `files.json`; look at every picture, then `upload` (the owner's go-ahead first), then store
  `files.json` with SQL. Phone numbers, e-mail, addresses and tax numbers must be covered: the bucket is public. Keep the
  config, the drawings and the output outside the repository.
- **Reset** clears both rows (they are in the reset archive) and the pictures go with the other old media days. A new event
  needs a new list.

## Push notifications (pop up even when the app is swiped away)
- A device that turns them on is saved with `save_push_subscription` into `private.push_subscriptions` (name, role,
  endpoint). Database triggers on `jobs`, `chat_messages`, `system_alerts` (and a cron for appointments/late jobs)
  queue `private.push_events` and call the Edge Function `send-push` through `pg_net`; it picks recipients by
  name/role and drops endpoints the push service reports gone (404/410). Check `net._http_response` for its results.
- Logout removes the device (`delete_push_subscription`); the next login saves it again. Save waits for that delete
  to finish (`pushForgetPending`), otherwise a quick logout→login on a slow network lost the device.
- The page saves the device again on every app open/login and after 30+ minutes in the background (not more than
  once per 10 minutes), so a device the database lost comes back by itself.
- iPhone/iPad: only an app added to the home screen can get push (iOS 16.4+); Safari tabs and the home-screen app
  have separate storage and logins.
- `sw.js` hides a pushed notification when the app is open and focused (`quietIfOpen`): the page shows its own banner.

## Layout rules learned the hard way (phones)
- Up to 1279 px the page has its own dark look: see "Phone look" in `design-system.md` before touching colours, cards or motion.
- Header toolbar: `grid grid-cols-3` on phones, single row (`sm:flex`) on computers; header is sticky only on `sm+`.
- Text inputs in flex rows need `min-w-0` (inputs don't shrink below ~270 px otherwise) and their buttons `shrink-0`.
- Popups: overlay `id="…Modal"`, `fixed inset-0 z-40 … flex items-center justify-center p-4`; a shared CSS rule makes
  any overlay scroll when its panel is taller than the screen. Team chat bar is `z-[35]` (below popups), toasts `z-50`.
- Use `text-base sm:text-sm` on inputs so iPhones don't zoom in when typing.

## Test tools (`scripts/`)
`mock.js` is an in-memory Supabase (REST, RPC, Storage, Realtime websocket incl. broadcast/presence) shared by all
browser contexts, so several simulated devices talk to each other. It serves the repo's files at `https://jt.local/`.
Every browser a test launches after loading `mock.js` goes through a local trap proxy that refuses all outside
connections, so nothing can reach the real Supabase project even if the mock misses a request (a request the browser
sends outside the page, such as a keepalive `fetch` or one made while a context is offline). A missed request for a
`supabase.co` host prints `LEAK blocked: <host>` and `run-tests.sh` fails. Keepalive fetches are answered in the page
with an empty reply. Requests refused while a test has switched a context offline are expected and only noted.
Tests call page functions directly (e.g. `submitNewJob()`, `acceptJob(id)`, `openCloseJobModal(id)`), so if you rename
a function, update the tests too. `perf.js` (CPU-throttled burst) and `soak.js` (long day + reconnect churn, checks for
memory/DOM leaks) are optional heavier checks.
