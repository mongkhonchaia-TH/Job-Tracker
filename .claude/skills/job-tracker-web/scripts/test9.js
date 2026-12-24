// Booth history popup (ประวัติบูธ): per booth, what was added / removed, read from the job text.
// In-memory Supabase only.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}
const until = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);
const booths = (page) => page.evaluate(() => [...document.querySelectorAll('#boothHistoryList [data-booth-key]')].map(el => el.getAttribute('data-booth-key')).join(','));
const cardText = (page, key) => page.evaluate(k => document.querySelector(`#boothHistoryList [data-booth-key="${k}"]`)?.innerText || '', key);
const chips = (page, key) => page.evaluate(k => [...document.querySelectorAll(`#boothHistoryList [data-booth-key="${k}"] .bh-chip`)].map(e => e.textContent.trim()).join(' | '), key);
const statuses = (page, key) => page.evaluate(k => [...document.querySelectorAll(`#boothHistoryList [data-booth-key="${k}"] [data-bh-row] .bh-status`)].map(e => e.textContent.trim()).join(','), key);

(async () => {
  const mock = createMock({ indexPath });
  const now = Date.now();
  const min = 60000;
  const seed = [
    { id: 'j1', booth: 'HA11', cat: 'งานเพิ่มเติม', details: 'HA 11 เพิ่มปลั๊ก 5A จำนวน 2 ตัวค่ะ ลูกค้าชี้จุดติดตั้งหน้างานค่ะ', status: 'งานเสร็จแล้ว', sent: 90, closed: 60 },
    { id: 'j2', booth: 'HA 11', cat: 'งานเพิ่มเติม', details: 'HA11 เพิ่มสปอตไลท์ 3 ดวงหน้าบูธ', status: 'รอรับใบงาน', sent: 10 },
    { id: 'j3', booth: 'HA5', cat: 'งานแก้ไข', details: 'บูธ HA5 รบกวนเก็บเบรกเกอร์ 15A/S (L) ลงให้ก่อนนะคะ', status: 'งานเสร็จแล้ว', sent: 150, closed: 120 },
    { id: 'j4', booth: 'HB12', cat: 'งานเพิ่มเติม', details: 'HB12 ขอเพิ่มเมน 30A/s 1 ตัวค่ะ', status: 'ยกเลิกใบงาน', sent: 40, closed: 30 },
    { id: 'j5', booth: 'HC3', cat: 'งานเพิ่มเติม', details: '', mode: 'photo', status: 'งานเสร็จแล้ว', sent: 230, closed: 200 },
    { id: 'j6', booth: 'JK45', cat: 'งานนัดหมาย', details: 'JK45 นัดติดตั้งอุปกรณ์ตอนบ่ายสามห้าสิบค่ะ', status: 'รอรับใบงาน', sent: 5 }
  ];
  seed.forEach((s, i) => {
    const createdAt = now - s.sent * min;
    const mode = s.mode || 'text';
    const data = { seqNumber: i + 1, jobLabel: mode === 'photo' ? `ใบงานที่ ${i + 1}` : `ใบงานพิมพ์ครั้งที่ ${i + 1}`, jobMode: mode, booth: s.booth,
      category: s.cat, details: s.details, scheduledDate: '', scheduledTime: '', status: s.status, createdBy: 'แอน', createdByRole: 'กลุ่ม Counter',
      createdAt, updatedAt: s.closed ? now - s.closed * min : createdAt, images: [], closeImages: [], notes: [], followUpCount: 0 };
    if (s.status === 'งานเสร็จแล้ว') { data.acceptedBy = 'ก๊อฟ'; data.acceptedAt = createdAt + min; data.completedBy = 'ก๊อฟ'; data.completedAt = now - s.closed * min; }
    if (s.status === 'ยกเลิกใบงาน') { data.cancelledBy = 'แอน'; data.cancelledAt = now - s.closed * min; data.cancelReason = 'ทดสอบ'; }
    mock.db.jobs.set(s.id, { id: s.id, data, created_at: new Date(createdAt).toISOString() });
  });

  const browser = await chromium.launch();
  const errors = [];
  async function open(name, role, cards = 6) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    await mock.attach(ctx, name);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    await page.goto(mock.APP_ORIGIN + '/');
    await page.fill('#loginName', role === 'Electrical' ? 'ก๊อฟ' : 'แอน');
    await page.selectOption('#loginRole', role);
    await page.locator('button.jt-go').first().evaluate(el => el.click());
    await page.waitForSelector('#appScreen:not(.hidden)');
    await until(page, n => document.querySelectorAll('#jobsList [data-job-card]').length === n, cards);
    return page;
  }
  const A = await open('A', 'กลุ่ม Counter');
  const B = await open('B', 'Electrical');

  // entry from the summary popup
  await A.evaluate(() => openSummaryModal());
  await A.click('#summaryBoothHistoryBtn');
  const opened = await until(A, () => !document.getElementById('boothHistoryModal').classList.contains('hidden') && document.getElementById('summaryModal').classList.contains('hidden'));
  record('summary button opens booth history', opened);

  let b = await booths(A);
  record('add/remove view: booths with items, latest first; cancelled and appointment left out; "HA 11" grouped with HA11', b === 'HA11,HA5,HC3', b);
  let c = await chips(A, 'HA11');
  record('HA11 totals', c === '+ ปลั๊ก 5A ×2 | + สปอตไลท์ ×3', c);
  c = await chips(A, 'HA5');
  record('HA5 removal total', c === '− เบรกเกอร์ 15A/S (L) ×1', c);
  let s = await statuses(A, 'HA11');
  record('HA11 rows oldest first with status words', s === 'ติดตั้งแล้ว,รอช่าง', s);
  s = await statuses(A, 'HA5') + ' / ' + await statuses(A, 'HC3');
  record('removal done = เก็บแล้ว, photo job done = เสร็จแล้ว', s === 'เก็บแล้ว / เสร็จแล้ว', s);
  let t = await cardText(A, 'HA11');
  record('row shows quantity, unit, job label, technician and original text',
    t.includes('2 ตัว') && t.includes('ใบงานพิมพ์ครั้งที่ 1') && t.includes('ช่างก๊อฟ') && t.includes('ลูกค้าชี้จุดติดตั้ง'), t.replace(/\n/g, ' / ').slice(0, 200));
  t = await cardText(A, 'HC3');
  record('photo job row', t.includes('ใบงานแบบรูป'), t.replace(/\n/g, ' / '));
  t = await A.textContent('#boothHistoryCount');
  record('count line', t.includes('3 บูธ') && t.includes('4 รายการ'), t);

  await A.click('#boothModeAll');
  await until(A, () => document.querySelector('#boothHistoryList [data-booth-key]')?.getAttribute('data-booth-key') === 'JK45');
  b = await booths(A);
  record('all-jobs view adds the appointment, still no cancelled job', b === 'JK45,HA11,HA5,HC3', b);
  t = await cardText(A, 'JK45');
  record('job with no item shows its text', t.includes('นัดติดตั้งอุปกรณ์'), t.replace(/\n/g, ' / '));
  await A.click('#boothModeItems');

  await A.fill('#boothHistorySearch', 'ha 5');
  await until(A, () => document.querySelectorAll('#boothHistoryList [data-booth-key]').length === 1);
  b = await booths(A);
  record('search by booth (spaces ignored)', b === 'HA5', b);
  await A.fill('#boothHistorySearch', '');
  await until(A, () => document.querySelectorAll('#boothHistoryList [data-booth-key]').length === 3);

  // CSV: one row per item in the current view
  const [dl] = await Promise.all([A.waitForEvent('download'), A.click('#boothHistoryCsvBtn')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8').replace(/^﻿/, '').trim().split('\n');
  record('CSV: header + one row per item', csv.length === 5 && csv.some(r => r.includes('"HA11"') && r.includes('"เพิ่ม"') && r.includes('"ปลั๊ก 5A"') && r.includes('"2"') && r.includes('"ตัว"')), csv.join(' || ').slice(0, 300));

  // copy for LINE
  await A.evaluate(() => { window.__copied = ''; navigator.clipboard.writeText = (x) => { window.__copied = x; return Promise.resolve(); }; });
  await A.click('#boothHistoryLineBtn');
  await until(A, () => window.__copied.length > 0);
  t = await A.evaluate(() => window.__copied);
  record('copy for LINE has booths and totals', t.includes('HA11') && t.includes('+ ปลั๊ก 5A ×2') && t.includes('− เบรกเกอร์ 15A/S (L) ×1'), t.replace(/\n/g, ' / ').slice(0, 200));

  // live: device B closes j2 while A has the popup open
  await B.evaluate(() => { openCloseJobModal('j2'); confirmCloseJob(); });
  const live = await until(A, () => [...document.querySelectorAll('#boothHistoryList [data-booth-key="HA11"] .bh-status')].map(e => e.textContent.trim()).join(',') === 'ติดตั้งแล้ว,ติดตั้งแล้ว', null, 10000);
  record('closing a job on another device updates the open popup', live, await statuses(A, 'HA11'));

  // "ดูใบงาน" goes to the job list filtered to the booth
  await A.click('#boothHistoryList [data-booth-key="HA11"] .bh-show-jobs');
  const shown = await until(A, () => document.getElementById('boothHistoryModal').classList.contains('hidden') &&
    [...document.querySelectorAll('#jobsList [data-job-card]')].map(e => e.getAttribute('data-job-card')).sort().join(',') === 'j1,j2');
  record('"ดูใบงาน" shows that booth\'s jobs (HA11 and "HA 11")', shown, await A.evaluate(() => document.getElementById('searchInput').value + ' → ' + [...document.querySelectorAll('#jobsList [data-job-card]')].map(e => e.getAttribute('data-job-card')).join(',')));
  await A.evaluate(() => { document.getElementById('searchInput').value = ''; scheduleRenderJobs(true); });
  await until(A, () => document.querySelectorAll('#jobsList [data-job-card]').length === 6);

  // booth badge on a job card opens the popup for that booth (a computer shows the picked job only: pick j3 first)
  await A.evaluate(() => { if (isDeskLayout()) openDeskJob('j3'); });
  await A.click('#jobsList [data-job-card="j3"] [data-booth-history]');
  const badge = await until(A, () => !document.getElementById('boothHistoryModal').classList.contains('hidden') &&
    [...document.querySelectorAll('#boothHistoryList [data-booth-key]')].map(e => e.getAttribute('data-booth-key')).join(',') === 'HA5');
  record('booth badge opens history for that booth', badge, await A.evaluate(() => document.getElementById('boothHistorySearch').value));
  await A.keyboard.press('Escape');
  record('Escape closes the popup', await until(A, () => document.getElementById('boothHistoryModal').classList.contains('hidden')));

  // phone width: long original text must not push the card (and its "ดูใบงาน" button) past the screen edge
  await A.setViewportSize({ width: 375, height: 812 });
  await A.evaluate(() => openBoothHistory());
  await A.waitForTimeout(200);
  const fit = await A.evaluate(() => {
    const list = document.getElementById('boothHistoryList').getBoundingClientRect();
    return [...document.querySelectorAll('#boothHistoryList [data-booth-key]')].map(card => {
      const c = card.getBoundingClientRect(), b = card.querySelector('.bh-show-jobs').getBoundingClientRect();
      return c.right <= list.right + 1 && b.right <= c.right && b.left >= c.left ? '' : `${card.dataset.boothKey} card ${Math.round(c.right)} button ${Math.round(b.right)} list ${Math.round(list.right)}`;
    }).filter(Boolean);
  });
  record('phone width: cards and "ดูใบงาน" fit inside the popup', fit.length === 0, fit.join(' | '));

  // ---- booth names with a point (sub-booths): C08.1 used to show as C081, and C2.2 was mixed with C22 ----
  mock.db.jobs.clear();
  [['p1', 'C08.1', 'เพิ่มปลั๊ก 5A 2 ตัว'], ['p2', 'c 8.1', 'เพิ่มปลั๊ก 5A 1 ตัว'], ['p3', 'C08.2', 'เก็บสปอตไลท์ 1 ดวง'], ['p4', 'C2.2', 'เพิ่มปลั๊ก 5A 1 ตัว'], ['p5', 'C02.2', 'เพิ่มปลั๊ก 5A 1 ตัว'],
    ['p6', 'C22', 'เพิ่มปลั๊ก 5A 4 ตัว'], ['p7', 'B2', 'เพิ่มปลั๊ก 5A 1 ตัว'], ['p8', 'B02', 'เพิ่มปลั๊ก 5A 1 ตัว'], ['p9', 'B21', 'เพิ่มปลั๊ก 5A 1 ตัว'], ['p10', 'Tv05-06', 'เพิ่มปลั๊ก 5A 1 ตัว']].forEach(([id, booth, details], i) => {
    const createdAt = now - (i + 1) * min;
    mock.db.jobs.set(id, { id, created_at: new Date(createdAt).toISOString(), data: { seqNumber: i + 1, jobLabel: `ใบงานพิมพ์ครั้งที่ ${i + 1}`, jobMode: 'text', booth, category: 'งานเพิ่มเติม', details, scheduledDate: '', scheduledTime: '',
      status: 'รอรับใบงาน', createdBy: 'แอน', createdByRole: 'กลุ่ม Counter', createdAt, updatedAt: createdAt, images: [], closeImages: [], notes: [], followUpCount: 0 } });
  });
  const C = await open('C', 'กลุ่ม Counter', 10);
  const heads = () => C.evaluate(() => [...document.querySelectorAll('#boothHistoryList [data-booth-key]')].map(e => e.querySelector('span').textContent.trim() + ':' + e.querySelectorAll('[data-bh-row]').length).sort().join(' '));
  const cards = () => C.evaluate(() => [...document.querySelectorAll('#jobsList [data-job-card]')].map(e => e.getAttribute('data-job-card')).sort().join(','));
  const type = async (q) => { await C.fill('#boothHistorySearch', q); await C.waitForTimeout(250); };
  await C.evaluate(() => openBoothHistory());
  let h = await heads();
  record('sub-booths keep their point, one card per booth (C2.2 with C02.2, B2 with B02, never with C22 or B21)', h === 'B02:2 B21:1 C02.2:2 C08.1:2 C08.2:1 C22:1 TV05-06:1', h);
  await C.evaluate(() => { window.__copied = ''; navigator.clipboard.writeText = (x) => { window.__copied = x; return Promise.resolve(); }; });
  await C.click('#boothHistoryLineBtn');
  await until(C, () => window.__copied);
  t = await C.evaluate(() => window.__copied);
  record('LINE copy has the booth as it is written', t.includes('▪ C08.1') && t.includes('▪ TV05-06') && !/C081|TV0506/.test(t), t.replace(/\n/g, ' / ').slice(0, 160));
  const [dl2] = await Promise.all([C.waitForEvent('download'), C.click('#boothHistoryCsvBtn')]);
  t = fs.readFileSync(await dl2.path(), 'utf8');
  record('CSV has the booth as it is written', t.includes('"C08.1"') && t.includes('"C02.2"') && !/"C081"|"C022"/.test(t));
  await type('C08'); h = await heads();
  record('search C08: its sub-booths', h === 'C08.1:2 C08.2:1', h);
  await type('c8.1'); h = await heads();
  record('search without the zero', h === 'C08.1:2', h);
  await type('C081'); h = await heads();
  record('search the old way (C081) still finds C08.1', h === 'C08.1:2', h);
  await type('C22'); h = await heads();
  record('search C22 does not bring C2.2', h === 'C22:1', h);
  await type('B2'); h = await heads();
  record('typing B2 lists every booth that starts like that', h === 'B02:2 B21:1', h);
  await type('');
  await C.click('#boothHistoryList [data-booth-key="B02"] .bh-show-jobs');
  await until(C, () => document.querySelectorAll('#jobsList [data-job-card]').length === 2);
  record('"ดูใบงาน" of B02 shows the jobs of that booth only (B2 and B02, not B21)', await cards() === 'p7,p8', await cards());
  await C.evaluate(() => { document.getElementById('searchInput').value = 'C2.2'; scheduleRenderJobs(true); });
  await until(C, () => document.querySelectorAll('#jobsList [data-job-card]').length === 2 && document.querySelector('#jobsList [data-job-card="p4"]'));
  record('job list search: C2.2 finds both spellings, not C22', await cards() === 'p4,p5', await cards());
  await C.evaluate(() => { document.getElementById('searchInput').value = 'c081'; scheduleRenderJobs(true); });
  await until(C, () => document.querySelector('#jobsList [data-job-card="p1"]'));
  record('job list search: C081 finds C08.1', await cards() === 'p1,p2', await cards());
  await C.evaluate(() => { document.getElementById('searchInput').value = ''; scheduleRenderJobs(true); });
  await until(C, () => document.querySelectorAll('#jobsList [data-job-card]').length === 10);
  await C.evaluate(() => { if (isDeskLayout()) openDeskJob('p1'); });
  await C.click('#jobsList [data-job-card="p1"] [data-booth-history]');
  await C.waitForTimeout(250); h = await heads();
  record('tapping the booth on a job: that booth, name with its point', h === 'C08.1:2' && await C.inputValue('#boothHistorySearch') === 'C08.1', h + ' / ' + await C.inputValue('#boothHistorySearch'));
  await C.evaluate(() => openBoothHistory('B2')); await C.waitForTimeout(150); h = await heads();
  record('tapping booth B2 does not bring B21', h === 'B02:2', h);
  await type('B21'); h = await heads();
  record('typing after a tap searches normally again', h === 'B21:1', h);
  await C.evaluate(() => { delete LineParse.boothId; delete LineParse.boothMatches; LineParse.normalizeBooth = (x) => String(x || '').toUpperCase().replace(/[\s\-_.]/g, ''); openBoothHistory('C08.1'); });
  await C.waitForTimeout(150); h = await heads();
  record('a phone that still has the old reader file in its cache shows C08.1 too', h.startsWith('C08.1:'), h);

  record('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
