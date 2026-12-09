# Booth history (ประวัติบูธ) — design

Approved by the owner from a preview on 2026-12-09 ("โอเค เริ่มทำเลย").

## Intent
Counter and Electrical staff want to see, per booth, what was added or removed during an event, filled in
automatically from the jobs: booth number, item, quantity, time. Used to check work at the booth and to bill or
dismantle at the end of an event.

## Approaches
1. **Read items from the job text in the page, no database change (chosen).** Every job already has booth, details,
   status and times. A rule-based reader (in `line-parse.js`, like the LINE reader) pulls item + quantity. Nothing is
   stored, so nothing can drift, and old jobs work too.
2. Store parsed items in the job row when it is sent. Fast to read, but old jobs have nothing, edits need re-parsing,
   and it needs SQL changes on the live project.
3. A separate "booth equipment" table filled by hand. Most accurate, but it is the manual work the owner wants to avoid.

## Behaviour (as previewed)
- Popup "ประวัติบูธ": search by booth, toggle "เพิ่ม / เก็บ" (default) or "ทุกงาน", count line, one card per booth.
- Card: booth, number of jobs, total chips (+ blue for added, − red for removed, summed per item over non-cancelled
  jobs), then rows oldest → newest: sign, item, quantity + unit, status (รอช่าง / กำลังทำ / ติดตั้งแล้ว / เก็บแล้ว /
  เสร็จแล้ว), time (close time if done, else sent time), job number, technician, original text.
- Photo jobs: row "ใบงานแบบรูป"; shown in "เพิ่ม / เก็บ" only when the job category is งานเพิ่มเติม.
- Cancelled jobs are left out. Booth codes are grouped ignoring spaces, dashes and case (HA 11 = HA11).
- Booths ordered by latest activity first.
- "ดูใบงาน ›" closes the popup and searches the job list for that booth.
- Entry points: a "ประวัติบูธ" button in the summary popup, and tapping the booth badge on a job card.
- Footer: "คัดลอกส่ง LINE" (text summary) and "ดาวน์โหลดไฟล์ Excel (CSV)" (one row per item).
- Updates live while open when jobs change.

## Item reader rules (my calls)
- Add words: เพิ่ม. Remove words: เก็บ, ถอด, รื้อ.
- Item name = text after the word up to a quantity or a stop word (ให้, ลง, ค่ะ, คะ, ครับ, นะ, ลูกค้า, รบกวน, ตรง,
  หน้า, จุดที่, ด้วย, ก่อน, ...), with @mentions and the booth code removed.
- Quantity = a number (digits or Thai words หนึ่ง–สิบ) before a unit (ตัว ดวง จุด ชุด อัน เส้น ตู้ ช่อง หัว ลูก
  แผง ม้วน เมตร), optionally after "จำนวน", or "x2"/"×2". No quantity → 1.
- Several items joined by "และ", "กับ", commas or new lines; a part without its own word inherits the last one.
- If no item can be read, the job still appears under "ทุกงาน" with its text.

## Non-goals
No database change, no editing of items in this popup, no floor plan.
