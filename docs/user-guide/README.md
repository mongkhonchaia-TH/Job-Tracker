# คู่มือการใช้งาน (สำหรับส่งในกลุ่ม LINE)

- `out/คู่มือ-01.png` … `out/คู่มือ-18.png`: รูปขนาดมือถือ 1080×1920 ส่งในกลุ่ม LINE ได้เลย
- `out/คู่มือระบบรับ-ปิดใบงาน.pdf`: รวมทั้ง 18 หน้าเป็นไฟล์เดียว
- วิดีโอสอน 4 ตอน มีเสียงพูดและคำบรรยาย: ไฟล์ใหญ่ (ประมาณ 35 MB) จึงไม่เก็บไว้ที่นี่ ส่งให้เจ้าของทางแชทแล้ว และสร้างใหม่ได้ด้วยคำสั่งด้านล่าง

ภาพหน้าจอและวิดีโอใช้ข้อมูลตัวอย่าง (`world.js`) บนระบบจำลองของชุดทดสอบ ไม่ได้แตะฐานข้อมูลจริง

## สร้างใหม่หลังแก้หน้าเว็บ

Run from this folder (needs the pre-installed Playwright, and ffmpeg for the video).

Pictures:

```bash
node shots.js          # screenshots of the real index.html -> shots/ (or one set: login, counter, elec, close, desk)
node build.js          # pages -> out/*.png and the PDF; `node build.js 7` builds page 7 only
```

`build.js` prints the space left on each page; `OVERFLOW` means the page is too full.

Video (lesson 1–4; two at a time is as much as the machine handles well):

```bash
cd video; T=<temporary folder>; mkdir -p $T/voice $T/rec
for f in voice/*.mp3; do ffmpeg -y -loglevel error -i $f -ar 24000 -ac 1 $T/voice/$(basename $f .mp3).wav; done
node record.js 3 $T/voice $T/rec                    # plays lesson 3 on the real page and films it
node compose.js 3 $T/voice $T/rec $T/lesson-3.mp4   # adds the teacher, captions and voice
```

- `script.json` holds what is said (`say`) and the caption (`cap`) of each scene. `record.js` waits for words of `say`, so
  a changed sentence must keep the words its scene waits for (`g.at('…')`).
- After changing a `say`, speak that line again: `python3 voice.py voice 3/used`. Then listen to it before using it.
