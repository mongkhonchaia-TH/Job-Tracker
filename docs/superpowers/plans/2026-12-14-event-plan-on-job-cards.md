# Event plan on job cards (item 1, parts A + B) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The head or owner uploads each event's plan PDF once (PIN-protected), checks the booths the page found, and
every job card whose booth is on the plan then shows the plan zoomed on that booth, its main pit and nearest pit, with a
full-plan popup and a booth hint in the new-job form. Reset removes the plan.

**Architecture:** Image analysis is pure JS in a new `plan-analyze.js` (like `line-parse.js`: browser global + Node
export), tested in Node on synthetic images. pdf.js and tesseract.js are self-hosted under `vendor/plan/` and loaded
only by the setup screen. The plan image goes to Storage `job-media/plans/<id>.png`; booths, grid and pits go into one
row of a new table `event_plans`, written only by a PIN-checking RPC. Devices cache the plan (IndexedDB), crop it per
booth on the device, learn about a new plan from a `plan_updated` broadcast or a tiny id check every 3 minutes.

**Tech Stack:** Vanilla JS in `index.html`, pdfjs-dist 6.5.438, tesseract.js 5.1.1 (+ core 5.1.1, `eng` 4.0.0_best_int),
Supabase (Postgres RPC + Storage), Playwright tests against `scripts/mock.js`.

**Spec:** `docs/superpowers/specs/2026-12-10-floor-plan-design.md` (parts A, B) and `docs/floor-plan-holes.md` (pit
naming, row 17 rule, owner's answers). Previews the owner approved: form hint found / not found, card, full-plan popup.

## Global Constraints

- Pit name = row + line letter + sub-pit (`4D2`). Sub-pits: left column bottom→top 1, 2; right column bottom→top 3, 4.
  A pit with only 2 sub-pits (row 17) numbers left 1, right 2; a dot above the right one is also 2 (17C2).
- Rows count up from the bottom of the plan; lines (letters) count left to right.
- Card text exactly: `⚡ เมนอยู่หลุม 6G1` and `📍 บูธอยู่ใกล้หลุม 6G`; tag `แปลน <name>`; button `ดูแปลนเต็ม ↗`.
- Form hint exactly: `✓ พบบูธ HB21 ในแปลน · เมนหลุม 6G1 · ใกล้หลุม 6G` and
  `⚠ ไม่พบบูธ HB99 ในแปลนงานนี้ · ส่งได้ตามปกติ แต่ใบงานจะไม่มีแปลน`.
- Popup caption `HB21 · เมนอยู่หลุม 6G1 · บูธอยู่ใกล้หลุม 6G`, hint
  `ใช้สองนิ้วซูมและเลื่อนดูได้ · จุดสีฟ้ากระพริบ = หลุมเมนของบูธนี้`.
- PIN is checked only in the database (same PIN and 5-tries lockout as reset). Never in the page.
- Never broadcast plan image data; broadcast `{ id }` only. No new `postgres_changes` subscription.
- Stored plan image ≤ 12 million pixels (iPhone canvas/decode limit is 16.7 M), PNG, ≤ 4.5 MB (else JPEG 0.85).
- A database without `event_plans` (old SQL) must show no plan UI and no errors.
- Never touch the real Supabase project with test data; the owner pastes the SQL.

## Review Focus

1. A booth typed differently from the plan (`hb21`, `HB 21`, `บูธ HB21`, `HA12` for plan booth `HA12-13`) should match.
2. Two devices: one saves a new plan while the other is open; the other updates within a broadcast or ≤ 3 minutes.
3. Reset on one device while another is offline: the offline device drops the plan at its next check.
4. 150 job cards with a plan: no layout reads per card, crops made once per booth, scrolling stays smooth.
5. Setup on a plan where some lines/rows have no dots: letters/numbers must skip the gap, not shift.

---

### Task 1: `plan-analyze.js`: dots, used pits, grid, pit names, walls, booth boxes, booth words

**Files:**
- Create: `plan-analyze.js`
- Test: `.claude/skills/job-tracker-web/scripts/test-plan-analyze.js` (Node, synthetic images; add to `run-tests.sh`)
- Check (not committed): scratchpad script on the real Hall 5–6 PDF vs the owner's table in `docs/floor-plan-holes.md`

**Interfaces (all coordinates are pixels of the stored image; `img = { width, height, data: Uint8ClampedArray RGBA }`):**
- `findDots(img) -> [{ x, y, r }]` orange-red filled dots (connected components, size 0.3–3 × median, roundish).
- `findRings(img, dots) -> boolean[]` true where a blue ring surrounds the dot (≥ 70 % of 32 angles blue at r 1.6–2.6 × dot r).
- `inferGrid(dots) -> { lines: [{ x, l, r }], rows: [{ y, b, t }] }` sub-columns paired into lines (left→right), sub-rows
  paired into rows (bottom→top); a spacing gap > 1.5 × median inserts the missing line/row (`x`/`y` interpolated, `l/r/b/t` null).
- `pitName(grid, dots, i, opts) -> string` (`opts = { firstLetter: 'A', firstRow: 1 }`), row-17 rule above: 4-sub-pit
  numbering when the pit has a dot in its left-top quarter, otherwise left 1 / right 2.
- `nearestPit(grid, x, y, opts) -> '6G'` nearest line × row crossing.
- `wallMask(img) -> Uint8Array` dark pixels in straight runs ≥ 0.6 % of the image's long side, gaps bridged.
- `boothBox(mask, w, h, label, maxSide) -> [x0, y0, x1, y1] | null` smallest wall-bounded region around the label
  (flood fill from 7 seeds beside it, region must contain the label and be ≤ `maxSide`).
- `pickBoothWords(words) -> [{ name, box }]` from tesseract words `{ text, bbox:{x0,y0,x1,y1}, confidence }`: uppercase
  letters+digits like `HB21`, `HA12-13`, `CA3`; drops `PL…`, `CE…`, `CB…`; dedupes by name keeping the higher confidence.
- `mainPitFor(box, dots, used, grid, opts) -> { name, x, y } | null` nearest used dot within one row spacing of the box.
- `normBooth(s) -> 'HB21'` (uppercase, drop spaces and `บูธ`); `boothAliases(name) -> ['HA12-13','HA12','HA13']`.
- `analyzePlan(img, words, opts) -> { grid, dots, used, booths: [{ n, b, m, mx, near, guess }] }` (`guess` = box not found, label box used).

- [ ] **Step 1: Write failing Node tests** with a raster helper that draws rectangles, filled circles and rings:
  `findDots` finds 4 × 3 × 4 dots of a 3-line × 4-row grid; `inferGrid` pairs them; `pitName` gives `1A1`, `1A2`, `1A3`,
  `1A4` for one pit, `4C2` elsewhere; row-17 pit with 2 dots gives `17A1`, `17A2`, and a 3rd dot above the right gives
  `17A2`; a grid with line B's dots missing still names line C `C`; `findRings` marks only the ringed dot (a dot crossed by
  a blue line is not a ring); `boothBox` returns the room around `HB21` and not the aisle; leaking room returns null;
  `pickBoothWords` keeps `HB21`, `HA12-13`, drops `PL31`, `15/s`, `CE2`; `boothAliases('HA12-13')`;
  `normBooth('บูธ hb 21') === 'HB21'`; `mainPitFor` picks the ring next to the box, null when far; `nearestPit`.
- [ ] **Step 2:** `node test-plan-analyze.js` → FAIL (module missing).
- [ ] **Step 3:** Implement `plan-analyze.js` (UMD: `window.PlanAnalyze` and `module.exports`).
- [ ] **Step 4:** `node test-plan-analyze.js` → all pass.
- [ ] **Step 5: Real plan check (scratchpad):** render `hall56.pdf` with pdf.js in Chromium at ≤ 12 MP, run `findDots`,
  `inferGrid`, `findRings`, OCR with the vendored tesseract, `analyzePlan`; compare each booth's prefilled main pit with
  the owner's table. Expected: every used sub-pit in the table is a found ring with the same name (A–L, rows 1–17), ≥ 60
  booths read, prefill matches the table for most read booths. Record the numbers in the ledger. Tune thresholds only
  with a Node test added for the case that needed it.
- [ ] **Step 6:** Commit `plan-analyze.js`, the test, `run-tests.sh`.

### Task 2: Database (SQL) and the test mock

**Files:**
- Modify: `supabase-setup.sql` (new section 10 "แปลนงาน", reset deletes plans, Storage delete rule for `plans/`)
- Modify: `.claude/skills/job-tracker-web/scripts/mock.js`
- Check (not committed): scratchpad Postgres harness (`sqltest/`) runs the new functions

**Interfaces:**
- Table `public.event_plans (id text primary key, data jsonb not null, created_at bigint not null)`; RLS select for
  anon/authenticated; no insert/update/delete grants.
- `private.pin_check(p_pin text) -> 'ok'|'invalid_pin'|'locked'` (body moved from reset: 5 fails in 10 min → locked;
  logs to `private.reset_attempts`). `reset_all_workspace_data` uses it, keeps its result values, and also
  `delete from public.event_plans where true`.
- `public.check_admin_pin(p_pin text) -> text` = `private.pin_check`.
- `public.save_event_plan(p_pin text, p_plan jsonb) -> jsonb`: pin check; validates `id ~ '^plan_[a-z0-9_]{1,40}$'`,
  `image.path ~ '^plans/plan_[a-z0-9_]{1,40}\.(png|jpg)$'`, `jsonb_array_length(booths) ≤ 2000`, size ≤ 1 MB; deletes
  all rows, inserts the new one; returns `{ "status": "ok", "old": [<old image paths>] }` or `{ "status": "invalid_pin" |
  "locked" | "invalid" }`.
- Storage policy `job_media_delete_plans`: anon/authenticated may delete `job-media` objects named `plans/%`.
- Mock: `db.event_plans`; RPCs `check_admin_pin`, `save_event_plan` (same results); reset clears `event_plans`; Storage
  delete allows `plans/` at any age; MIME for `.mjs .wasm .gz`; `setPlansAvailable(false)` makes the table and RPCs 404.

- [ ] **Step 1:** Extend the scratchpad SQL harness: create `private.app_settings`, `private.reset_attempts`, the
  tables, then call `check_admin_pin('0000')` → `invalid_pin`, `('9999')` → `ok`, `save_event_plan` with a bad id →
  `invalid`, a good plan → `ok` with `old: []`, a second plan → `old: ['plans/plan_a.png']` and one row left, 5 wrong
  PINs → `locked`, reset with PIN → `ok` and `event_plans` empty. Run → FAIL (functions missing).
- [ ] **Step 2:** Write the SQL; rerun → all expected lines.
- [ ] **Step 3:** Update the mock (no test of its own; Task 3's test exercises it).
- [ ] **Step 4:** Commit.

### Task 3: Plan on devices: load, cache, card, popup, form hint, sync, reset

**Files:**
- Modify: `index.html`
- Test: `.claude/skills/job-tracker-web/scripts/test16.js` (new; add to `run-tests.sh`)

**Interfaces:**
- State: `activePlan` (row `data` or null), `planBoothMap` (alias key → booth), `planCrops` (key → object URL).
- `planBoothFor(boothText) -> booth | null`; `planFactsHtml(booth)`; `planBlockHtml(job)` (empty when no match or
  cancelled job); `jobContentSig` adds `planSigFor(j)` (`activePlan.id + key` or '').
- `loadPlanFromCache()`, `refreshActivePlan(force)` (`select id,data … limit 1`; missing table → off),
  `checkPlanIdQuiet()` every 3 min from the 12 s loop (`select id`), `setActivePlan(data, blob)`,
  `clearActivePlan()` (also called by `clearLocalWorkspaceState`), broadcast handler `plan_updated`.
- `ensurePlanCrops()` after renders: decode the plan once, draw 640 × 400 crops (booth box + main ring + pit label),
  set `img[data-plan-crop="KEY"]` src; frees the decoded image after 30 s idle.
- `openPlanView(jobId)` → `#planViewModal` (pan, pinch, wheel, + / − buttons; booth outline + pulsing main ring).
- `updateBoothPlanHint()` on `#jobBooth` input → `#jobBoothPlanHint`.
- Reset: after `ok`, `removePlanFiles()` lists and removes `plans/`.

- [ ] **Step 1: Write failing test16 (part B)**, seeding `mock.db.event_plans` and a small plan PNG in `mock.storage`
  (drawn in a page canvas): card of a job at booth `hb 21` shows an image block, tag `แปลน Test Hall`, chips
  `เมนอยู่หลุม 6G1` / `บูธอยู่ใกล้หลุม 6G`; the crop `img` gets a `blob:` src; a job at an unknown booth has no block; a
  cancelled job has no block; `ดูแปลนเต็ม` opens `#planViewModal` with the caption and the booth outline, `+` zooms;
  form hint found / not found texts; job at `HA12` matches plan booth `HA12-13`; saving a changed plan row + broadcast
  `plan_updated` updates the other device's chips; reset removes the block on both devices, deletes `plans/` files and the
  `event_plans` row; reload offline-first shows the cached plan; `setPlansAvailable(false)` → no block, no page errors.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement in `index.html`; rebuild CSS if Tailwind classes were added.
- [ ] **Step 4:** Run test16 → pass; run `run-tests.sh test.js test9.js test11.js test15.js` → pass.
- [ ] **Step 5:** Commit.

### Task 4: Plan setup screen (PIN, PDF → analysis → review → save)

**Files:**
- Create: `vendor/plan/` (pdf.js 6.5.438 `pdf.min.mjs`, `pdf.worker.min.mjs`; tesseract.js 5.1.1 `tesseract.min.js`,
  `worker.min.js`; core `tesseract-core-lstm.wasm.js`, `tesseract-core-simd-lstm.wasm.js`; `eng.traineddata.gz`;
  licence files)
- Modify: `index.html`, `sw.js` (skip `/vendor/plan/`, `VERSION` → `jt-v5`)
- Test: extend `test16.js` (part A)

**Interfaces:**
- Settings item `7. แปลนงาน (หัวหน้า / เจ้าของ)` with `#planSetupBtn` → `openPlanSetup()` → `#planPinModal`
  (`check_admin_pin`) → `#planSetupModal`.
- `loadPlanLibs()` (dynamic import / script tags, once), `renderPlanFile(file) -> canvas` (PDF page 1 or image,
  ≤ 12 MP), `runPlanOcr(canvas, onProgress) -> words`, `planReview` state, `savePlanSetup()` → upload →
  `save_event_plan` → delete `old` files → `broadcastEvent('plan_updated', { id })` → `setActivePlan`.
- Review: plan canvas (pan/zoom), boxes labelled, list rows (name, main pit, delete), `+ เพิ่มบูธ` (drag a box),
  `เลือกหลุมเมน` (tap a dot), first letter / first row inputs (renames pits), counts line.

- [ ] **Step 1: Write failing test16 (part A):** a synthetic plan page (walls, 3 × 4 pit grid, rings, booth names in a
  bold font) printed with `page.pdf()`; Counter: Settings → แปลนงาน → wrong PIN message → right PIN → choose the PDF,
  name `Test Hall` → review lists the booths with prefilled main pits; rename one, delete one, add one by dragging, change
  a main pit → save → Storage has `plans/<id>.png`, `event_plans` has one row with the edits → device B's card shows the
  plan for its booth; an image upload (PNG) works too; no page errors.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Vendor the libraries (npm pack from the registry, copy the listed files, keep licences).
- [ ] **Step 4:** Implement the setup screen; `sw.js` change.
- [ ] **Step 5:** Run test16 → pass. Commit.

### Task 5: Full checks, docs, push, report

- [ ] `build-css.sh`; `mobile-check.js index.html <dir>` (incl. the three new popups) and look at the screenshots;
  `desktop-diff.js 2fcaa8b` differences only from the new parts; full `run-tests.sh`; `perf.js` (also with a plan
  seeded); `soak.js`; `usage.js` (idle cost still ≈ 0 realtime, ≈ 1 KB/min).
- [ ] Docs: `architecture.md` (plan section), `docs/floor-plan-holes.md` status, CLAUDE.md line about `event_plans`.
- [ ] Real Hall 5–6 run screenshots (scratchpad, mock only) for the owner: setup review, card, popup.
- [ ] Push the branch; report in Thai with the SQL steps; ask before merging.
