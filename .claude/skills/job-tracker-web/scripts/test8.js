// Order of the job list: open jobs on top (newest sent first, as before), closed jobs (done or cancelled) below,
// ordered by when they were closed: closed later on top, closed earlier below. In-memory Supabase only.
const { chromium } = require('playwright');
const path = require('path');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}
const until = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);
const order = (page) => page.evaluate(() => [...document.querySelectorAll('#jobsList [data-job-card]')].map(el => el.getAttribute('data-job-card')).join(','));

(async () => {
  const mock = createMock({ indexPath });
  const now = Date.now();
  const min = 60000;
  // sent at (minutes ago), closed at (minutes ago)
  const seed = [
    { id: 'o1', sent: 20, status: 'รอรับใบงาน' },
    { id: 'd1', sent: 19, status: 'งานเสร็จแล้ว', closed: 1 },
    { id: 'c1', sent: 18, status: 'ยกเลิกใบงาน', closed: 2 },
    { id: 'd2', sent: 17, status: 'งานเสร็จแล้ว', closed: 3 },
    { id: 'o2', sent: 16, status: 'กำลังทำ' },
    { id: 'd3', sent: 15, status: 'งานเสร็จแล้ว', closed: 4 }
  ];
  seed.forEach((s, i) => {
    const createdAt = now - s.sent * min;
    const data = { seqNumber: i + 1, jobLabel: `ใบงานพิมพ์ครั้งที่ ${i + 1}`, jobMode: 'text', booth: 'HA' + (i + 1), category: 'งานทั่วไป',
      details: 'งาน ' + s.id, scheduledDate: '', scheduledTime: '', status: s.status, createdBy: 'แอน', createdByRole: 'กลุ่ม Counter',
      createdAt, updatedAt: s.closed ? now - s.closed * min : createdAt, images: [], closeImages: [], notes: [], followUpCount: 0 };
    if (s.status !== 'รอรับใบงาน') { data.acceptedBy = 'ก๊อฟ'; data.acceptedAt = createdAt + min; }
    if (s.status === 'งานเสร็จแล้ว') { data.completedBy = 'ก๊อฟ'; data.completedAt = now - s.closed * min; }
    if (s.status === 'ยกเลิกใบงาน') { data.cancelledBy = 'แอน'; data.cancelledAt = now - s.closed * min; data.cancelReason = 'ทดสอบ'; }
    mock.db.jobs.set(s.id, { id: s.id, data, created_at: new Date(createdAt).toISOString() });
  });

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await mock.attach(ctx, 'A');
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(mock.APP_ORIGIN + '/');
  await page.fill('#loginName', 'ก๊อฟ');
  await page.selectOption('#loginRole', 'Electrical');
  await page.locator('button:has-text("เข้าสู่ระบบ")').first().evaluate(el => el.click());
  await page.waitForSelector('#appScreen:not(.hidden)');
  await until(page, () => document.querySelectorAll('#jobsList [data-job-card]').length === 6);

  let o = await order(page);
  record('all jobs: open on top (newest first), then closed by close time (latest first)', o === 'o2,o1,d1,c1,d2,d3', o);

  await page.evaluate(() => selectCategory('งานเสร็จแล้ว'));
  await until(page, () => document.querySelectorAll('#jobsList [data-job-card]').length === 3);
  o = await order(page);
  record('done tab: closed later on top', o === 'd1,d2,d3', o);

  await page.evaluate(() => selectCategory('ใบงานที่ถูกยกเลิก'));
  await until(page, () => document.querySelectorAll('#jobsList [data-job-card]').length === 1);
  o = await order(page);
  record('cancelled tab shows the cancelled job', o === 'c1', o);

  // a job closed just now goes to the top of the closed jobs, below the open ones
  await page.evaluate(() => selectCategory('งานทั้งหมด'));
  await page.evaluate(() => {
    const j = jobs.find(x => x.id === 'o1');
    j.status = 'งานเสร็จแล้ว'; j.acceptedBy = 'ก๊อฟ'; j.completedBy = 'ก๊อฟ'; j.completedAt = Date.now(); j.updatedAt = j.completedAt;
    scheduleRenderJobs(true);
  });
  await until(page, (want) => [...document.querySelectorAll('#jobsList [data-job-card]')].map(el => el.getAttribute('data-job-card')).join(',') === want, 'o2,o1,d1,c1,d2,d3', 4000);
  o = await order(page);
  record('closing a job moves it to the top of the closed jobs', o === 'o2,o1,d1,c1,d2,d3', o);
  await page.evaluate(() => {
    const j = jobs.find(x => x.id === 'd3');
    j.status = 'กำลังทำ'; delete j.completedAt; delete j.completedBy; j.updatedAt = Date.now();
    scheduleRenderJobs(true);
  });
  await until(page, (want) => [...document.querySelectorAll('#jobsList [data-job-card]')].map(el => el.getAttribute('data-job-card')).join(',') === want, 'd3,o2,o1,d1,c1,d2', 4000);
  o = await order(page);
  record('a job that is open again goes back among the open jobs (by send time)', o === 'd3,o2,o1,d1,c1,d2', o);

  record('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const passed = results.filter(r => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
