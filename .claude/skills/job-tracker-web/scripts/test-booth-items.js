// Booth history: reading "what was added / removed, how many" out of job text. Pure Node, no browser.
const path = require('path');
const { parseBoothItems, normalizeBooth, boothId, boothMatches } = require(path.join(__dirname, '../../../../line-parse.js'));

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

// ---- booth names with a point (sub-booths) ----
const names = (list) => list.map(normalizeBooth);
check('C08.1 stays C08.1 (it used to read C081)', names(['C08.1', 'c08.1', 'C 08.1', 'C08 .1', 'บูธ C08.1', 'บูธ: C08.1', 'BOOTH-C08.1', 'Booth No. C08.1', 'C-08.1', '๐', 'C๐๘.๑']),
  ['C08.1', 'C08.1', 'C08.1', 'C08.1', 'C08.1', 'C08.1', 'C08.1', 'C08.1', 'C08.1', '0', 'C08.1']);
check('ranges and lists keep their dash and comma', names(['Tv05-06', 'H25,H26', 'H25, H26', 'H25-H26']), ['TV05-06', 'H25,H26', 'H25,H26', 'H25-H26']);
check('stray marks at the ends are dropped', names(['C08.1.', ' HA11- ', '.C08', '-']), ['C08.1', 'HA11', 'C08', '']);
check('a booth called by a name keeps it', names(['บูธดอกไม้ไทย', 'ห้องคอนโทรล', 'เวที.1']), ['บูธดอกไม้ไทย', 'ห้องคอนโทรล', 'เวที.1']);
const id = (list) => list.map((b) => boothId(b));
check('same booth, different zeros: same id', id(['B2', 'B02', 'b 02', 'C2.2', 'C02.2', 'C8.3', 'St5', 'ST05']), ['B2', 'B2', 'B2', 'C2.2', 'C2.2', 'C8.3', 'ST5', 'ST5']);
check('different booths: different ids', new Set(id(['C22', 'C2.2', 'C08.1', 'C08.2', 'C81', 'C08', 'C2.1', 'C0', 'C0.5', 'TV05', 'TV05-06', 'TV06'])).size, 12);
const m = (q, list, exact) => list.filter((b) => boothMatches(b, q, exact));
const EVENT = ['B01', 'B2', 'B02', 'B12', 'B21', 'C02.2', 'C2.2', 'C22', 'C08.1', 'C8.2', 'C08', 'C81', 'H25,H26', 'H25', 'HB2', 'TV05-06', ''];
check('search C08 finds the booth and its sub-booths', m('C08', EVENT), ['C08.1', 'C8.2', 'C08']);
check('search c8 finds them too', m('c8', EVENT), ['C08.1', 'C8.2', 'C08', 'C81']);
check('search C2.2 finds both spellings, not C22', m('C2.2', EVENT), ['C02.2', 'C2.2']);
check('search B01 does not bring B12', m('B01', EVENT), ['B01']);
check('search by part of a name still works', m('25', EVENT), ['H25,H26', 'H25']);
check('exact (a tapped booth): only that booth', [m('B2', EVENT, true), m('C08.1', EVENT, true), m('C22', EVENT, true), m('TV05-06', EVENT, true)], [['B2', 'B02'], ['C08.1'], ['C22'], ['TV05-06']]);
check('exact H25 also shows the job shared by H25,H26', m('H25', EVENT, true), ['H25,H26', 'H25']);
check('exact H25 finds it in every way two booths are written', m('H25', ['H25/H26', 'H25-H26', 'H25 กับ H26', 'H25และH26', 'H25 (หลัง)', 'H26', 'H251'], true), ['H25/H26', 'H25-H26', 'H25 กับ H26', 'H25และH26', 'H25 (หลัง)']);
check('spellings the 3D hall treats as one booth', new Set(id(['C08.1', 'C08-1', 'C8.1', 'C08.01', 'C08/1'])).size, 1);
check('a dash that is not between numbers does not split a group', [new Set(id(['เวที 1', 'เวที-1'])).size, new Set(id(['HALL 1', 'HALL-1'])).size, new Set(id(['HA11-A', 'HA11A'])).size], [1, 1, 1]);
check('model numbers and quantities stay with the item', [items('เพิ่มไฟ LED P2.5 3 ชุด')[0].slice(1, 3), items('เพิ่มปลั๊ก HA11-12 จุด')[0].slice(1, 3), items('เพิ่มปลั๊ก C08.1 ตรงหน้าบูธ 2 จุด')[0].slice(1, 3)], [['ไฟ LED P2.5', 3], ['ปลั๊ก', 12], ['ปลั๊ก', 2]]);
check('sub-booth code is not part of the item name', items('C08.1 เพิ่มปลั๊ก C08.1 2 ตัว'), [['add', 'ปลั๊ก', 2, 'ตัว', false]]);
check('cable sizes stay in the item name', [items('เพิ่มสาย THW 1x2.5 5 เมตร')[0][1], items('เพิ่มสาย VCT 2.5 5 เมตร')[0][1]], ['สาย THW 1x2.5', 'สาย VCT 2.5']);
check('the kind of breaker stays in the name, the number is the quantity', ['Power', 'Lighting', 'NCC'].map((k) => items(`HA11 เพิ่ม Ⓑ 60/T ${k} 2 ชุด`)[0].slice(1, 4)), ['Power', 'Lighting', 'NCC'].map((k) => [`Ⓑ 60/T ${k}`, 2, 'ชุด']));

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
