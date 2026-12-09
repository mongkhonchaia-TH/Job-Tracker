# Share a LINE job into "ส่งใบงานใหม่" (short design)

## Why
Counter staff get job requests in LINE: typed messages, or photos of the handwritten NCC request form. Today they
retype them into the page. They want to send them into the page in one step, with the form filled in for them,
and still be able to correct or add before pressing send. The owner asked for exact, reliable field detection.

## Goals
- A LINE item reaches the new-job form in one step.
  - It has a photo → "แบบรูปภาพ", photos attached. The text inside the photo is not read (owner's decision).
  - It is only text → "แบบพิมพ์", and the text is read: booth, category, appointment date/time, details.
- Every filled field stays editable. Nothing is sent automatically.
- What was filled is shown plainly, so a wrong guess is easy to spot.

## Non-goals
- Reading text in photos (no OCR, no AI, no cost).
- Changing how jobs are sent, synced or stored.

## Anti-goals
- A wrong guess that looks certain. When the reader isn't sure, leave the field empty and say so.
- Treating any time in the text as an appointment (e.g. "ไฟดับตั้งแต่ 10:00").

## Approaches considered
- **A. Rules in the page (chosen):** free and instant, exact for the patterns staff use. Photos only attached.
- B. AI reads photos and text: reads handwriting, about 1–2 baht per photo, needs an Anthropic key. Owner declined photo reading.
- C. Rules for text, AI for photos: same cost reason.

## How it gets in
- **Android, app installed:** the app appears in the share menu (manifest `share_target`, POST with text and
  files). The service worker keeps the shared text and photos and opens the page, which fills the form.
- **Every device (iPhone included):** a "วางจาก LINE" button on the form reads the clipboard (text, and images
  where the browser allows), and pasting into the details box does the same. On iPhone, photos are saved from LINE
  and picked with the existing "เลือกรูป" button.
- Only `กลุ่ม Counter` can create jobs. Anyone else who shares gets a short message. If not logged in yet, the shared
  item is kept and filled in after login.

## Reading typed text (rules)
- **Cleaning:** remove @mentions (`@AlnicoZ895`) and surrounding spaces. Details keep the staff's own wording; the
  reader does not rewrite sentences.
- **Booth:** letters + optional space/hyphen + digits, e.g. `HA 11` → `HA11`, `HA5`, `JK45`, `HC10`. A code after
  บูธ / booth / คูหา wins. Amperage like `5A`, `15A/S`, `30A` is never a booth. Several booths → the first is filled
  and the hint lists the others.
- **Appointment time:** only when the text says นัด, or a time comes with ตอน / เวลา. Understands `15:50`,
  `15.50`, `บ่าย 3 โมงครึ่ง`, `บ่ายสามห้าสิบ`, `สี่โมงเย็น`, `2 ทุ่ม`, `เที่ยง`, `10 โมงเช้า`, Thai digits.
  Date: วันนี้ / พรุ่งนี้ / มะรืน / `9/12`, `9/12/69` (Buddhist year); no date means today.
- **Category** (first match wins):
  1. appointment found → งานนัดหมาย
  2. ด่วน / ไฟดับ / ไม่มีไฟ / ไฟไม่ติด / ปลั๊กไม่มีไฟ / ช็อต / ทริป / เบรกเกอร์ตัด → งานเร่งด่วน
  3. แก้ / เก็บ / ย้าย / เปลี่ยน / ถอด / รื้อ → งานแก้ไข
  4. เพิ่ม / ขอเพิ่ม / ติดตั้งเพิ่ม → งานเพิ่มเติม
  5. otherwise → งานทั่วไป
- **Hint under the form:** "กรอกจาก LINE: บูธ HA11 · งานเพิ่มเติม · ตรวจแล้วกดส่ง". The filled fields get a light
  highlight until edited.

## Checks
- Unit tests for the reader: the owner's three samples plus variants (spacing, Thai digits, spoken times, several
  booths, amperage next to a booth, a time without นัด).
- Browser tests on the mock: Android share (POST to the share URL through the service worker), paste flow, non-Counter
  user, share before login. The usual phone, computer, speed, memory and quota checks.

## Left to the builder
- Exact keyword lists can grow, and they are kept in one place so new LINE phrasings are easy to add.
