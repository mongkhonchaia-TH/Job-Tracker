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
console.log(`\n${pass}/${total} passed`);
process.exit(pass === total ? 0 : 1);
