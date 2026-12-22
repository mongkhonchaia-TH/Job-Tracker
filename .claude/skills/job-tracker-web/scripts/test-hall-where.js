// Matching the booth typed on a job to a booth on the floor plan (hall/where.js). No browser, made-up booth names.
// The rule: a wrong booth is worse than no booth, so anything that isn't clear must come back empty or "unsure".
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '../../../..');
const ctx = vm.createContext({});
vm.runInContext(['hall/setup/read-xls.js', 'hall/where.js'].map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n') + '\n;this.boothFinder = boothFinder;', ctx);

const names = ['A01', 'A02', 'A03', 'A05', 'A12', 'B01', 'B02', 'B12', 'C02.1', 'C02.2', 'C09.1', 'C16', 'C22', 'E30.1', 'E30.2', 'F05', 'GX05', 'KT06', 'D01A',
  'MAIN STAGE', 'STAGE A', 'STAGE B', 'HALL 1', 'HALL 2', 'ตะวันสีทอง PAVILION', 'กาแฟดอย PAVILION', 'INFORMATION', 'จุดลงทะเบียน', 'เวทีกลาง ก'];
const find = ctx.boothFinder(names);
let pass = 0, total = 0;
// The work page loads where.js alone (its own boothKey means something else), so where.js carries the two key functions itself
const alone = vm.createContext({}); vm.runInContext('function boothKey() { return "x"; }\n' + fs.readFileSync(path.join(root, 'hall/where.js'), 'utf8') + '\n;this.boothFinder = boothFinder; this.keys = boothFinder.keys;', alone);
const same = (name, ok) => { total++; if (ok) pass++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); };
function check(name, booth, details, want, sure) {
  const r = find(booth, details), ok = r.names.join('|') === want && (!want || sure === undefined || r.sure === sure);
  total++; if (ok) pass++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  — "${booth}" / "${details}" gave ${JSON.stringify(r)}, want "${want}"${sure === undefined ? '' : ' sure=' + sure}`}`);
}
// the booth field, the way staff type it
check('same text', 'B02', '', 'B02', true);
check('no leading zero', 'B2', '', 'B02', true);
check('lower case, dash and spaces', ' b - 02 ', '', 'B02', true);
check('with the word booth in Thai', 'บูธ B2', '', 'B02', true);
check('with the word booth in English', 'Booth No. F05', '', 'F05', true);
check('sub-booth without zero', 'C2.2', '', 'C02.2', true);
check('sub-booth with a dash', 'C02-2', '', 'C02.2', true);
check('sub-booth with a slash', 'E30/1', '', 'E30.1', true);
check('Thai digits', 'B๐๒', '', 'B02', true);
check('two letters', 'gx5', '', 'GX05', true);
check('letter at the end', 'D1A', '', 'D01A', true);
check('several booths', 'A01, B12', '', 'A01|B12', true);
check('several booths with และ', 'A1 และ A3', '', 'A01|A03', true);
check('several booths with a slash', 'A01/A02', '', 'A01|A02', true);
check('a range', 'A01-A03', '', 'A01|A02|A03', true);
check('a short range', 'A1-3', '', 'A01|A02|A03', true);
check('several booths, the letter typed once', 'A1,2,3', '', 'A01|A02|A03', false);
check('two booths with a slash, the letter typed once', 'A01/02', '', 'A01|A02', false);
check('the letter typed once, one of them not on the plan', 'A1, 2, 9', '', 'A01|A02', false);
check('a count after a comma is not a booth', 'A1, 2 จุด', '', 'A01', true);
check('a booth and a cabinet: not certain', 'A1 ตู้ B2', '', 'A01|B02', false);
check('a breaker size that is also a booth on the plan: the first booth, not certain', 'A1 เบรกเกอร์ C16', '', 'A01', false);
check('a breaker size that is no booth: still certain', 'A1 เบรกเกอร์ C40', '', 'A01', true);
check('a second booth right after a word for a thing: not certain', 'A1 เพิ่มปลั๊ก B2', '', 'A01', false);
check('only a breaker size in the booth field: not certain', 'เบรกเกอร์ C16', '', 'C16', false);
check('a second booth in brackets: not certain', 'A1 (B2)', '', 'A01|B02', false);
check('from one letter to another: not certain', 'A1 ถึง B2', '', 'A01|B02', false);
check('a range of sub-booths: not certain', 'E30.1-E30.2', '', 'E30.1|E30.2', false);
check('a range after a comma: not certain', 'A1, 2-3', '', 'A01', false);
check('a number and a note after a comma: not certain', 'A1, 2 (ไฟดับ)', '', 'A01', false);
check('an ampere after a comma is not a booth', 'A1, 15A', '', 'A01', true);
check('a phone number after a comma is not a booth', 'A1, 0812345678', '', 'A01', true);
check('the only booth in the field counts, but after a word for a thing it is a guess', 'ขอปลั๊ก B2', '', 'B02', false);
check('sub-booths, the number typed once', 'C2.1, 2', '', 'C02.1|C02.2', false);
check('the word booth twice is still certain', 'บูธ A1 กับ บูธ B2', '', 'A01|B02', true);
check('booth and a count is not booth A12', 'A1 2 จุด', '', 'A01', true);
check('not on the plan', 'B99', '', '');
check('sub-booth that is not on the plan', 'B02.7', '', '');
check('main number of split booths: all its parts, as a guess', 'C2', '', 'C02.1|C02.2', false);
check('a digit never disappears', 'C1', '', '');
check('nothing typed', '', '', '');
// areas have names, not codes
check('area by its exact name', 'Main Stage', '', 'MAIN STAGE', true);
check('area name with a slip', 'บูธตระวันสรีทอง', '', 'ตะวันสีทอง PAVILION', false);
check('area name typed with double เ', 'กาเเฟดอย', '', 'กาแฟดอย PAVILION');
check('one letter apart is another stage', 'Stage A', '', 'STAGE A', true);
check('one digit apart is another hall', 'Hall 2', '', 'HALL 2', true);
check('Thai letter at the end: its own area', 'เวทีกลาง ก', '', 'เวทีกลาง ก', true);
check('Thai letter at the end: another area is not a slip', 'เวทีกลาง ข', '', '');
check('a stage that is not on the plan', 'Stage C', '', '');
check('a hall that is not on the plan', 'Hall 3', '', '');
check('a short unclear name', 'เวที', '', '');
// booth field empty or wrong: look in the details, always marked as a guess
check('booth in the details', '', 'บูธ C09.1 ขอเพิ่มปลั๊ก 2 จุด', 'C09.1', false);
check('booth in the details without zero', '', 'บูธ c9.1 เพิ่มเบรกเกอร์ 15A', 'C09.1', false);
check('booth in the details without the word booth', '', 'A05 ไฟไม่ติด', 'A05', false);
check('two booths after the word booth', '', 'บูธ A01, A02 ไฟดับ', 'A01|A02', false);
check('breaker size is not a booth', '', 'เปลี่ยนเบรกเกอร์ C16 ให้ด้วย', '');
check('a spare breaker (ลูกย่อย) is not a booth', '', 'เปลี่ยนลูกย่อย C16 ให้ด้วย', '');
check('a lamp type is not a booth', '', 'เปลี่ยนหลอด C22', '');
check('breaker text with spaces is not a booth', '', 'เพิ่ม B 12 A', '');
check('ampere is not a booth', '', 'ปลั๊ก 15A 2 จุด', '');
check('two different codes and no word booth: do not guess', '', 'A05 กับ F05 ไฟกระพริบ', '');
check('area name inside the details', '', 'เพิ่มปลั๊กหลังเวที main stage 2 จุด', 'MAIN STAGE', false);
check('booth field wins over the details', 'A05', 'ย้ายจากบูธ F05', 'A05', true);
{ const odd = ['a-01', 'A 1', 'A01', 'บูธ A๑', 'Booth No. F05', 'A5.1', 'A5-1', 'A5/1', 'D1A', 'MAIN STAGE', 'A1000', '', 'กาแฟ', ...names], xls = vm.runInContext('({ boothKey, thNum })', ctx);
  same('where.js reads booth numbers exactly like the Excel reader', !!alone.keys && odd.every(n => alone.keys.boothKey(n) === xls.boothKey(n) && alone.keys.thNum(n) === xls.thNum(n)));
  const f2 = alone.boothFinder(names); same('where.js works alone beside another boothKey', [['B2', ''], ['C02', ''], ['บูธตระวันสรีทอง', ''], ['', 'บูธ C09.1 ขอเพิ่มปลั๊ก']].every(q => JSON.stringify(f2(...q)) === JSON.stringify(find(...q)))); }
console.log(`\n${pass}/${total} passed`);
process.exit(pass === total ? 0 : 1);
