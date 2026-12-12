// Node tests for the push sender: encryption round-trip, VAPID signature, wording and recipients.
// Run: node supabase/functions/send-push/test.mjs   (needs the npm package http_ece for decryption,
// pass its folder with NODE_PATH if it is installed elsewhere)
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { encryptPayload, vapidAuthHeader, sendWebPush, b64urlEncode, b64urlDecode } from './webpush.js';
import { buildNotification, pickRecipients, toPayload, formatThaiSchedule } from './logic.js';

const require = createRequire(process.env.NODE_PATH ? process.env.NODE_PATH.split(':')[0] + '/' : import.meta.url);
const ece = require('http_ece');

const results = [];
const ok = (name, cond, info = '') => { results.push(cond); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  — ' + info}`); };

// a "browser" subscription
const ua = crypto.createECDH('prime256v1'); ua.generateKeys();
const authSecret = crypto.randomBytes(16);
const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: b64urlEncode(ua.getPublicKey()), auth: b64urlEncode(authSecret) };

// 1) encryption: the browser can decrypt it
const msg = JSON.stringify({ title: 'ใบงานใหม่: ใบงานพิมพ์ครั้งที่ 5', body: 'บูธ A12 · ปลั๊กไฟไม่ติด' });
const body = await encryptPayload(sub, msg);
const plain = ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: ua, authSecret: authSecret.toString('base64url') });
ok('encrypted message decrypts to the same Thai text', plain.toString('utf8') === msg, plain.toString('utf8'));
ok('two sends use different keys', Buffer.compare(Buffer.from(await encryptPayload(sub, msg)), Buffer.from(body)) !== 0);

// 2) VAPID: signature verifies with the public key, claims are right
const server = crypto.createECDH('prime256v1'); server.generateKeys();
const vapid = { publicKey: b64urlEncode(server.getPublicKey()), privateKey: b64urlEncode(server.getPrivateKey()), subject: 'https://example.github.io' };
const hdr = await vapidAuthHeader(sub.endpoint, vapid, 1_000_000);
const m = hdr.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/);
const claims = JSON.parse(Buffer.from(m[2], 'base64url').toString());
const pubKeyObj = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64urlEncode(server.getPublicKey().subarray(1, 33)), y: b64urlEncode(server.getPublicKey().subarray(33)) }, format: 'jwk' });
const verified = crypto.verify('sha256', Buffer.from(`${m[1]}.${m[2]}`), { key: pubKeyObj, dsaEncoding: 'ieee-p1363' }, Buffer.from(m[3], 'base64url'));
ok('VAPID signature verifies', verified);
ok('VAPID claims: audience, expiry under 24h, subject', claims.aud === 'https://fcm.googleapis.com' && claims.exp === 1_000_000 + 43200 && claims.sub === vapid.subject && m[4] === vapid.publicKey, JSON.stringify(claims));

// 3) sendWebPush posts the right headers
let seen;
const status = await sendWebPush(sub, msg, vapid, { ttl: 60, fetchImpl: async (url, init) => { seen = { url, init }; return { status: 201, text: async () => '' }; } });
ok('send: posts to endpoint with push headers', status === 201 && seen.url === sub.endpoint && seen.init.headers['Content-Encoding'] === 'aes128gcm' && seen.init.headers.TTL === '60' && seen.init.headers.Urgency === 'high' && seen.init.headers.Authorization.startsWith('vapid t='));

// 4) wording and recipients
const subs = [
  { endpoint: 'e1', name: 'แอน', role: 'กลุ่ม Counter' },
  { endpoint: 'e2', name: 'ก๊อฟ', role: 'Electrical' },
  { endpoint: 'e3', name: ' แอน ', role: 'กลุ่ม Counter' }, // แอน's second phone
  { endpoint: 'e4', name: 'บิ๊ก', role: 'Electrical' },
  { endpoint: 'e5', name: 'ดู', role: 'ผู้เยี่ยมชม' },
];
const job = { id: 'job_1', jobLabel: 'ใบงานพิมพ์ครั้งที่ 5', booth: 'A12', category: 'งานทั่วไป', details: 'ปลั๊กไฟไม่ติด', status: 'รอรับใบงาน', createdBy: 'แอน' };
const ends = (n) => pickRecipients(subs, n.audience).map(s => s.endpoint).join(',');

let n = buildNotification({ kind: 'job_new', ref: 'job_1', actor: 'แอน', age_ms: 500, job });
ok('new job: title/body', n.title === 'ใบงานใหม่: ใบงานพิมพ์ครั้งที่ 5 (งานทั่วไป)' && n.body === 'บูธ A12 · ปลั๊กไฟไม่ติด', JSON.stringify(n));
ok('new job: everyone except the creator (both of her phones)', ends(n) === 'e2,e4,e5', ends(n));

n = buildNotification({ kind: 'job_accepted', ref: 'job_1', actor: 'ก๊อฟ', age_ms: 0, job: { ...job, status: 'กำลังทำ', acceptedBy: 'ก๊อฟ' } });
ok('accepted: only the creator, on all her phones', n.title === 'รับใบงานแล้ว: ใบงานพิมพ์ครั้งที่ 5' && ends(n) === 'e1,e3' && n.body.startsWith('ผู้รับงาน: ก๊อฟ'), ends(n) + ' ' + n.body);

n = buildNotification({ kind: 'job_done', ref: 'job_1', actor: 'ก๊อฟ', age_ms: 0, job: { ...job, status: 'งานเสร็จแล้ว', completedBy: 'ก๊อฟ' } });
ok('closed: only the creator', n.title === 'ปิดงานเรียบร้อย: ใบงานพิมพ์ครั้งที่ 5' && ends(n) === 'e1,e3');

n = buildNotification({ kind: 'job_done', ref: 'job_2', actor: 'แอน', age_ms: 0, job: { ...job, id: 'job_2', status: 'งานเสร็จแล้ว', completedBy: 'แอน' } });
ok('closed by the creator herself: nobody', ends(n) === '');

n = buildNotification({ kind: 'chat', ref: 'm1', actor: 'ก๊อฟ', age_ms: 0, chat: { sender: 'ก๊อฟ', text: 'ถึงบูธแล้วครับ', hasImage: true } });
ok('chat: everyone except the sender, text with photo note', n.title === 'แชททีม: ก๊อฟ' && n.body === 'ถึงบูธแล้วครับ (แนบรูปภาพ)' && ends(n) === 'e1,e3,e4,e5', ends(n) + ' ' + n.body);
n = buildNotification({ kind: 'chat', ref: 'm2', actor: 'บิ๊ก', age_ms: 0, chat: { sender: 'บิ๊ก', text: '', hasImage: true } });
ok('chat photo only', n.body === 'ส่งรูปภาพ');

const sj = { ...job, category: 'งานนัดหมาย', scheduledDate: '2026-12-10', scheduledTime: '09:30' };
n = buildNotification({ kind: 'sched_soon', ref: 'job_1:1', actor: '', age_ms: 0, job: sj });
ok('appointment soon: Electrical only, with date', n.title === 'อีก 15 นาทีถึงเวลานัดหมาย: ใบงานพิมพ์ครั้งที่ 5' && n.body.startsWith('10 ธ.ค. 69 เวลา 09:30 น.') && ends(n) === 'e2,e4', n.body + ' ' + ends(n));
ok('appointment soon stays visible even with the app open', n.data.quietIfOpen === undefined);
n = buildNotification({ kind: 'overdue', ref: 'job_1:1', actor: '', age_ms: 0, job });
ok('overdue: Electrical only', n.title === 'งานล่าช้าเกิน 30 นาที: ใบงานพิมพ์ครั้งที่ 5' && ends(n) === 'e2,e4');
n = buildNotification({ kind: 'job_cancelled', ref: 'job_1:111', actor: 'แอน', age_ms: 0, job: { ...job, status: 'ยกเลิกใบงาน', cancelledBy: 'แอน', cancelReason: 'ลูกค้ายกเลิก' } });
ok('cancelled: everyone except who cancelled, with reason', n.title === 'ยกเลิกใบงาน: ใบงานพิมพ์ครั้งที่ 5' && n.body === 'ยกเลิกโดย: แอน · เหตุผล: ลูกค้ายกเลิก · บูธ A12' && ends(n) === 'e2,e4,e5', n.body + ' ' + ends(n));
n = buildNotification({ kind: 'job_note', ref: 'job_1:3', actor: 'ก๊อฟ', age_ms: 0, job, note: { sender: 'ก๊อฟ', text: 'ขอปลั๊กเพิ่ม', hasImage: false } });
ok('job chat: like the in-app toast, everyone except the sender', n.title === 'แชทในใบงานพิมพ์ครั้งที่ 5 [บูธ A12]' && n.body === 'ก๊อฟ: ขอปลั๊กเพิ่ม' && ends(n) === 'e1,e3,e4,e5' && n.data.jobId === 'job_1', n.title + ' ' + ends(n));
n = buildNotification({ kind: 'job_note', ref: 'job_1:4', actor: 'บิ๊ก', age_ms: 0, job, note: { sender: 'บิ๊ก', text: '', hasImage: true } });
ok('job chat photo only', n.body === 'บิ๊ก: ส่งรูปภาพในใบงาน' && n.tag === 'jobnote-job_1:4');
n = buildNotification({ kind: 'followup', ref: 'alt_1', actor: 'แอน', age_ms: 0, job, alert: { sender: 'แอน', jobId: 'job_1', jobLabel: 'ใบงานพิมพ์ครั้งที่ 5', booth: 'A12', message: 'ปลั๊กไฟไม่ติด (ติดตามครั้งที่ 2)' } });
ok('follow-up: Electrical and visitors, not the sender', n.title === 'ตามงาน: ใบงานพิมพ์ครั้งที่ 5' && n.body === 'แอน ตามงาน · บูธ A12 · ปลั๊กไฟไม่ติด (ติดตามครั้งที่ 2)' && ends(n) === 'e2,e4,e5', n.body + ' ' + ends(n));
ok('follow-up of a closed job: nothing', buildNotification({ kind: 'followup', ref: 'a', age_ms: 0, job: { ...job, status: 'งานเสร็จแล้ว' }, alert: { sender: 'แอน', jobId: 'job_1' } }) === null);
ok('overdue of a closed job: nothing', buildNotification({ kind: 'overdue', ref: 'x', age_ms: 0, job: { ...job, status: 'งานเสร็จแล้ว' } }) === null);
ok('event older than 10 minutes: nothing', buildNotification({ kind: 'job_new', ref: 'x', age_ms: 11 * 60000, job }) === null);
ok('job deleted (reset): nothing', buildNotification({ kind: 'job_new', ref: 'x', age_ms: 0, job: null }) === null);
n = buildNotification({ kind: 'line_draft', ref: 'ld_1', actor: '', age_ms: 0, draft: { groupName: 'งาน BIG Motor', senderName: 'พี่เอ', text: 'บูธ 4D2 ไฟดับ', images: 2 } });
ok('LINE draft: Counter only (both phones), group, sender, text and photos',
  n.title === 'ใบงานจาก LINE รอตรวจ: งาน BIG Motor' && n.body === 'จาก พี่เอ · บูธ 4D2 ไฟดับ · รูป 2 รูป' && ends(n) === 'e1,e3' && n.data.lineDraft === 'ld_1', n.title + ' | ' + n.body + ' | ' + ends(n));
n = buildNotification({ kind: 'line_draft', ref: 'ld_2', age_ms: 0, draft: { groupName: '', senderName: '', text: '', images: 0 } });
ok('LINE draft with nothing to say still reads well', n.title === 'ใบงานจาก LINE รอตรวจ' && n.body === 'มีร่างใบงานใหม่จาก LINE', n.title + ' | ' + n.body);
ok('LINE draft deleted: nothing', buildNotification({ kind: 'line_draft', ref: 'x', age_ms: 0, draft: null }) === null);
ok('unknown kind: nothing', buildNotification({ kind: 'weird', ref: 'x', age_ms: 0, job }) === null);
ok('Thai date format matches the page', formatThaiSchedule('2026-01-05', '') === '5 ม.ค. 69' && formatThaiSchedule('', '08:00') === 'เวลา 08:00 น.');

const long = buildNotification({ kind: 'job_new', ref: 'x', age_ms: 0, job: { ...job, details: 'ก'.repeat(5000) } });
ok('very long details are cut, payload stays small', Buffer.byteLength(toPayload(long)) < 1500, String(Buffer.byteLength(toPayload(long))));
ok('base64 helpers round-trip', Buffer.compare(Buffer.from(b64urlDecode(b64urlEncode(new Uint8Array([0, 255, 1, 250])))), Buffer.from([0, 255, 1, 250])) === 0);

const fails = results.filter(x => !x).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
process.exit(fails ? 1 : 0);
