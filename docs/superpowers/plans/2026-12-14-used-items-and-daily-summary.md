# Used items at close + daily summary card Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Technicians record the materials they actually used when closing a job (item 3), and Counter sends a
one-tap daily summary card image to the LINE group, reminded at 20:00 (item 2, option ข).

**Architecture:** Everything page-side lives in `index.html` (inline JS, prebuilt `tailwind.css`). Used items are
stored inside the job's existing `data` jsonb, so no schema change. The 20:00 push adds one branch to the existing
every-minute SQL job and one case to the `send-push` Edge Function's `logic.js`.

**Tech Stack:** Vanilla JS, Tailwind (prebuilt), Supabase (Postgres + pg_cron + Edge Function), Playwright tests
against the in-memory mock (`.claude/skills/job-tracker-web/scripts/mock.js`).

**Status 2026-12-14:** the owner dropped item 2 ("เอาออกทั้งหมด"). Task 3 was built, then reverted; Task 4 was
not built. Task 5 runs for items 3 only (no `#dailyCardModal`, no SQL or `send-push` change).

**Spec:** `docs/superpowers/specs/2026-12-14-daily-summary-and-used-items-design.md`

## Global Constraints

- No cable chip (owner: "ตัดสายไฟออก").
- Chips, in order: `Ⓑ 15/s`, `Ⓑ 30/s`, `Ⓑ 15/T`, `Ⓑ 30/T` (ชุด); `Socket 5A`, `Socket 15A`, `Socket 24 ชม.` (จุด);
  `Spotlight`, `Floodlight`, `Fluorescent` (ดวง); `CE` (หน่วย); `อื่น ๆ พิมพ์เอง…` (ชิ้น).
- Job fields: `usedItems: [{ name, qty, unit, src: 'job'|'tech' }]`, `usedNone: true`. Absent on older jobs.
- Never write to the real Supabase project during tests; SQL and `send-push` go live only after the owner's go-ahead.
- Every user-typed string shown in HTML goes through `escapeHtml`.
- New Tailwind classes appear as whole strings; rebuild with `bash .claude/skills/job-tracker-web/scripts/build-css.sh`.
- Reminder time 20:00 Thailand, window 20:00–20:09, once per day, only if a job was created that day.
- Push audience: role `กลุ่ม Counter`.

## Review Focus

1. Job text with no readable items, or a photo job: the used list starts empty, closing untouched saves no
   `usedItems` and the card shows nothing new (Task 1 test).
2. iPhone SE width (320 px): steppers and chips must not push past the popup edge (Task 5 mobile-check; Task 1 test
   asserts no horizontal overflow of `#closeUsedBox` at 320 px).
3. A day with zero jobs: card says "ยังไม่มีใบงานวันนี้", averages show "-", no `NaN` (Task 3 test).
4. Many open jobs: carry-over shows the first 6 then "+n" (Task 3 test with 9 open jobs → "+3").
5. A typed "อื่น ๆ" name with `<b>` in it is shown as text on the card, in booth history and other devices (Task 1
   and Task 2 tests).

---

### Task 1: Used-items editor in the close popup, saved on the job, shown on the card

**Files:**
- Modify: `index.html` (close modal markup near `#closeJobNote`; `openCloseJobModal`, `confirmCloseJob`; job card
  close box)
- Test: `.claude/skills/job-tracker-web/scripts/test15.js` (new; register in `run-tests.sh` list and header comment)

**Interfaces:**
- Produces: `USED_ITEM_CHIPS` (array of `{ name, unit, tone: 'r'|'b'|'g'|'n' }`), `defaultUsedItems(job) → Array`,
  `usedItemsText(job) → string` (`''` when nothing to show; `'ไม่ได้ใช้ของ'` when `usedNone`), state
  `closeUsedItems`, `closeUsedNone`. DOM: `#closeUsedBox`, rows `[data-used-row]` with `.used-minus`, `.used-qty`,
  `.used-plus`; chips `#closeUsedChips [data-used-chip]`; `#closeUsedOther` (text input shown after tapping
  "อื่น ๆ"); `#closeUsedNone` checkbox; card element `.job-used`.

- [ ] **Step 1: Write the failing test** `test15.js` (pattern of `test9.js`: seed jobs in `mock.db.jobs`, two
  devices A Counter "แอน", B Electrical "ก๊อฟ"). Seeds: `u1` HB21 "HB21 เพิ่ม Ⓑ 15A/s (L) 1 ชุด ขึ้นหลุมเดิม",
  `u2` HC12 "HC12 เพิ่ม ปลั๊ก 15A 2 จุด", `u3` HA9 "HA9 ไฟดับทั้งบูธ", `u4` photo job — all `กำลังทำ`, accepted by ก๊อฟ.
  Records:
  - `prefill from job text`: open close for u1 → rows text `Ⓑ 15A/s (L)`, qty `1`, unit `ชุด`, label `จากใบงาน`.
  - `no items → empty list` for u3 and u4.
  - `plus/minus`: + on u1 row → 2; − twice → row gone.
  - `chip adds, same chip again +1`: tap `Socket 15A` twice → one row qty 2 unit `จุด`, label `ช่างเพิ่มเอง`.
  - `no cable chip`: no chip text contains `สาย`.
  - `other typed`: tap `อื่น ๆ`, type `<b>X</b>`, Enter → row name shows literally `<b>X</b>`.
  - `saved on job`: close u1 after (+ Socket 15A) → B `jobs.find(u1).usedItems` equals
    `[{name:'Ⓑ 15A/s (L)',qty:1,unit:'ชุด',src:'job'},{name:'Socket 15A',qty:1,unit:'จุด',src:'tech'}]`.
  - `card on other device`: A's u1 card `.job-used` text contains `Ⓑ 15A/s (L) × 1 ชุด` and `Socket 15A × 1 จุด`
    within 8 s.
  - `none ticked`: close u3 with `#closeUsedNone` checked → `usedNone === true`, no `usedItems`; card says
    `ไม่ได้ใช้ของ`.
  - `untouched empty`: close u4 untouched → neither field; card has no `.job-used`.
  - `escaped on card`: other-typed name renders as text on A (no `<b>` element inside `.job-used`).
  - `fits 320 px`: B at viewport 320×640, `#closeUsedBox.scrollWidth <= clientWidth`.
- [ ] **Step 2: Run** `node .claude/skills/job-tracker-web/scripts/test15.js` → FAIL (no `#closeUsedBox`).
- [ ] **Step 3: Implement.** Section markup goes above the "หมายเหตุการปิดงาน" label, styled like the approved
  preview (`3a-close-phone.png`): emerald box, white rows, 34 px − / + buttons, tinted chips. `defaultUsedItems` maps
  `LineParse.parseBoothItems(details)` items with `kind === 'add'` (none for `jobMode === 'photo'`), unit fallback
  `ชิ้น`. `openCloseJobModal` resets state from it; `confirmCloseJob` copies rows with `qty > 0` into
  `data.usedItems` only if the list is non-empty and none is unticked; sets `data.usedNone = true` when ticked.
  Card: inside the existing close box, `🧰 ของที่ใช้: name × qty unit · …` via `usedItemsText`.
- [ ] **Step 4: Run** test15 → all PASS; also `run-tests.sh test.js test9.js test14.js` (close flow, booth history,
  drag-drop into close popup) → PASS.
- [ ] **Step 5: Commit** `index.html`, `tailwind.css` (if rebuilt), `test15.js`, `run-tests.sh`.

### Task 2: Booth history shows ordered vs used, CSV columns, LINE copy

**Files:**
- Modify: `index.html` (`boothHistoryGroups`, `renderBoothHistory`, `copyBoothHistoryForLine`,
  `exportBoothHistoryCSV`)
- Test: extend `test15.js`

**Interfaces:**
- Consumes: `usedItems`/`usedNone` from Task 1.
- Produces: group field `used: [{ name, qty, unit }]` (summed per booth, closed jobs only), `diffs: [{ name, diff }]`
  (same-name items within the same job, summed per booth, `diff !== 0`). DOM: `.bh-label` ("สั่งในใบงาน",
  "ช่างใช้จริง (ตอนปิดงาน)"), `.bh-used-chip` ("✓ name ×qty"), `.bh-diff-chip` ("ใช้มากกว่าที่สั่ง +n" /
  "ใช้น้อยกว่าที่สั่ง −n").

- [ ] **Step 1: Extend test15** (after Task 1's closes; also seed `u5` HC12 closed with
  `usedItems:[{name:'ปลั๊ก 15A',qty:3,unit:'จุด',src:'job'}]` against ordered 2; `u6` HA3 "HA3 ไฟดับ" closed with
  `usedItems:[{name:'Ⓑ 15/s',qty:1,unit:'ชุด',src:'tech'}]`):
  - `used row`: HB21 `.bh-used-chip` texts `✓ Ⓑ 15A/s (L) ×1 | ✓ Socket 15A ×1`.
  - `diff chip`: HC12 `.bh-diff-chip` = `ใช้มากกว่าที่สั่ง +1`.
  - `used-only job listed`: HA3 appears in the "เพิ่ม / เก็บ" view.
  - `CSV`: header includes `ใช้จริง,ต่างจากที่สั่ง`; HC12 ordered row has `3` and `1`; HB21 has a `ใช้เพิ่ม` row for
    `Socket 15A`.
  - `LINE copy`: clipboard text has `  ใช้จริง: Ⓑ 15A/s (L) ×1, Socket 15A ×1` under `▪ HB21`.
  - `escaped in booth history`: typed `<b>X</b>` shows as text.
  - Existing `test9.js` must still pass unchanged (its seeds have no used items: no `.bh-label` "ช่างใช้จริง").
- [ ] **Step 2: Run** test15 → new records FAIL.
- [ ] **Step 3: Implement** in the four functions; chip label only when the booth has used items.
- [ ] **Step 4: Run** `run-tests.sh test15.js test9.js test-booth-items.js` → PASS.
- [ ] **Step 5: Commit.**

### Task 3: Daily summary card in the summary popup, share or save

**Files:**
- Modify: `index.html` (button in `#summaryModal` footer; new `#dailyCardModal`; functions below)
- Test: `.claude/skills/job-tracker-web/scripts/test16.js` (new; register in `run-tests.sh`)

**Interfaces:**
- Produces: `dailySummaryStats(list, nowMs) → { dateText, total, done, doing, waiting, cancelled, pct,
  avgAcceptMin|null, avgCloseMin|null, late, top: [[name, n]] (max 3), carry: [{ booth, label, status, by }],
  carryMore }` — "today" = `createdAt` on the device's local date; `total` excludes cancelled; `carry` = all open
  jobs (any day), first 6, `carryMore` = rest count. `drawDailySummaryCard(stats) → HTMLCanvasElement` (1080 px wide,
  look of `2-line-summary-phone.png`'s dark card). `openDailySummaryCard()`, `shareDailySummaryCard()`. DOM:
  `#dailyCardBtn` (summary footer, green, "การ์ดสรุปวันนี้ส่ง LINE"), `#dailyCardModal`, `#dailyCardImg`,
  `#dailyCardShareBtn` ("ส่งเข้า LINE" or "บันทึกรูป" when file share is unsupported).

- [ ] **Step 1: Write the failing test** `test16.js`. Seed today: 15 done (completedBy ก๊อฟ×7, อ๊อฟ×5, Big×3; two
  closed 40 min after creation), 2 กำลังทำ, 1 รอรับ, 1 cancelled; plus 1 open from yesterday. Records:
  - `stats`: `dailySummaryStats(jobs, Date.now())` → total 18, done 15, doing 2, waiting 1, cancelled 1, pct 83,
    late 2, top `[['ก๊อฟ',7],['อ๊อฟ',5],['Big',3]]`, carry length 4 (includes yesterday's).
  - `empty day`: with `[]` → total 0, avgAcceptMin null; card drawn without throwing; `#dailyCardModal` text has
    `ยังไม่มีใบงานวันนี้`; page text has no `NaN`.
  - `carry cap`: 9 open jobs → carry length 6, carryMore 3.
  - `button opens card`: click `#dailyCardBtn` → `#dailyCardImg` loaded, naturalWidth 1080.
  - `share`: stub `navigator.canShare = () => true`, `navigator.share = f => (window.__shared = f)` → click share →
    `__shared.files[0].type === 'image/png'`, name ends `.png`.
  - `fallback`: `navigator.canShare` undefined → button text `บันทึกรูป`, click → a download event with `.png`, and
    clipboard text starts `📊 สรุปงานวันนี้`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Canvas text uses the page's IBM Plex Sans Thai (await `document.fonts.ready`). The text
  summary for the fallback reuses the stats (one line per block of the card).
- [ ] **Step 4: Run** test16 → PASS; `run-tests.sh test11.js` (other summary/report features) → PASS.
- [ ] **Step 5: Commit** (`index.html`, `tailwind.css`, `test16.js`, `run-tests.sh`).

### Task 4: 20:00 reminder for Counter (in app and by push)

**Files:**
- Modify: `index.html` (`openFromNotification`, `handleOpenParamFromNotification`, a check in the existing
  `fastClockTimer` tick), `sw.js` (`notificationclick` open param), `supabase/functions/send-push/logic.js` (+ header
  comment), `supabase-setup.sql` (`private.push_queue_reminders`)
- Test: extend `test16.js`; extend `supabase/functions/send-push/test.mjs`; SQL check on a local Postgres in the
  scratchpad (stub `private.push_queue` to record calls)

**Interfaces:**
- Consumes: `openDailySummaryCard()` from Task 3.
- Produces: notification `data: { summary: true }`; open param `?open=summary`; `maybeRemindDailySummary(nowMs)`;
  localStorage key `jt_daily_reminded` = `YYYY-MM-DD`; event kind `daily_summary`, ref `YYYY-MM-DD` (Bangkok).

- [ ] **Step 1: Write failing tests.**
  - `test.mjs`: `buildNotification({ kind:'daily_summary', ref:'2026-12-14', age_ms:0 })` → title
    `ถึงเวลาส่งสรุปงานวันนี้`, body `แตะเพื่อส่งการ์ดสรุปเข้ากลุ่ม LINE`, `data.summary === true`, audience
    `{ type:'role', role:'กลุ่ม Counter' }`; `pickRecipients` keeps only Counter subs.
  - `test16.js`: Counter page with clock set to 20:01 (`page.clock` or overriding `Date.now` before
    `maybeRemindDailySummary`) and one job today → toast with a button that opens `#dailyCardModal`; second call same
    day → no new toast; Electrical page → no toast; 19:59 → no toast; no jobs today → no toast. `openFromNotification(
    { summary:true })` opens the card; loading `/?open=summary` opens it.
  - SQL (scratchpad script): at 20:03 Bangkok with a job created today → one call `('daily_summary','<date>')`;
    run again → still one event row (unique); at 19:59 or with no job today → none.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** In SQL, after the loop and before the hourly cleanup: Bangkok local time between 20:00
  and 20:09 and `exists` a job whose `createdAt` falls on today's Bangkok date → `perform private.push_queue(
  'daily_summary', <date>, '')`. `logic.js`: handle `daily_summary` before the `const j = ev.job` line; `ttl` 3 h;
  tag `daily-<ref>`. `sw.js`: `data.summary ? 'summary'`. Bump the service worker cache version only if the
  architecture reference requires it for `sw.js` edits.
- [ ] **Step 4: Run** all three tests → PASS.
- [ ] **Step 5: Commit.**

### Task 5: Full checks, push, report

- [ ] `bash .claude/skills/job-tracker-web/scripts/build-css.sh` if classes changed.
- [ ] `node mobile-check.js index.html <dir>` (opens every popup ending in `Modal`, so `#dailyCardModal` too) → "All
  phone checks passed"; look at the close popup and daily card shots.
- [ ] `node desktop-diff.js` → only the intended differences (summary footer button).
- [ ] `bash run-tests.sh` (all, incl. test15, test16) → every file passes.
- [ ] `node perf.js`, `node soak.js`, `node usage.js` → within limits (idle ≈ 0 realtime messages, ≈ 1 KB/min).
- [ ] Commit, push `claude/supabase-data-storage-ru9qu4`; report to the owner in Thai with screenshots; ask
  "ให้รวมเข้า main ให้เว็บจริงอัปเดตเลยไหมครับ?" and, separately, for the go-ahead to apply the SQL and redeploy
  `send-push` (give the SQL to paste if they prefer).
