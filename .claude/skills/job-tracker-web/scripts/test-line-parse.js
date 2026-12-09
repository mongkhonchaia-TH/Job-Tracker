// Unit tests for line-parse.js: reading a job request copied or shared from LINE (no browser needed).
const path = require('path');
const { parseLineJob } = require(path.resolve(__dirname, '../../../../line-parse.js'));

const NOW = new Date(2026, 11, 9, 10, 0, 0); // 9 Dec 2026 (พ.ศ. 2569) 10:00 local
let pass = 0, fail = 0;
function check(name, input, expect) {
  const r = parseLineJob(input, NOW);
  const bad = Object.entries(expect).filter(([k, v]) => JSON.stringify(r[k]) !== JSON.stringify(v));
  if (bad.length === 0) { pass++; console.log(`PASS  ${name}`); }
  else {
    fail++;
    console.log(`FAIL  ${name}  — ` + bad.map(([k, v]) => `${k}: got ${JSON.stringify(r[k])}, want ${JSON.stringify(v)}`).join('; '));
  }
}
const noAppt = { isAppointment: false, scheduledDate: '', scheduledTime: '' };

// ---- the owner's real LINE samples ----
check('sample 1: HA 11 add sockets', 'HA 11 เพิ่มปลั๊ก 5A จำนวน 2 ตัวค่ะ ลูกค้าชี้จุดติดตั้งหน้างานค่ะ @AlnicoZ895',
  { booth: 'HA11', booths: ['HA11'], category: 'งานเพิ่มเติม', ...noAppt,
    text: 'HA 11 เพิ่มปลั๊ก 5A จำนวน 2 ตัวค่ะ ลูกค้าชี้จุดติดตั้งหน้างานค่ะ' });
check('sample 2: HA5 remove breaker, move later',
  'บูธ HA5 รบกวนเก็บเบรกเกอร์ 15A/S (L) ลงให้ก่อนนะคะ ลูกค้าต้องการย้ายตำแหน่งไปใช้ที่อื่น ค่ะแต่ยังไม่ได้ตัดสินใจว่าจะย้ายไปที่ไหน @AlnicoZ895',
  { booth: 'HA5', category: 'งานแก้ไข', ...noAppt,
    text: 'บูธ HA5 รบกวนเก็บเบรกเกอร์ 15A/S (L) ลงให้ก่อนนะคะ ลูกค้าต้องการย้ายตำแหน่งไปใช้ที่อื่น ค่ะแต่ยังไม่ได้ตัดสินใจว่าจะย้ายไปที่ไหน' });
check('sample 3: JK45 appointment at บ่ายสามห้าสิบ', 'JK45 นัดติดตั้งอุปกรณ์ตอนบ่ายสามห้าสิบค่ะ',
  { booth: 'JK45', category: 'งานนัดหมาย', isAppointment: true, scheduledDate: '2026-12-09', scheduledTime: '15:50', timeUnclear: false });

// ---- times ----
check('15.50', 'HA5 นัด 15.50', { scheduledTime: '15:50', category: 'งานนัดหมาย' });
check('15:05 น.', 'นัด 15:05 น.', { scheduledTime: '15:05' });
check('บ่าย 3 โมงครึ่ง', 'นัดบ่าย 3 โมงครึ่ง', { scheduledTime: '15:30' });
check('บ่ายโมง', 'นัดบ่ายโมง', { scheduledTime: '13:00' });
check('บ่ายสองสิบห้า', 'นัดบ่ายสองสิบห้า', { scheduledTime: '14:15' });
check('บ่าย 3.20', 'นัดบ่าย 3.20', { scheduledTime: '15:20' });
check('2 ทุ่ม', 'นัด 2 ทุ่ม', { scheduledTime: '20:00' });
check('สองทุ่มครึ่ง', 'นัดสองทุ่มครึ่ง', { scheduledTime: '20:30' });
check('ทุ่มนึง', 'นัดตอนทุ่มนึง', { scheduledTime: '19:00' });
check('เที่ยง', 'นัดเที่ยง', { scheduledTime: '12:00' });
check('เที่ยงครึ่ง', 'นัดเที่ยงครึ่ง', { scheduledTime: '12:30' });
check('10 โมงเช้า', 'นัด 10 โมงเช้า', { scheduledTime: '10:00' });
check('สิบเอ็ดโมง', 'นัดสิบเอ็ดโมง', { scheduledTime: '11:00' });
check('สี่โมงเย็น', 'นัดสี่โมงเย็น', { scheduledTime: '16:00' });
check('5 โมงเย็นครึ่ง', 'นัด 5 โมงเย็นครึ่ง', { scheduledTime: '17:30' });
check('ตี 2', 'นัดตี 2', { scheduledTime: '02:00' });
check('Thai digits + tomorrow', 'นัดพรุ่งนี้ ๙ โมงเช้า', { scheduledDate: '2026-12-10', scheduledTime: '09:00' });
check('มะรืน', 'นัดมะรืนนี้ 13:00', { scheduledDate: '2026-12-11', scheduledTime: '13:00' });
check('date d/m/yy (Buddhist)', 'นัด 12/12/69 เวลา 13:00', { scheduledDate: '2026-12-12', scheduledTime: '13:00' });
check('date d/m', 'นัด 15/12 บ่ายสอง', { scheduledDate: '2026-12-15', scheduledTime: '14:00' });
check('date วันที่ N', 'นัดวันที่ 20 สิบโมง', { scheduledDate: '2026-12-20', scheduledTime: '10:00' });
check('date Thai month', 'นัด 11 ธ.ค. 69 เวลา 9:00', { scheduledDate: '2026-12-11', scheduledTime: '09:00' });
check('ambiguous hour leaves time empty', 'นัดตอนสามโมง',
  { isAppointment: true, category: 'งานนัดหมาย', scheduledTime: '', timeUnclear: true, scheduledDate: '2026-12-09' });
check('นัด with no time', 'HA5 นัดลูกค้าหน้างาน', { isAppointment: true, scheduledTime: '', timeUnclear: true });
check('ตอน + time without นัด', 'HB2 เข้าไปเดินสายตอน 14:00', { isAppointment: true, scheduledTime: '14:00', category: 'งานนัดหมาย' });

// ---- not appointments ----
check('time without นัด/ตอน/เวลา', 'HA5 ไฟดับตั้งแต่ 10:00', { ...noAppt, category: 'งานเร่งด่วน', booth: 'HA5' });
check('date only', 'HC10 เพิ่ม B15/S = 1 จุด ใช้วันที่ 9/12/69', { ...noAppt, category: 'งานเพิ่มเติม', booth: 'HC10' });
check('ภายใน is a deadline', 'HA2 เพิ่มปลั๊กภายใน 15:00', { ...noAppt, category: 'งานเพิ่มเติม' });

// ---- booths ----
check('cable size not a booth', 'เดินสาย VCT 2x2.5 ไปที่ HB 7', { booth: 'HB7', booths: ['HB7'] });
check('several booths, บูธ word wins', 'HC11 กับ บูธ hc-10 เพิ่มไฟ', { booth: 'HC10', booths: ['HC10', 'HC11'] });
check('amperage only, no booth', 'เพิ่มปลั๊ก 5A 2 ตัว', { booth: '', booths: [] });
check('single letter booth', 'A12 ปลั๊กไม่มีไฟ', { booth: 'A12', category: 'งานเร่งด่วน' });
check('booth stuck to Thai word', 'บูธHA5เพิ่มไฟ', { booth: 'HA5' });
check('booth in คูหา', 'คูหา JK 45 ขอเพิ่มปลั๊ก', { booth: 'JK45', category: 'งานเพิ่มเติม' });
check('units are not booths', 'ไฟ 220V 3 เฟส MCB 32A', { booth: '' });
check('breaker code B15/S is not a booth', 'เพิ่ม B15/S 1 ตัว', { booth: '' });

// ---- category order ----
check('urgent beats change', 'ไฟดับ ย้ายปลั๊ก', { category: 'งานเร่งด่วน' });
check('change beats add', 'ย้ายปลั๊กแล้วเพิ่มอีก 1', { category: 'งานแก้ไข' });
check('urgent word ด่วน', 'HA3 ด่วนมาก ปลั๊กใช้ไม่ได้', { category: 'งานเร่งด่วน' });
check('breaker tripping is urgent', 'HA3 เบรกเกอร์ตัด', { category: 'งานเร่งด่วน' });
check('replace is a change', 'HA3 เปลี่ยนหลอดไฟ', { category: 'งานแก้ไข' });
check('nothing matches → general', 'ขอดูหน้างานหน่อย', { category: 'งานทั่วไป' });
check('appointment beats add', 'JK1 นัดเพิ่มปลั๊ก 16:00', { category: 'งานนัดหมาย', scheduledTime: '16:00' });

// ---- cleaning ----
check('mentions removed, spaces tidied', '  @Somchai   HA5   เพิ่มไฟ  @Nid  ', { text: 'HA5 เพิ่มไฟ' });
check('keeps line breaks', 'HA5\nเพิ่มปลั๊ก 2 ตัว', { text: 'HA5\nเพิ่มปลั๊ก 2 ตัว' });
check('empty input', '   ', { text: '', booth: '', category: 'งานทั่วไป', isAppointment: false });

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
