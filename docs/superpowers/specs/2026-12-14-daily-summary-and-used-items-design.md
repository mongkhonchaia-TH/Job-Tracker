# Daily summary card (item 2) and used items at close (item 3): design

Approved by the owner on 2026-12-14 from previews (`2-line-summary-phone.png`, `3a…3c` screenshots). Their answers:
"ข้อสอง แบบ ข. ข้อสาม ตัดสายไฟออก". Item 1 (event plan) is in `2026-12-10-floor-plan-design.md`.

**Status 2026-12-14 (later the same day):** the owner dropped item 2: "ส่วนในเรื่องของการสรุปงานไม่ต้องเดี๋ยวส่งเอง",
then chose "เอาออกทั้งหมด" (no summary card, no 20:00 reminder). The card was built and then reverted; the
reminder was never added. Only item 3 ships. The item 2 sections below are kept as a record only.

## Item 3: technicians record what they actually used when closing a job

**Why:** the booth history already totals what Counter *ordered* (read from the job text). The owner wants what was
*actually used*, and to see where it differs, for billing and stock.

**Approaches considered**
1. Section in the close-job popup, pre-filled from the job text, editable with − / + and legend chips (chosen,
   previewed).
2. Free-text only in the close note: no totals possible.
3. A separate "materials" screen after closing: one more step every time; technicians would skip it.

**What gets built**
- Close-job popup, above "หมายเหตุการปิดงาน": "🧰 ของที่ใช้จริง".
  - Pre-filled with the job's *add* items from `LineParse.parseBoothItems(details)` (name, qty, unit), marked
    "จากใบงาน". Remove items (เก็บ) are not materials used, so they are not pre-filled. Photo jobs start empty.
  - Each row: name, − qty +, unit. − at 1 removes the row.
  - Chips to add (names from the owner's CAD legend, **no cable**, owner 2026-12-14): Ⓑ 15/s, Ⓑ 30/s, Ⓑ 15/T,
    Ⓑ 30/T (unit ชุด), Socket 5A, Socket 15A, Socket 24 ชม. (unit จุด), Spotlight, Floodlight, Fluorescent (unit ดวง),
    CE (unit หน่วย), and "อื่น ๆ พิมพ์เอง…" (typed name, unit ชิ้น). Tapping a chip already in the list adds 1.
  - "ไม่ได้ใช้ของ (งานตรวจ / แก้ไฟ / ย้ายจุด)" clears and hides the list.
  - Not required (my call): a technician can close without touching it; the pre-filled list is then saved as used.
    Owner may change this.
- Stored inside the job's existing `data` (no database change): `usedItems: [{ name, qty, unit, src: 'job'|'tech' }]`,
  `usedNone: true` when ticked. Older jobs have neither and show nothing new.
- Job card (closed): "🧰 ของที่ใช้: …" or "🧰 ไม่ได้ใช้ของ", inside the existing close box.
- Booth history: existing chips get the label "สั่งในใบงาน"; a new row "ช่างใช้จริง (ตอนปิดงาน)" sums used items per
  booth over its closed jobs. Where a used item has the same name as an ordered item of the same job, the difference
  shows as an amber chip ("ใช้มากกว่าที่สั่ง +1" / "ใช้น้อยกว่าที่สั่ง −1"). Jobs that have used items but no ordered
  items also appear in the "เพิ่ม / เก็บ" view.
- Booth history Excel (CSV): new columns "ใช้จริง" and "ต่างจากที่สั่ง" on ordered rows, plus a row per used item
  that was not ordered ("ใช้เพิ่ม"). "คัดลอกส่ง LINE" adds a "ใช้จริง:" line per booth.
- Not in scope: editing used items after closing; the main report CSV/PDF.

## Item 2: daily summary card sent to the LINE group (option ข: one tap, no bot)

**Why:** the owner wants the team's day summarised in the LINE group every evening. Option ก (LINE bot push) would use
the whole free quota (group push counts per member: 10 members ≈ 300 a month); option ข is free.

**What gets built**
- Summary popup: new green button "การ์ดสรุปวันนี้ส่ง LINE". It opens a card like the preview, drawn on a canvas:
  date, done / total and %, bar and counts (เสร็จ, กำลังทำ, รอรับ, ยกเลิก), average accept and close minutes, jobs late
  over 30 minutes, top 3 closers, and the jobs still open ("ค้างไปพรุ่งนี้", first 6 then "+n").
  - "Today" = jobs created on the device's date (Thailand). Total excludes cancelled; cancelled is shown on its own.
  - Close minutes reuse `getJobCloseMinutes`; late = closed more than 30 minutes after its timer base, or still
    open past it (same rule as `isJobOverdue`).
- "ส่งเข้า LINE": shares the card as a PNG with the phone's share sheet (`navigator.share` with a file), where LINE is
  one of the choices. Where file sharing is not available (most computers): "บันทึกรูป" downloads the PNG and the
  text summary is copied, with a toast saying so.
- Reminder at 20:00 (Thailand) for Counter:
  - Push: the existing every-minute job `private.push_queue_reminders()` queues one `daily_summary` event per day
    (ref = date) between 20:00 and 20:09, only if a job was created that day. `send-push` sends it to devices whose
    role is "กลุ่ม Counter": "ถึงเวลาส่งสรุปงานวันนี้" · "แตะเพื่อส่งการ์ดสรุปเข้ากลุ่ม LINE". Tapping opens the card.
  - In the open app (devices without push turned on): a Counter device that is open after 20:00 shows the same
    reminder once per day as a toast with a button (my call).
- Needs the owner's go-ahead to go live: one SQL change (pasted or applied) and redeploying `send-push`. Both are
  backward compatible: the current page ignores the new event.
