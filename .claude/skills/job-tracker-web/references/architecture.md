# How Job-Tracker is built (read before changing sync, photos, reset, SQL or the service worker)

## Files
| File | What it is |
|---|---|
| `index.html` | The whole app: markup, a `<style>` block, and inline scripts. Functions are global and called from `onclick`. |
| `tailwind.css` | Prebuilt Tailwind 3.4.19 output. Linked at the **end of `<head>`**, after the page's own `<style>`, so utilities win over custom CSS exactly as the old CDN did. If it fails to load, an `onerror` falls back to the CDN script. |
| `tailwind/` | Build config + input. `.github/workflows/build-css.yml` rebuilds `tailwind.css` on `main` when `index.html` changes. |
| `vendor/` | Libraries served from the site itself: `supabase.js` (supabase-js 2.120.0 UMD, loaded in `<head>`; if it fails, an `onerror` loads the same version from jsDelivr) and `motion.js`. Keep a library's licence next to it. To update supabase-js, copy `dist/umd/supabase.js` of the new npm version, change the version in the fallback URL too, and bump `VERSION` in `sw.js`. |
| `manifest.webmanifest`, `icons/`, `sw.js` | Installable app. `sw.js` is network-first for the site's own files (always fresh when online, cached copy when offline or >4 s), cache-first for the CDN fallbacks (supabase-js, Google Fonts), and never touches Supabase traffic. Bump `VERSION` in `sw.js` if you change what it caches. |
| `version.txt` + `<meta name="jt-build">` | The page's version, written by `scripts/stamp-version.sh` (hash of `index.html`). An open page fetches `version.txt` from the site (not Supabase) after 20 s, every 5 min while visible, on return to the app and when back online; a different value shows the "มีเวอร์ชันใหม่" banner (`checkForNewVersion`, `showUpdateBar`). "โหลดใหม่" waits for jobs/photos still being sent, fetches the new page first so the service worker caches it, then reloads. Only changes to `index.html` change the version, so pushing docs or SQL shows no banner. |
| `supabase-setup.sql` | Re-runnable setup for the user's Supabase project (tables, RLS, grants, reset function, numbering trigger, Storage bucket, realtime, cleanup). The user runs it themselves in the SQL Editor. |
| `.github/workflows/keep-alive.yml` | Reads one row every 3 days so the free Supabase project isn't paused. |

## Data and Supabase
- Tables `jobs`, `chat_messages`, `online_users`, `system_alerts`: `id text`, `data jsonb` (the record), `created_at`.
  The user's real project has `created_at` as **bigint (epoch ms)** — SQL must not assume timestamptz.
- The page uses the public publishable key (`sb_publishable_…`), so RLS is the only protection: anon may select/insert/
  update jobs, select/insert chat and alerts, full access to online_users; no deletes on jobs/chat.
- anon statements time out after ~3 s; Supabase requires a `WHERE` on deletes (`where true`); objects are reached via
  the Data API, so after DDL run `notify pgrst, 'reload schema'`. The `private` schema is not exposed.
- **Reset**: `rpc('reset_all_workspace_data', { p_pin })` returns `'ok' | 'invalid_pin' | 'locked'` (5 wrong tries in
  10 min → locked). It archives jobs+chat to `private.reset_archive` (kept 7 days) then deletes. PIN lives in
  `private.app_settings` (default `9999`). Restore: `select private.restore_last_reset();` (owner runs it).
- **Job numbers**: trigger `jobs_assign_number` (BEFORE INSERT) sets `seqNumber`/`jobLabel` from `private.job_counters`;
  the page shows a local number instantly, then adopts the database's number (`adoptServerJobNumber`).
- **Photos**: new photos are uploaded to bucket `job-media` (`media/<yyyy-mm-dd>/…`, avatars at `avatars/<sha256>`)
  by `uploadMediaDataUrl`; rows keep only the link. If Storage is missing or an upload fails, the photo stays inside the
  row as a data URL (nothing is lost). The sender keeps showing its own copy (`localMediaPreview`) so nothing flickers.
  Old rows may still contain base64 photos; everything that displays images goes through `safeMediaSrc`/`safeImgSrc`.

## Real-time sync (the part that breaks most easily)
- Two channels: a broadcast/presence bus (`jt-instant-bus`) for instant updates between devices, and `postgres_changes`
  as the durable source. Every change is broadcast first, then written; receivers dedupe by id/`updatedAt`.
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
- `pendingWriteOps` / `pendingChatOps` suppress echoes of our own writes for ~1.5 s.
- Quota-aware background work (free plan: 2 M realtime messages, 5 GB egress a month, shared by all devices):
  the 12 s background check asks only for count + latest (`pollJobsIfChanged` / `pollChatIfChanged`, with
  `Prefer: count=exact`) and fetches heads only when that differs from local state, plus every 3 min. Online status:
  DB heartbeat every 30 s (`ONLINE_HEARTBEAT_MS`), no `postgres_changes` subscription on `online_users`, presence is
  re-tracked only when this device's entry is missing (`ensurePresenceTracked`). The socket heartbeat (15 s,
  `heartbeatCallback('ok')`) is what keeps the watchdog from rebuilding channels during quiet periods.
- Jobs/chat that arrived live from another device (`recentJobArrivals` / `recentChatArrivals`) are kept by the 12 s
  background check for up to 60 s even if the database doesn't have them yet (sender still uploading the photo), and
  a newer live update isn't rolled back by an older server snapshot. Without this, photo messages vanished on other
  devices for a few seconds.
- Rendering is incremental: job cards are keyed (`buildJobCardHtml` + a content signature), chat messages are keyed
  (`buildChatMessageHtml`); stats use `setHtmlIfChanged`. Re-rendering everything on each event made busy days lag —
  keep updates targeted.
- Device backup: IndexedDB per item via `createLocalBackup` (`jobsBackup`, `chatBackup`), debounced; restored on start
  so the app opens with data even offline.
- Always escape user text with `escapeHtml`, and pass values into inline handlers with `jsArg`.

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
