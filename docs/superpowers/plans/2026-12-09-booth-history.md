# Booth History Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "ประวัติบูธ" popup that lists, per booth, the items added or removed, read automatically from job text.

**Architecture:** A pure reader `parseBoothItems(text)` in `line-parse.js` (Node-testable), and a popup in
`index.html` that groups `jobs` by normalised booth, renders cards, and exports CSV / LINE text. No database change.

**Tech Stack:** Plain JS in `index.html`, prebuilt Tailwind, Playwright + in-memory Supabase mock for tests.

**Spec:** `docs/superpowers/specs/2026-12-09-booth-history-design.md`

## Global Constraints
- No database or SQL change; never touch the real Supabase project.
- Tailwind classes as whole strings; rebuild `tailwind.css` after adding classes.
- Escape all job text with `escapeHtml`; booth arguments in `onclick` via `jsArg`.
- Desktop layout unchanged except the new summary button and the booth badge cursor.

## Review Focus
- Text with two booths or no booth: grouped under the job's `booth` field, or "ไม่ระบุบูธ".
- Units/amps that look like quantities ("30A/s", "15A") must not become quantities.
- A job edited after sending: the popup reflects the edited text (no stored copy).
- 150+ jobs: parsing is cached per job id + details, the popup opens without lag.
- Popup open while another device closes a job: status updates live.

---

### Task 1: Item reader

**Files:** Modify `line-parse.js`; Create `.claude/skills/job-tracker-web/scripts/test-booth-items.js`

**Interfaces — Produces:** `LineParse.parseBoothItems(text: string) -> Array<{kind:'add'|'remove', name:string, qty:number, unit:string, qtyGuessed:boolean}>`; `LineParse.normalizeBooth(s) -> string` (upper case, no spaces/dashes).

- [ ] Write cases: the owner's samples (HA11 ปลั๊ก 5A ×2 ตัว; HA5 เก็บ เบรกเกอร์ 15A/S (L) ×1 guessed; "ขอเพิ่มเมน 30A/s 1 ตัวค่ะ" → เมน 30A/s ×1; "เพิ่มสปอตไลท์ 3 ดวงหน้าบูธ"; "เพิ่มปลั๊ก 2 ตัว และไฟ 1 ดวง" → two adds; "ถอดปลั๊ก x2"; Thai-word quantity "สองตัว"; "นัดติดตั้งอุปกรณ์" → []; "ไฟดับ" → []).
- [ ] Run `node test-booth-items.js` → fails (function missing). Implement per spec rules. Run → all pass.

### Task 2: Popup, entry points, export, live update

**Files:** Modify `index.html`, `tailwind.css`, `.claude/skills/job-tracker-web/scripts/mobile-check.js`, `run-tests.sh`; Create `test9.js`

**Interfaces — Consumes:** Task 1. **Produces:** `openBoothHistory(booth?: string)`, `renderBoothHistory()`, `boothHistoryGroups(mode:'items'|'all', query:string)`, `copyBoothHistoryForLine()`, `exportBoothHistoryCSV()`, `showBoothJobs(booth)`.

- [ ] test9.js (mock): seed jobs (HA11 add ×2 done, HA 11 add 3 ดวง pending, HA5 remove done, HB12 cancelled, HC3 photo เพิ่มเติม, JK45 appointment). Assert: booth order and grouping (HA 11 merged into HA11), chips "+ ปลั๊ก 5A ×2", "− เบรกเกอร์ 15A/S (L) ×1", HB12 absent, JK45 only under "ทุกงาน", status words, search filters to one booth, booth badge opens popup filtered, live close on device B changes "รอช่าง" → "ติดตั้งแล้ว", CSV has one row per item, LINE copy text, no page errors.
- [ ] Run → fails. Implement popup (copy summary modal structure), button in summary header, booth badge onclick with stopPropagation, Escape list, re-render from renderJobs when open (cached parse). Rebuild CSS.
- [ ] Run test9 → pass. Add popup to mobile-check list, test9 to run-tests.sh.
- [ ] Run full checks (run-tests, mobile-check, desktop-diff, perf, soak). Commit, push branch, ask before main.
