// New features: server-checked reset PIN, unique job numbers, photos in Storage, static assets.
const { chromium } = require('playwright');
const path = require('path');
const crypto = require('crypto');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}
async function device(browser, mock, label) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await mock.attach(ctx, label);
  const page = await ctx.newPage();
  const errors = [];
  const dialogs = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });
  page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
  await page.goto(mock.APP_ORIGIN + '/');
  return { ctx, page, errors, dialogs, label };
}
async function login(d, name, role) {
  await d.page.fill('#loginName', name);
  await d.page.selectOption('#loginRole', role);
  await d.page.locator('button:has-text("เข้าสู่ระบบ")').first().evaluate(el => el.click());
  await d.page.waitForSelector('#appScreen:not(.hidden)');
}
const until = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout, polling: 20 }).then(() => true, () => false);

(async () => {
  const mock = createMock({ indexPath });
  const browser = await chromium.launch();
  const A = await device(browser, mock, 'A');
  const A2 = await device(browser, mock, 'A2');
  const B = await device(browser, mock, 'B');
  await login(A, 'ปอน', 'กลุ่ม Counter');
  await login(A2, 'แพร', 'กลุ่ม Counter');
  await login(B, 'ก๊อฟ', 'Electrical');
  await A.page.waitForTimeout(1200);

  // 1) two counters submit at the same moment -> different numbers everywhere
  await Promise.all([A, A2].map((d, i) => d.page.evaluate((i) => {
    setJobMode('text');
    document.getElementById('jobDetails').value = 'พร้อมกัน ' + i;
    isSubmittingJob = false;
    submitNewJob();
  }, i)));
  const labelsOk = await until(B.page, () => jobs.length === 2 && new Set(jobs.map(j => j.jobLabel)).size === 2, undefined, 6000);
  const labels = {};
  for (const d of [A, A2, B]) labels[d.label] = await d.page.evaluate(() => jobs.map(j => j.jobLabel).sort().join(' | '));
  const dbLabels = [...mock.db.jobs.values()].map(r => r.data.jobLabel).sort().join(' | ');
  await A.page.waitForTimeout(800);
  for (const d of [A, A2]) labels[d.label] = await d.page.evaluate(() => jobs.map(j => j.jobLabel).sort().join(' | '));
  record('same-moment submit: unique numbers in DB', dbLabels === 'ใบงานพิมพ์ครั้งที่ 1 | ใบงานพิมพ์ครั้งที่ 2', dbLabels);
  record('same-moment submit: every screen shows the DB numbers', labelsOk && Object.values(labels).every(v => v === dbLabels), JSON.stringify(labels));
  const cardText = await B.page.evaluate(() => document.getElementById('jobsList').textContent);
  record('cards show the final numbers', /ใบงานพิมพ์ครั้งที่ 1/.test(cardText) && /ใบงานพิมพ์ครั้งที่ 2/.test(cardText));

  // 2) reset modal does not reveal the PIN
  const modalText = await A.page.evaluate(() => document.getElementById('resetModal').textContent + document.getElementById('resetPinInput').placeholder);
  record('reset window does not show the PIN', !/9999/.test(modalText));
  const src = require('fs').readFileSync(indexPath, 'utf8');
  record('PIN is not in the page code', !/9999|RESET_SECURITY_PIN/.test(src));

  // 3) wrong PIN -> told, nothing deleted, screens unchanged
  A.dialogs.length = 0;
  await A.page.evaluate(() => { openResetModal(); document.getElementById('resetPinInput').value = '1111'; executeResetJobs('none'); });
  await A.page.waitForFunction(() => !isResettingInProgress, null, { timeout: 8000 });
  await A.page.waitForTimeout(600);
  record('wrong PIN: user is told', A.dialogs.some(d => /รหัสรีเซ็ตไม่ถูกต้อง/.test(d)), A.dialogs.join(' / '));
  const bCount = await B.page.evaluate(() => jobs.length);
  record('wrong PIN: nothing deleted', mock.db.jobs.size === 2 && bCount === 2);

  // 4) PIN changed in the database -> new PIN works
  mock.setResetPin('2468');
  await A.page.waitForTimeout(1600); // the page ignores repeated presses within 1.5s
  A.dialogs.length = 0;
  await A.page.evaluate(() => { openResetModal(); document.getElementById('resetPinInput').value = '2468'; executeResetJobs('none'); });
  const cleared = await until(B.page, () => jobs.length === 0, undefined, 8000);
  await A.page.waitForFunction(() => !isResettingInProgress, null, { timeout: 8000 });
  record('right PIN resets everything', cleared && mock.db.jobs.size === 0, A.dialogs.join(' / '));

  // 5) numbering restarts after reset
  await A.page.waitForTimeout(2700);
  await A.page.evaluate(() => { setJobMode('text'); document.getElementById('jobDetails').value = 'หลังรีเซ็ต'; isSubmittingJob = false; submitNewJob(); });
  await until(B.page, () => jobs.length === 1);
  const after = [...mock.db.jobs.values()][0]?.data?.jobLabel;
  record('numbering restarts at 1 after reset', after === 'ใบงานพิมพ์ครั้งที่ 1', after);

  const errs = [A, A2, B].flatMap(d => d.errors);
  console.log('\nUnexpected errors:', errs.slice(0, 10));
  const fails = results.filter(r => !r.ok);
  console.log(`\n${results.length - fails.length}/${results.length} passed`);
  await browser.close();
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
