// Booth history: reading "what was added / removed, how many" out of job text. Pure Node, no browser.
const path = require('path');
const { parseBoothItems, normalizeBooth } = require(path.join(__dirname, '../../../../line-parse.js'));

let pass = 0, fail = 0;
function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function check(name, got, want) {
  const ok = same(got, want);
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `\n      got:  ${JSON.stringify(got)}\n      want: ${JSON.stringify(want)}`}`);
}
const items = (t) => parseBoothItems(t).map(i => [i.kind, i.name, i.qty, i.unit, i.qtyGuessed]);

check('owner sample 1: add plug 5A x2',
  items('HA 11 เพิ่มปลั๊ก 5A จำนวน 2 ตัวค่ะ ลูกค้าชี้จุดติดตั้งหน้างานค่ะ @AlnicoZ895'),
  [['add', 'ปลั๊ก 5A', 2, 'ตัว', false]]);
check('owner sample 2: remove breaker, no quantity -> 1 guessed',
  items('บูธ HA5 รบกวนเก็บเบรกเกอร์ 15A/S (L) ลงให้ก่อนนะคะ ลูกค้าต้องการย้ายตำแหน่งไปใช้ที่อื่น ค่ะแต่ยังไม่ได้ตัดสินใจว่าจะย้ายไปที่ไหน @AlnicoZ895'),
  [['remove', 'เบรกเกอร์ 15A/S (L)', 1, '', true]]);
check('owner sample 3: appointment, nothing added', items('JK45 นัดติดตั้งอุปกรณ์ตอนบ่ายสามห้าสิบค่ะ'), []);
check('main 30A/s: amps are not a quantity', items('HB12 ขอเพิ่มเมน 30A/s 1 ตัวค่ะ'), [['add', 'เมน 30A/s', 1, 'ตัว', false]]);
check('spotlight 3 lamps, stops at หน้าบูธ', items('HA11 เพิ่มสปอตไลท์ 3 ดวงหน้าบูธ'), [['add', 'สปอตไลท์', 3, 'ดวง', false]]);
check('two items joined by และ', items('HC3 เพิ่มปลั๊ก 2 ตัว และไฟ 1 ดวง'),
  [['add', 'ปลั๊ก', 2, 'ตัว', false], ['add', 'ไฟ', 1, 'ดวง', false]]);
check('two items joined by comma, second inherits add', items('HC3 เพิ่มปลั๊ก 15A 2 ตัว, สปอตไลท์ 4 ดวง'),
  [['add', 'ปลั๊ก 15A', 2, 'ตัว', false], ['add', 'สปอตไลท์', 4, 'ดวง', false]]);
check('x2 quantity', items('ถอดปลั๊ก x2'), [['remove', 'ปลั๊ก', 2, '', false]]);
check('×3 quantity', items('เพิ่มไฟ LED ×3'), [['add', 'ไฟ LED', 3, '', false]]);
check('Thai word quantity', items('เพิ่มปลั๊กสองตัว'), [['add', 'ปลั๊ก', 2, 'ตัว', false]]);
check('Thai digits', items('เพิ่มปลั๊ก ๓ ตัว'), [['add', 'ปลั๊ก', 3, 'ตัว', false]]);
check('urgent job is not an item', items('HA9 ไฟดับทั้งบูธ ด่วนค่ะ'), []);
check('รื้อ removes', items('HB3 รื้อสปอตไลท์ทั้งหมด 6 ดวง'), [['remove', 'สปอตไลท์ทั้งหมด', 6, 'ดวง', false]]);
check('เพิ่ม with nothing after it gives nothing', items('HA2 เพิ่มให้หน่อยค่ะ'), []);
check('new line separates items', items('HA2\nเพิ่มปลั๊ก 1 ตัว\nเก็บไฟ 2 ดวง'),
  [['add', 'ปลั๊ก', 1, 'ตัว', false], ['remove', 'ไฟ', 2, 'ดวง', false]]);
check('booth code inside text is not in the name', items('เพิ่มปลั๊ก บูธ HA11 2 ตัว'), [['add', 'ปลั๊ก', 2, 'ตัว', false]]);
check('ไม่ต้องเก็บ is not a removal', items('HA3 ไม่ต้องเก็บปลั๊กนะคะ'), []);
check('เพิ่มเติม then the real item', items('งานเพิ่มเติม HA3 เพิ่มปลั๊ก 1 ตัว'), [['add', 'ปลั๊ก', 1, 'ตัว', false]]);
check('empty text', items(''), []);
check('cable size 2.5 is not a quantity', items('เพิ่มสาย VCT 2x2.5 10 เมตร'), [['add', 'สาย VCT 2x2.5', 10, 'เมตร', false]]);
check('normalizeBooth: spaces, dash, case', [normalizeBooth('ha 11'), normalizeBooth('HA-11'), normalizeBooth(' HA11 '), normalizeBooth('')], ['HA11', 'HA11', 'HA11', '']);

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
