# คู่มือการใช้งาน (สำหรับส่งในกลุ่ม LINE)

- `out/คู่มือ-01.png` … `out/คู่มือ-11.png`: รูปขนาดมือถือ 1080×1920 ส่งในกลุ่ม LINE ได้เลย
- `out/คู่มือระบบรับ-ปิดใบงาน.pdf`: รวมทั้ง 11 หน้าเป็นไฟล์เดียว

ภาพหน้าจอในคู่มือใช้ข้อมูลตัวอย่างบนระบบจำลองของชุดทดสอบ (ไม่ได้แตะฐานข้อมูลจริง)

## สร้างใหม่หลังแก้หน้าเว็บ

Run from this folder (needs the pre-installed Playwright):

```bash
node shots.js          # screenshots of the real index.html on the test mock -> shots/
node shot-android.js   # Android settings screenshot (push button) -> shots/
node build.js          # pages -> out/*.png and the PDF; `node build.js 7` builds page 7 only
```

`build.js` prints the space left on each page; `OVERFLOW` means the page text is too long.
