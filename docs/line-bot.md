# บอท LINE รับใบงานเข้าเว็บ

ในกลุ่ม LINE ที่เชิญบอทไว้:

- กดค้างที่ข้อความหรือรูปใบงาน > **ตอบกลับ** แล้วพิมพ์ `ใบงาน`
  - รูปที่ส่งมาเป็นชุด จะเข้าไปทั้งชุด
  - ตอบกลับหลายข้อความติดกันภายใน 3 นาที จะรวมเป็นใบงานเดียว (เช่น ข้อความ 1 อัน + รูป 1 ชุด)
- หรือพิมพ์ `#ใบงาน` ตามด้วยรายละเอียดในข้อความเดียว
- พิมพ์ `#ใบงาน` อย่างเดียว บอทจะตอบวิธีใช้

บอทตอบในกลุ่มว่า "รับร่างใบงานแล้ว" ใบงานจะเข้าไปเป็น **ร่าง** ในเว็บ ที่แถบ "ใบงานจาก LINE รอตรวจ" (เห็นเฉพาะกลุ่ม Counter)
- กด **ใช้ใบงานนี้** ระบบจะกรอกฟอร์มให้ ตรวจแล้วกดส่งใบงาน
- กด **ไม่ใช้** ถ้าไม่ใช่ใบงาน

บอทแค่ตอบกลับ ไม่ได้ส่งข้อความเอง จึงไม่ใช้โควตาข้อความฟรีของ LINE Official Account

## ตั้งค่าครั้งแรก

1. **สร้างบัญชี LINE Official Account (ฟรี)**: https://manager.line.biz > สร้างบัญชี
2. **เปิด Messaging API**: ใน LINE Official Account Manager ไปที่ ตั้งค่า > Messaging API > ใช้ Messaging API
   - เลือก Provider เดียวกับที่ใช้เข้าสู่ระบบด้วย LINE
3. **ตั้งค่าบัญชีบอท** (LINE Official Account Manager > ตั้งค่า):
   - ตั้งค่าบัญชี > เปิด "อนุญาตให้บัญชีเข้าร่วมแชทกลุ่มและแชทกับผู้ใช้หลายคน"
   - การตอบกลับ > เปิด **Webhook** และปิด **ข้อความตอบกลับอัตโนมัติ**
4. **เอารหัส 2 ตัวจาก LINE Developers**: https://developers.line.biz/console > Provider > ช่อง Messaging API
   - แท็บ Basic settings > **Channel secret**
   - แท็บ Messaging API > **Channel access token (long-lived)** > กด Issue
5. **ใส่รหัสใน Supabase**: Dashboard > Edge Functions > Secrets > Add new secret
   - `LINE_CHANNEL_SECRET` = Channel secret
   - `LINE_CHANNEL_ACCESS_TOKEN` = Channel access token
   - ห้ามวางรหัสนี้ในแชทหรือในหน้าเว็บ
6. **ตั้ง Webhook URL**: LINE Developers > แท็บ Messaging API > Webhook URL
   - ใส่ `https://cptxntlllvexgywlteqi.supabase.co/functions/v1/line-webhook`
   - กด Update แล้วกด Verify (ต้องขึ้น Success) และเปิด "Use webhook"
7. **เชิญบอทเข้ากลุ่ม LINE** ทุกกลุ่มที่ตั้งใหม่ บอทจะตอบวิธีใช้ทันทีที่เข้ากลุ่ม

## สิ่งที่ฝั่งฐานข้อมูลต้องมี

- section 14 ใน `supabase-setup.sql` ได้แก่ ตาราง `job_drafts` และฟังก์ชัน `line_*`
- Edge Function `line-webhook` ที่ deploy พร้อมไฟล์ `line-parse.js` และปิด JWT verification
- ข้อความในกลุ่มถูกเก็บแค่ 3 วัน (เพื่อหาข้อความที่ตอบกลับ) ส่วนร่างใบงานลบเองเมื่อเกิน 7 วัน
