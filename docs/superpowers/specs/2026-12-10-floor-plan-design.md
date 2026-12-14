# Floor plan on job cards (แปลนในใบงาน) — design

Draft for the owner's approval, 2026-12-10. Previewed to the owner the same day (5 screens). Pit naming, the CAD symbol legend, the Hall 5–6 table and every answer
the owner gave are in `docs/floor-plan-holes.md`; this doc does not repeat them.

**2026-12-14:** the owner resumed this ("เอาหมดทุกข้อ"): a new plan is uploaded for every event, and reset removes
it ("แต่ละงานจะส่งแปลนเข้าไปใหม่และรีเซ็ตต้องหายไปเหมือนกัน"). Build order step 1 (parts A and B) now; part C later.

## Intent
Every event comes with a plan PDF (an image, no text inside). Counter types each NCC request form into the web. The
owner wants:
1. Each job card, for Counter and Electrical alike, to show the plan zoomed in on the job's booth, with two facts under
   it: the sub-pit the booth's main is on (e.g. `4D2`) and the pit the booth is nearest to (e.g. `4D`).
2. Equipment in add-jobs drawn on the plan automatically, in the CAD legend's symbols and colours, when Counter sends
   the job and again when Electrical closes it. No visual difference between pending and finished.

## Approaches for knowing where booths are on an image-only plan
1. **Read booth names with OCR in the browser, then a person checks (chosen).** Tested on Hall 5–6: about 70 of 100+
   booths read in about 20 s, a few misread. The head (หัวหน้า) or the owner fixes and adds the rest by tapping, about
   5–10 minutes per event, on a computer.
2. Tap every booth by hand. No OCR download, but 100+ taps per event.
3. Ask the drafter for DXF. Most accurate, but the owner only gets PDFs.

Pits need no OCR: the orange sub-pit dots are found by colour and fall on a regular grid (tested: all found, names
matched the owner's table). Row 17's 2-sub-pit pits are numbered 1, 2.

## Parts
### A. Plan setup (once per event, computer, head or owner)
- New button in Settings: "แปลนงาน". Opening it asks for the same PIN as reset (checked in the database, never in
  the page), because only the head or the owner should change the plan.
- Upload the PDF. The page renders it to an image (pdf.js), finds the pit grid, the used pits (blue rings), the
  existing CE circles, and reads booth names (tesseract.js). pdf.js and tesseract.js are loaded only on this screen.
- Review screen: the plan with every found booth boxed and labelled. The person fixes a wrong name, taps to add a
  missing booth (draws its box), and confirms each booth's main pit (pre-filled with the nearest used pit; the person
  changes it where a shared main line says otherwise).
- Letters for the grid lines come from the plan's labels; the person confirms the first and last letter (a hall can
  start past A, and the far-right line may have no printed letter, e.g. Hall 5–6's L).
- Save: the plan image goes to Storage (`job-media/plans/…`), the booth boxes, pit grid, main pits and existing CE
  go into one row of a new table `event_plans`. One plan is active at a time; a new upload replaces it. **Reset
  removes the plan too** (owner, 2026-12-10): `reset_all_workspace_data` clears `event_plans` and the plan files.

### B. Plan on the job card
- When a job's booth is on the active plan, the card shows a cropped, zoomed view of the plan around the booth (booth
  outlined), then "เมนอยู่หลุม 4D2 · บูธอยู่ใกล้หลุม 4D". Tap opens the full plan, zoomable.
- The plan image is downloaded once per device per plan and cached; cropping happens on the device. About 2 MB per
  device per event, well within the free plan.
- Jobs without a booth on the plan show nothing new.

### C. Symbols from the job text
- When Counter sends an add-job, the page reads the details (reusing the booth-history reader in `line-parse.js`)
  and turns items into symbols, e.g. "เพิ่ม B 15A/s (L) 1 ชุด" → red `15/s`; "(ก่อสร้าง)" with a date → red
  `Set15/s 10`; "CE = 4 หน่วย" → green CE circle, merged with the booth's existing CE total.
- Before sending, Counter sees "จะวาดลงแปลน: …" and can change it or pick symbols from the legend list. Text the
  reader does not know gives an empty list for Counter to fill.
- Symbols are stored in the job (`planItems`) and drawn over the plan image wherever the plan is shown; cancelling the
  job removes them. Placement (owner, 2026-12-10): always inside the booth box and never over the booth's name.
  The page picks free space (no existing ink on the plan, no other new symbol). If the booth has no free space left,
  it shows the best spot it found and asks "ลงตำแหน่งนี้ได้ไหม" before placing; the person can confirm or drag the
  symbol elsewhere inside the booth. This question goes to Counter when sending and to the technician when closing
  (owner: "ถามช่างได้เหมือนกัน").
- New main: if the text says "ขึ้นหลุมเดิม", the line goes to the booth's main pit. Otherwise the technician taps a pit
  on the plan when closing the job, and the line goes there.
- "บันทึกแปลนเป็น PDF": the plan with all symbols, for printing or sending.

## Database (owner pastes SQL once)
- Table `event_plans` (`id text`, `data jsonb`, `created_at bigint`), RLS: anon may read; writes only through an RPC
  that checks the PIN. Realtime: a broadcast "plan_updated" on the existing bus tells devices to fetch the new row; no
  new `postgres_changes` subscription, so idle quota use does not change (`usage.js` must still pass).
- `planItems` lives inside the existing `jobs.data`, so jobs need no schema change.

## Build order (each step shipped and checked before the next)
1. Plan setup + plan on the job card (A, B).
2. Symbols from job text, Counter preview, technician picks pit, PDF export (C).

## Not in scope
- Reading handwriting from photos of the paper forms.
- Editing the plan drawing itself (moving booths, walls).
