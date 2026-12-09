# Share a LINE job into the new-job form: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A LINE message or photo reaches "ส่งใบงานใหม่" in one step. Typed text fills booth, category, appointment
and details. Photos are only attached. Everything stays editable and nothing is sent automatically.

**Architecture:** The reader is a pure function in a new `line-parse.js`, a UMD-style file the page loads with a
plain `<script>` and Node tests `require`. The page gets the shared item three ways, all ending in one
`applyLineShare({text, files})`:
- Android `share_target`: `sw.js` stores the POST in Cache `jt-share` and redirects to `./?share=1`.
- The "วางจาก LINE" button: the clipboard.
- Pasting into an empty details box.

**Tech Stack:** Plain JS in `index.html`, the service worker, a web manifest, prebuilt Tailwind, Playwright tests on
`mock.js`, and Node for the unit tests.

**Spec:** `docs/superpowers/specs/2026-12-09-line-share-to-job-design.md`

## Global Constraints
- Categories are exactly: งานทั่วไป, งานเร่งด่วน, งานเพิ่มเติม, งานแก้ไข, งานนัดหมาย.
- Only `กลุ่ม Counter` creates jobs. Never send automatically.
- No photo data over realtime (unchanged: the existing submit path is used).
- Tailwind classes appear whole in `index.html`. Rebuild `tailwind.css` after adding classes.
- The old typing detector (`autoDetectTextFeatures`) keeps its behaviour, except that it is skipped while the form
  holds a LINE fill. That stops it from overwriting a correct reading (it reads "บ่ายสามห้าสิบ" as 15:00).

## Review Focus
1. Amperage and cable sizes next to a booth (`5A 2 ตัว`, `VCT 2x2.5`, `15A/S`) must never become a booth.
2. A time with no นัด/ตอน/เวลา (`ไฟดับตั้งแต่ 10:00`) is not an appointment.
3. An ambiguous hour (`สามโมง` with no เช้า/บ่าย/เย็น) leaves the time empty and says so.
4. Sharing while logged out, or as Electrical, must not lose the item or create a job.
5. Sharing over a half-filled form asks before replacing it.

---

### Task 1: The reader `line-parse.js`
**Files:** Create `line-parse.js` and `.claude/skills/job-tracker-web/scripts/test-line-parse.js` (Node, no browser).
Modify `run-tests.sh` to include it.

**Produces:**
```
LineParse.parseLineJob(text: string, now?: Date) -> {
  text, booth, booths: string[], category, reason, isAppointment, scheduledDate, scheduledTime, timeUnclear
}
```
- `text` is the cleaned message.
- `booth` and `scheduledDate`/`scheduledTime` are empty strings when not found.
- `scheduledDate` is `YYYY-MM-DD` and `scheduledTime` is `HH:MM`.

**Test cases** (`now` = 2026-12-09 10:00 local), with exact expectations:
- `HA 11 เพิ่มปลั๊ก 5A จำนวน 2 ตัวค่ะ ลูกค้าชี้จุดติดตั้งหน้างานค่ะ @AlnicoZ895`
  - booth `HA11`, category `งานเพิ่มเติม`, not an appointment.
  - text has no `@AlnicoZ895`.
- `บูธ HA5 รบกวนเก็บเบรกเกอร์ 15A/S (L) ลงให้ก่อนนะคะ ลูกค้าต้องการย้ายตำแหน่งไปใช้ที่อื่น ค่ะแต่ยังไม่ได้ตัดสินใจว่าจะย้ายไปที่ไหน @AlnicoZ895`
  - booth `HA5`, category `งานแก้ไข`.
- `JK45 นัดติดตั้งอุปกรณ์ตอนบ่ายสามห้าสิบค่ะ`
  - `JK45`, `งานนัดหมาย`, `2026-12-09`, `15:50`.
- Times:
  - `นัด 15.50` → `15:50`
  - `นัดบ่าย 3 โมงครึ่ง` → `15:30`
  - `นัด 2 ทุ่ม` → `20:00`
  - `นัดเที่ยง` → `12:00`
  - `นัด 10 โมงเช้า` → `10:00`
  - `นัดสี่โมงเย็น` → `16:00`
  - `นัดพรุ่งนี้ ๙ โมงเช้า` → `2026-12-10 09:00`
  - `นัด 12/12/69 เวลา 13:00` → `2026-12-12 13:00`
  - `นัดตอนสามโมง` → appointment, time empty, `timeUnclear` true.
- Not appointments:
  - `HA5 ไฟดับตั้งแต่ 10:00` → `งานเร่งด่วน`
  - `ใช้วันที่ 9/12/69` → not an appointment
- Booths:
  - `สาย VCT 2x2.5 ที่ HB 7` → `HB7`
  - `บูธ hc-10 กับ HC11 เพิ่มไฟ` → booth `HC10`, booths `[HC10, HC11]`
  - `เพิ่มปลั๊ก 5A 2 ตัว` → booth empty
  - `A12 ปลั๊กไม่มีไฟ` → `A12`, `งานเร่งด่วน`
- Category order:
  - `ไฟดับ ย้ายปลั๊ก` → เร่งด่วน
  - `ย้ายปลั๊กแล้วเพิ่มอีก 1` → แก้ไข
  - `ขอดูหน้างานหน่อย` → ทั่วไป

- [ ] Write the test file. Run `node test-line-parse.js` and expect it to fail with "Cannot find module".
- [ ] Implement `line-parse.js`. Keep the keyword lists as named constants at the top.
- [ ] Run the tests and expect all to pass. Commit.

### Task 2: Fill the form from a shared item
**Files:** Modify `index.html`: load `line-parse.js`, the details label row, `handlePasteImage`, `autoDetectTextFeatures`,
`submitNewJob` success, `enterApp`. Create `test7.js` and add it to `run-tests.sh`.

**Consumes:** `LineParse.parseLineJob`.

**Produces:**
- `applyLineShare({ text: string, files: Blob[] }) -> void`
- `pasteFromLineButton() -> Promise<void>`
- `lineFillActive: boolean`

**Behaviour:**
- Not Counter → toast "เฉพาะกลุ่ม Counter ส่งใบงานได้" and nothing changes.
- Form not empty → `confirm('แทนที่ข้อมูลที่กรอกค้างไว้ด้วยข้อความจาก LINE ไหม?')`.
- Files → photo mode, then `processImageFilesQueue`.
- Text only → text mode.
- Details gets the cleaned text, then booth, category and schedule are set.
- Filled fields get `ring-2 ring-sky-400`, removed on their next input or change.
- `#parsedHint` reads `กรอกจาก LINE: บูธ X · <category> · นัด <formatThaiSchedule> — ตรวจแล้วกดส่ง`, plus
  "พบหลายบูธ: …" or "มีคำว่านัดแต่ไม่ชัดว่ากี่โมง กรุณาใส่เวลา".
- Calls `saveDraftForm()` and scrolls to the form.
- Paste into an empty `#jobDetails` with text and no image → `applyLineShare`.

**Tests (`test7.js`):**
- Counter pastes sample 3 into the empty details box → fields and hint right, job not created.
- The button with the clipboard granted reads sample 1.
- Edit a field and send → the job is created with the edited booth.
- Electrical shares → toast, no change.
- A half-filled form → the confirm is shown, and dismissing it keeps the old text.

- [ ] Write the tests and see them fail. Implement. Rebuild CSS. Pass. Commit.

### Task 3: Android share menu
**Files:** Modify `manifest.webmanifest` (`share_target`) and `sw.js` (POST `share-target` handler, keep cache `jt-share`
on activate, VERSION `jt-v3`, add `line-parse.js` to `SHELL_FILES`). In `index.html`, read `?share=1` at start-up.
Extend `test7.js` and `test5.js` (the manifest has `share_target`).

**Manifest:**
```
"share_target": { "action": "./share-target", "method": "POST", "enctype": "multipart/form-data",
  "params": { "title": "title", "text": "text", "url": "url",
              "files": [{ "name": "media", "accept": ["image/*"] }] } }
```

**Page:**
- `loadSharedFromServiceWorker() -> Promise<{text, files}|null>` reads and then deletes the cache, and strips
  `?share=1` with `history.replaceState`.
- The result waits in `pendingLineShare` and is applied in `enterApp` or right away when already in.

**Tests:**
- A page form POST with text → after the redirect the form is filled.
- A POST with one PNG → photo mode with 1 preview.
- Share while logged out → filled right after login.

- [ ] Write the tests and see them fail. Implement. Pass. Commit.

### Task 4: Full checks and report
- [ ] Run `mobile-check.js`, `desktop-diff.js` (only the new button and hint differ), `run-tests.sh`, `perf.js`,
  `soak.js` and `usage.js`.
- [ ] Push the branch. Report in Thai. Ask before merging to main.
