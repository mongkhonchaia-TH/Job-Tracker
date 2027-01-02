// Unit tests for line-parse.js: reading a job request copied or shared from LINE (no browser needed).
const path = require('path');
const { parseLineJob, findDate } = require(path.resolve(__dirname, '../../../../line-parse.js'));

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
// what follows a month is a year only when it can be one (it once read 10:00 as the year 2010)
check('Thai month, then the time', 'HA11 นัด 11 ธ.ค. 10:00 น.', { scheduledDate: '2026-12-11', scheduledTime: '10:00' });
check('full Thai month, then the time', 'HA11 นัดวันที่ 11 ธันวาคม 13.30 น.', { scheduledDate: '2026-12-11', scheduledTime: '13:30' });
check('Thai month, then an hour in words', 'HA11 นัด 11 ธ.ค. 10 โมง', { scheduledDate: '2026-12-11', scheduledTime: '10:00' });
check('Thai month, then an amount', 'HA11 นัด 11 ธ.ค. 30 จุด', { scheduledDate: '2026-12-11' });
check('Thai month, full year, time', 'HA11 นัด 11 ธ.ค. 2569 10:00', { scheduledDate: '2026-12-11', scheduledTime: '10:00' });
for (const m of ['ธ.ค', 'ธค', 'ธค.']) check(`short month without its dots: ${m}`, `HA11 นัด 11 ${m} 10:00`, { scheduledDate: '2026-12-11', scheduledTime: '10:00' });
check('January written in December', 'HA11 นัด 5 ม.ค. 10:00', { scheduledDate: '2027-01-05' });
// one sentence at a time, on 20 Jan 2027: what already happened, sizes and booths are not appointment dates
const JAN20 = new Date(2027, 0, 20, 9);
for (const [s, want] of [
  ['ไฟดับตั้งแต่ 10 ม.ค.', ''], ['ไฟเสียตั้งแต่วันที่ 5 ม.ค.', ''], ['ไฟเสียตั้งแต่วันที่ 28 ธ.ค.', ''], ['แจ้งเมื่อวันที่ 3/1', ''], ['แจ้งเมื่อ 3/1/70', ''], ['เสียตั้งแต่วันที่ 10', ''],
  ['แจ้งเมื่อวันที่ 3 นัดใหม่วันที่ 25', '2027-01-25'], ['เสียตั้งแต่ 10/1 นัดเข้า 25/1', '2027-01-25'], ['เสียตั้งแต่ 10 ม.ค. นัดเข้า 2 ก.พ.', '2027-02-02'], ['เสียตั้งแต่วันที่ 10 เข้าดูวันนี้', '2027-01-20'],
  ['ใช้ไฟตั้งแต่ 25 ม.ค.', '2027-01-25'], ['ใช้ไฟตั้งแต่วันที่ 25', '2027-01-25'], ['เสียวันที่ 15 เดือนที่แล้ว', ''],
  ['นัดเดือนหน้าวันที่ 25', '2027-02-25'], ['นัดวันที่ 25 เดือนหน้า', '2027-02-25'], ['นัดวันที่ 25 เดือนนี้', '2027-01-25'], ['นัด 5 ก.พ.นี้', '2027-02-05'], ['นัด 5 กพ 26 จุด', '2027-02-05'],
  ['ท่อ 1/2 นิ้ว', ''], ['ท่อ EMT 3/4 2 เส้น', ''], ['สายไฟ 2/1.5', ''], ['HB 2/4 ไฟดับ', ''], ['HB2/4 ไฟดับ', ''], ['HA11 2/4 เข้าเช้า', '2027-04-02'], ['ติดจอ LED 25/1', '2027-01-25'],
  ['HA11 นัดเดินท่อ 25/1 เวลา 10:00', '2027-01-25'], ['นัดเดินท่อวันที่ 25/1', '2027-01-25'], ['นัดเก็บท่อ EMT 25/1 10:00', '2027-01-25'], ['นัดเดินท่อวันที่ 3/4', '2027-04-03'], ['เดินท่อ 3/4 นัด 25/1', '2027-01-25'],
  ['นัด TV 25/1 10:00', '2027-01-25'], ['นัด AC 25/1', '2027-01-25'], ['นัด DB 25/1', '2027-01-25'], ['นัดเบรกเกอร์ 30 A 25/1 10:00', '2027-01-25'], ['ไฟ 220 V 1/2 นัด 10:00', '2027-02-01'],
  ['นัด "25/1" 10:00', '2027-01-25'], ['นัด 25/1.10:00', '2027-01-25'], ['นัด 25/1.9:00', '2027-01-25'], ['HB 12/14 ไฟดับ นัด 25/1', '2027-01-25'], ['สาย 2/2.5 นัด 25/1', '2027-01-25'],
  ['ใช้ไฟตั้งแต่วันที่ 5 เดือนหน้า', '2027-02-05'], ['เสียเดือนที่แล้ววันที่ 25', ''], ['ท่ออ่อน 3/4', ''], ['เปลี่ยนข้องอ 3/4 นัด 25/1', '2027-01-25'], ['นัดเดินท่อเช้า 3/4', '2027-04-03'],
  ['เข้าตรวจ 5 ก.พ. 26 บูธ', '2027-02-05'], ['เปลี่ยนไฟ 5 ก.พ. 26 หลอด', '2027-02-05'], ['นัด 5 ธ.ค. 27 บูธ A11', '2027-12-05'], ['นัด 20 ก.ค. 26 บูธ A11', '2026-07-20'],
  ['HA11 นัดเปลี่ยน CB 1/2 เวลา 10:00', '2027-02-01'], ['นัดติดตั้งตู้ DB 1/2', '2027-02-01'], ['ระบบ AV 1/2', '2027-02-01'], ['ทีมงาน PM 1/2 10.00 น.', '2027-02-01'], ['นัดเดินท่อ 1/2 เวลา 10:00', '2027-02-01'], ['นัดเดินท่อ 1/2 นิ้ว เวลา 10:00', ''],
  ['นัดสิ้นเดือนก่อนวันที่ 31', '2027-01-31']
]) { const got = findDate(s, JAN20), ok = got === want; ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  date in "${s}"${ok ? '' : `  — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`); }
check('a double booth is not a date', 'HB2/4 นัด 10:00', { scheduledDate: '2026-12-09', scheduledTime: '10:00' });
check('ambiguous hour leaves time empty', 'นัดตอนสามโมง',
  { isAppointment: true, category: 'งานนัดหมาย', scheduledTime: '', timeUnclear: true, scheduledDate: '2026-12-09' });
check('นัด with no time', 'HA5 นัดลูกค้าหน้างาน', { isAppointment: true, scheduledTime: '', timeUnclear: true });
check('ตอน + time without นัด', 'HB2 เข้าไปเดินสายตอน 14:00', { isAppointment: true, scheduledTime: '14:00', category: 'งานนัดหมาย' });

// ---- booths with a point ----
check('sub-booth at the start', 'C08.1 ย้ายปลั๊ก 5A ไปหลังบูธ', { booth: 'C08.1', category: 'งานแก้ไข', ...noAppt });
check('sub-booth after บูธ', 'รบกวนบูธ C08.1 เพิ่มสปอตไลท์ 2 ดวง', { booth: 'C08.1', category: 'งานเพิ่มเติม' });
check('บูธ + space inside the name', 'บูธ C 08.1 ไฟดับ', { booth: 'C08.1' });
check('two-figure sub-booth after บูธ', 'บูธ C08.10 ไฟดับ', { booth: 'C08.10' });
check('sub-booth and appointment time', 'C08.1 นัด 15.50', { booth: 'C08.1', scheduledTime: '15:50' });
check('two sub-booths', 'C08.1 และ C08.2 ไฟดับ', { booth: 'C08.1', booths: ['C08.1', 'C08.2'] });
check('sub-booth at the end of a sentence', 'ไฟดับที่ C08.2.', { booth: 'C08.2' });
check('double booth', 'TV05-06 ไฟดับ', { booth: 'TV05-06' });
check('TV booth after บูธ', 'บูธ TV05 ไฟดับ', { booth: 'TV05' });
check('televisions are not a booth', 'HA5 เพิ่มปลั๊ก TV 2 เครื่อง', { booth: 'HA5', booths: ['HA5'] });
for (const [t, why] of [['สาย VCT 2x2.5 หมด', 'cable'], ['สาย VCT 2.5 หมด', 'cable without x'], ['ใช้ AC 2.5 ตัน', 'air con'], ['ขอสาย A 1.50 เมตร', 'length'], ['ช่างกลุ่ม B 10.30 น. เข้า', 'time'],
  ['ช่างกลุ่ม B 10.30 เข้า', 'time without น.'], ['เพิ่มปลั๊ก x2', 'quantity'], ['เพิ่มเบรกเกอร์ B15/S', 'breaker'], ['เพิ่ม 60/T 2 ตัว', 'breaker 60/T'], ['หลุม 13D2 ไม่มีฝา', 'pit']])
  check(`not a booth: ${why}`, t, { booth: '' });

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

// ---- what may follow or stand before a booth (review of 24 Dec 2026) ----
for (const t of ['C08.1 ตรวจไฟ', 'บูธ C08.1 ตรวจไฟ', 'C08.1\nตรวจไฟหน่อยค่ะ', 'C08.1\nตรงหลังบูธไฟดับ', 'บูธ C08.1 ตันบูธ', 'C08.1\nA socket 2 จุด', 'C08.1 A ช็อต', 'C08.1 น.ส.แอน แจ้งไฟดับ', 'C08.1 AC ดับ', 'C 08.1 ไฟดับ'])
  check(`C08.1 is read: ${JSON.stringify(t)}`, t, { booth: 'C08.1' });
for (const t of ['จอ LED P3.9 HA11 ไฟดับ', 'ตู้ W1.2 H2.5 D0.6 ลง HA11', 'สูง H2.5 m HA11', 'USB3.0 HA11 ไม่มีไฟ', 'แบบ V1.2 HA11 แก้ไข', 'เพิ่มไฟ T5.8 2 ชุด HA11'])
  check(`a size or model is not the booth: ${t}`, t, { booth: 'HA11', booths: ['HA11'] });
check('short spelling of a sub-booth', 'C2.2 ไฟดับ', { booth: 'C2.2' });
check('...the first booth mentioned wins', 'C2.2 ไฟดับ อยู่ข้าง HA11', { booth: 'C2.2' });
check('...unless บูธ is written before another', 'C2.2 ฝากบอกบูธ HA11 ไฟดับ', { booth: 'HA11' });
for (const t of ['HA11-20 แอมป์ 1 จุด', 'HA11-32 A', 'HA11-12 น. เข้าไป', 'เพิ่มปลั๊ก HA11-12 จุด'])
  check(`a number with a unit is not a double booth: ${t}`, t, { booth: 'HA11', booths: ['HA11'] });
check('double booth, then a quantity', 'TV05-06 เพิ่มปลั๊ก 2 จุด', { booth: 'TV05-06' });
check('booth zone X with its zero', 'X05 ไฟดับ', { booth: 'X05' });
check('a 55 inch television', 'บูธ TV55 นิ้ว', { booth: '' });
// NCC = our own main, one of the three kinds of breaker
for (const t of ['HA11 เพิ่ม Ⓑ 60/T NCC 2 ชุด', 'เพิ่ม Ⓑ 60/T NCC 2 ชุด HA11', 'เมน NCC1 ดับ HA11', 'ncc 3 ชุด ลง HA11'])
  check(`NCC is a main, not a booth: ${t}`, t, { booth: 'HA11', booths: ['HA11'] });

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
