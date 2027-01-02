// The real database gives every job and chat row created_at = 0 (bigint, default 0), so the page must never rely on that
// column for "newest first": order on screen after loading, more rows than one download holds (500 jobs, 180 chat
// messages), and typed dates around the end of a month or year. Also small things on a phone: long links, read marks,
// summary colours. In-memory Supabase only.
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
const min = 60000;
const job = (id, createdAt, more = {}) => ({ id, created_at: 0, data: { seqNumber: 1, jobLabel: 'ใบงาน ' + id, jobMode: 'text', booth: 'HA1', category: 'งานทั่วไป', details: 'งาน ' + id,
  scheduledDate: '', scheduledTime: '', status: 'รอรับใบงาน', createdBy: 'แอน', createdByRole: 'กลุ่ม Counter', createdAt, updatedAt: createdAt, images: [], closeImages: [], notes: [], followUpCount: 0, ...more } });
const chat = (id, timestamp) => ({ id, created_at: 0, data: { sender: 'แอน', role: 'กลุ่ม Counter', text: 'ข้อความ ' + id, time: '10:00', timestamp, image: '', avatar: '' } });

const errors = [];
async function device(browser, mock, name, role, who) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await mock.attach(ctx, name);
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(name + ': ' + e.message));
  await page.goto(mock.APP_ORIGIN + '/');
  await page.fill('#loginName', who);
  await page.selectOption('#loginRole', role);
  await page.locator('button.jt-go').first().evaluate(el => el.click());
  await page.waitForSelector('#appScreen:not(.hidden)');
  return page;
}
const order = (page, n = 9) => page.evaluate((n) => [...document.querySelectorAll('#jobsList [data-job-card]')].slice(0, n).map(el => el.getAttribute('data-job-card')).join(','), n);

async function fewJobs(browser) {
  const mock = createMock({ indexPath }), now = Date.now();
  ['a', 'b', 'c', 'd'].forEach((id, i) => mock.db.jobs.set(id, job(id, now - (40 - i * 5) * min))); // oldest stored first, like the real table
  const P = await device(browser, mock, 'few', 'Electrical', 'ก๊อฟ');
  await until(P, () => document.querySelectorAll('#jobsList [data-job-card]').length === 4);
  let o = await order(P);
  record('after loading: the newest open job is on top', o === 'd,c,b,a', o);
  await P.evaluate(async () => { const keep = jobs.find(j => j.id === 'a'); await fetchJobs(false, true); return keep.id; });
  await P.waitForTimeout(300);
  o = await order(P);
  record('the background check does not turn the list around', o === 'd,c,b,a', o);
  // a job this device missed arrives late through an update: it belongs below the newer ones
  await P.evaluate(() => { jobs = jobs.filter(j => j.id !== 'b'); renderJobs(); });
  await P.evaluate((b) => { jobs.unshift(b); renderJobs(); }, { id: 'b', ...mock.db.jobs.get('b').data });
  await P.waitForTimeout(200);
  o = await order(P);
  record('an older job that arrives late goes to its own place', o === 'd,c,b,a', o);
  await P.context().close();
}

async function manyRows(browser) {
  const mock = createMock({ indexPath }), now = Date.now();
  for (let i = 0; i < 505; i++) mock.db.jobs.set('m' + i, job('m' + i, now - (600 - i) * min, i < 495 && i !== 2 ? { status: 'งานเสร็จแล้ว', acceptedBy: 'ก๊อฟ', acceptedAt: now - (600 - i) * min, completedBy: 'ก๊อฟ', completedAt: now - (599 - i) * min } : {}));
  for (let i = 0; i < 190; i++) mock.db.chat_messages.set('c' + i, chat('c' + i, now - (400 - i) * min));
  const P = await device(browser, mock, 'many', 'Electrical', 'ก๊อฟ');
  await until(P, () => jobs.length >= 500 && chatMessages.length === 180, null, 15000);
  const s = await P.evaluate(() => ({ jobs: jobs.length, newest: jobs.some(j => j.id === 'm504'), oldest: jobs.some(j => j.id === 'm0'), oldOpen: jobs.filter(j => j.id === 'm2').length, chat: chatMessages.length, last: chatMessages[chatMessages.length - 1]?.id, first: chatMessages[0]?.id }));
  record('more than 500 jobs: the newest are loaded, the oldest left out', s.newest && !s.oldest, JSON.stringify(s));
  record('...but a job that is still open is always there, however old', s.jobs === 501 && s.oldOpen === 1, JSON.stringify(s));
  const quiet = (n) => P.evaluate(async (n) => {
    const lists = { jobs: 0, chat: 0 }, j = fetchJobs, c = fetchChatMessages;
    window.fetchJobs = (...a) => { lists.jobs++; return j(...a); }; window.fetchChatMessages = (...a) => { lists.chat++; return c(...a); };
    for (let i = 0; i < n; i++) { await pollJobsIfChanged(); await pollChatIfChanged(); }
    window.fetchJobs = j; window.fetchChatMessages = c;
    return lists;
  }, n);
  const q = await quiet(4);
  record('a quiet device with full lists downloads no list', q.jobs === 0 && q.chat === 0, JSON.stringify(q));
  const old = mock.db.jobs.get('m0'); // an old closed job, not loaded here, is changed on another device
  mock.db.jobs.set('m0', { ...old, data: { ...old.data, updatedAt: Date.now() } });
  const q2 = await quiet(4);
  record('a change to an old job that is not loaded costs one list, not one every round', q2.jobs === 1 && q2.chat === 0, JSON.stringify(q2));
  const mid = mock.db.jobs.get('m400'); // changed on another device while this one is saving the same job
  await P.evaluate(() => { pendingWriteOps.set ? pendingWriteOps.set('m400', 1) : pendingWriteOps.add('m400'); });
  mock.db.jobs.set('m400', { ...mid, data: { ...mid.data, closeNote: 'แก้จากอีกเครื่อง', updatedAt: Date.now() + 2 } });
  await quiet(2);
  await P.evaluate(() => pendingWriteOps.delete('m400'));
  await quiet(1);
  await P.waitForTimeout(300);
  const late = await P.evaluate(() => ({ note: jobs.find(j => j.id === 'm400')?.closeNote, card: !!document.querySelector('#jobsList [data-job-card="m400"]')?.textContent.includes('แก้จากอีกเครื่อง') }));
  record('a change made elsewhere during a save here arrives at the next check, on the card too', late.note === 'แก้จากอีกเครื่อง' && late.card, JSON.stringify(late));
  const q3 = await quiet(3);
  record('...and is downloaded once, not every round', q3.jobs === 0, JSON.stringify(q3));
  // a tap here while the same job is being downloaded: the card must keep what was tapped
  const was401 = mock.db.jobs.get('m401');
  mock.db.jobs.set('m401', { ...was401, data: { ...was401.data, closeNote: 'ของเก่ากว่า', updatedAt: Date.now() + 3 } });
  const tapped = await P.evaluate(async () => {
    const real = fetchFullRowsByIds;
    fetchFullRowsByIds = async (...a) => {
      const r = await real(...a);
      if (a[0] === 'jobs') { const i = jobs.findIndex(j => j.id === 'm401'); jobs[i] = { ...jobs[i], closeNote: 'เพิ่งกด', updatedAt: Date.now() + 9000 }; pendingWriteOps.set('m401', Date.now()); }
      return r;
    };
    await pollJobsIfChanged();
    fetchFullRowsByIds = real;
    const note = jobs.find(j => j.id === 'm401')?.closeNote;
    pendingWriteOps.delete('m401');
    return note;
  });
  record('a tap during a download is not undone by it', tapped === 'เพิ่งกด', String(tapped));
  mock.db.jobs.set('m401', was401);
  await P.evaluate(() => fetchJobs(false, true));
  const was = mock.db.jobs.get('m2'); // the old open job is closed on another device
  mock.db.jobs.set('m2', { ...was, data: { ...was.data, status: 'งานเสร็จแล้ว', completedBy: 'ก๊อฟ', completedAt: Date.now(), updatedAt: Date.now() + 5 } });
  await quiet(3);
  const gone = await P.evaluate(() => ({ stillOpen: jobs.filter(j => j.id === 'm2' && j.status !== 'งานเสร็จแล้ว').length, n: jobs.length }));
  record('...and when it is closed elsewhere it is no longer shown as open', gone.stillOpen === 0 && gone.n >= 500, JSON.stringify(gone));
  record('more than 180 chat messages: the newest are loaded', s.chat === 180 && s.last === 'c189' && s.first === 'c10', JSON.stringify(s));
  // one more of each while this device missed the live signal: the background check must bring them, and keep them
  mock.db.jobs.set('fresh', job('fresh', Date.now()));
  mock.db.chat_messages.set('cfresh', chat('cfresh', Date.now()));
  await P.evaluate(async () => { await pollJobsIfChanged(); await pollChatIfChanged(); });
  await P.waitForTimeout(400);
  const a = await P.evaluate(() => ({ job: jobs.some(j => j.id === 'fresh'), chat: chatMessages.some(m => m.id === 'cfresh'), top: document.querySelector('#jobsList [data-job-card]')?.getAttribute('data-job-card') }));
  record('a full list still notices a new job and a new message it missed', a.job && a.chat && a.top === 'fresh', JSON.stringify(a));
  // long after it arrived live (the arrival note has run out) the check must not take a message away
  await P.evaluate(() => { recentChatArrivals.clear(); recentJobArrivals.clear(); });
  await P.evaluate(async () => { await fetchChatMessages(false, true); await fetchJobs(false, true); });
  await P.waitForTimeout(300);
  const b = await P.evaluate(() => ({ job: jobs.some(j => j.id === 'fresh'), chat: chatMessages.some(m => m.id === 'cfresh') }));
  record('new messages and jobs do not disappear again on a busy event', b.job && b.chat, JSON.stringify(b));
  await P.context().close();
}

async function dates(browser) {
  const mock = createMock({ indexPath });
  const P = await device(browser, mock, 'dates', 'Electrical', 'ก๊อฟ');
  const typed = (at, list) => P.evaluate(({ at, list }) => {
    const Real = Date, fixed = new Real(...at).getTime();
    window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(fixed); } static now() { return fixed; } };
    try { return list.map(t => parseThaiDate(t) || ''); } finally { window.Date = Real; }
  }, { at, list });
  const read = (at, text) => P.evaluate(({ at, text }) => {
    const Real = Date, fixed = new Real(...at).getTime();
    window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(fixed); } static now() { return fixed; } };
    try { return [parseThaiDate(text) || '', window.LineParse.parseLineJob('บูธ HA11 ' + text + ' 10:00 น.').scheduledDate || '']; } finally { window.Date = Real; }
  }, { at, text });
  const cases = [
    [[2026, 11, 30, 9], 'นัด 2/1', '2027-01-02', 'typed on 30 Dec: 2/1 is next month, not last January'],
    [[2026, 11, 31, 20], 'นัดวันที่ 1', '2027-01-01', 'typed on 31 Dec: the 1st is tomorrow'],
    [[2026, 10, 30, 9], 'นัดวันที่ 2', '2026-12-02', 'typed on 30 Nov: the 2nd is next month'],
    [[2026, 11, 31, 20], 'นัดพรุ่งนี้', '2027-01-01', 'tomorrow on New Year\'s Eve'],
    [[2027, 0, 2, 9], 'นัด 31/12', '2026-12-31', 'typed on 2 Jan: 31/12 is two days ago'],
    [[2026, 11, 22, 9], 'นัดวันที่ 24', '2026-12-24', 'same month as before'],
    [[2026, 11, 22, 9], 'นัดวันที่ 21', '2026-12-21', 'yesterday stays yesterday'],
    [[2026, 11, 22, 9], 'นัด 24/12', '2026-12-24', 'same year as before'],
    [[2026, 11, 30, 9], 'นัด 2/1/70', '2027-01-02', 'a year in Thai style'],
    [[2026, 11, 30, 9], 'นัด 2/1/27', '2027-01-02', 'a year in western style'],
    [[2026, 11, 30, 9], 'นัด 2 ม.ค.', '2027-01-02', 'a Thai month followed by the time: 10:00 is not the year 2010'],
    [[2026, 11, 30, 9], 'นัดวันที่ 2 มกราคม 13.30 น.', '2027-01-02', 'the same with 13.30'],
    [[2026, 11, 30, 9], 'นัด 5 ม.ค. 10 โมง', '2027-01-05', 'the same with 10 โมง'],
    [[2026, 11, 30, 9], 'นัด 5 ม.ค. 30 จุด', '2027-01-05', 'an amount after the month is not a year'],
    [[2026, 11, 30, 9], 'นัด 5 ม.ค. 70', '2027-01-05', 'a real year after the month'],
    [[2026, 11, 30, 9], 'นัด 5 ม.ค. 2570', '2027-01-05', 'a real full year after the month'],
    [[2027, 0, 20, 9], 'นัดวันที่ 5 ธ.ค.', '2026-12-05', 'the month that was written counts, not the day alone'],
    [[2027, 0, 2, 9], 'นัด 15/7', '2027-07-15', 'half a year ahead is this year'],
    [[2027, 4, 5, 9], 'นัด 15/2', '2028-02-15', 'an appointment months ago is next year'],
    [[2026, 11, 20, 9], 'นัดวันที่ 15 เดือนหน้า', '2027-01-15', 'next month in words'],
    [[2026, 11, 20, 9], 'นัดวันที่ 25 เดือนหน้า', '2027-01-25', 'next month in words, later day']
  ];
  for (const [at, text, want, why] of cases) { const got = await read(at, text); record(`${why}: "${text}"`, got[0] === want && got[1] === want, JSON.stringify(got)); }
  const plain = await typed([2027, 0, 20, 9], ['ไฟดับวันนี้', 'เสียตั้งแต่วันที่ 10', 'แจ้งไปเมื่อวันที่ 3', 'แจ้งไปเมื่อวันที่ 28', 'เพิ่มปลั๊ก 2 จุด', 'HB2/4 ไฟดับ']);
  record('words that are not an appointment give no date', plain.every(x => x === ''), JSON.stringify(plain));
  const urgent = await P.evaluate(() => { selectNewJobCategory('งานทั่วไป'); autoDetectTextFeatures('ไฟดับตั้งแต่ 1 ม.ค. 69'); return document.getElementById('jobCategory').value; });
  record('"no power since 1 Jan" stays an urgent job, not an appointment', urgent === 'งานเร่งด่วน', urgent);
  const from = await typed([2027, 0, 20, 9], ['ใช้ไฟตั้งแต่วันที่ 25']);
  record('"from the 25th" typed on the 20th is a date ahead', from[0] === '2027-01-25', JSON.stringify(from));
  await P.context().close();
}

async function phoneDetails(browser) {
  const mock = createMock({ indexPath }), now = Date.now();
  const link = 'https://example.com/' + 'averylongpathwithoutanyspaces'.repeat(4);
  mock.db.jobs.set('doing', job('doing', now - 50 * min, { status: 'กำลังทำ', acceptedBy: 'ก๊อฟ', acceptedAt: now - 9 * min, details: 'ดูแบบที่ ' + link }));
  mock.db.jobs.set('wait', job('wait', now - 2 * min));
  mock.db.chat_messages.set('mine', { id: 'mine', data: { ...chat('mine', now - 5 * min).data, sender: 'ก๊อฟ', role: 'Electrical', text: 'ลิงก์ ' + link } });
  mock.db.chat_messages.set('theirs', { id: 'theirs', data: { ...chat('theirs', now - 4 * min).data, text: 'ลิงก์ ' + link } });
  const P = await device(browser, mock, 'details', 'Electrical', 'ก๊อฟ');
  const PIC = 'data:image/svg+xml;utf8,' + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='400' height='300'><rect width='400' height='300' fill='#3A6B58'/></svg>");
  mock.db.jobs.set('closed', job('closed', now - 90 * min, { status: 'งานเสร็จแล้ว', acceptedBy: 'ก๊อฟ', completedBy: 'ก๊อฟ', completedAt: now - 60 * min, closeNote: 'ดู ' + link }));
  mock.db.chat_messages.set('photo', { id: 'photo', data: { ...chat('photo', now - 3 * min).data, sender: 'ก๊อฟ', role: 'Electrical', text: '', image: PIC } });
  await until(P, () => chatMessages.length >= 2 && jobs.length >= 2);
  await P.evaluate(async () => { await fetchJobs(); await fetchChatMessages(); });
  await until(P, () => chatMessages.length === 3 && jobs.length === 3);
  await P.evaluate(() => toggleLineChat(true));
  await P.waitForTimeout(700);
  const c = await P.evaluate(() => {
    const box = document.getElementById('chatMessagesBox'), R = box.getBoundingClientRect();
    const times = [...box.querySelectorAll('span')].filter(s => /^\d\d:\d\d$/.test(s.textContent.trim()));
    return { sideways: box.scrollWidth - box.clientWidth, out: [...box.querySelectorAll('.leading-snug, .leading-snug > div')].filter(b => b.scrollWidth > b.clientWidth + 1 || b.getBoundingClientRect().right > R.right + 1).length,
      times: times.length, tall: times.filter(s => s.getBoundingClientRect().height > 24 || s.getBoundingClientRect().right > R.right + 1).length, mark: getComputedStyle(box.querySelector('.jt-rd-n')).color };
  });
  record('team chat: a long link wraps inside its bubble, the time stays whole next to it', c.sideways <= 0 && c.out === 0 && c.times >= 2 && c.tall === 0, JSON.stringify(c));
  const photos = [];
  for (const w of [320, 360, 390, 430, 1440]) {
    await P.setViewportSize({ width: w, height: 740 });
    await P.waitForTimeout(250);
    photos.push(await P.evaluate(() => {
      const row = [...document.querySelectorAll('#chatMessagesBox .jt-rd-n')].map(b => { b.textContent = 'อ่านแล้ว 5'; return b.closest('.flex.items-end'); }).find(r => r.querySelector('.leading-snug img'));
      const img = row.querySelector('.leading-snug img').getBoundingClientRect(), bub = row.querySelector('.leading-snug').getBoundingClientRect(), face = row.lastElementChild.getBoundingClientRect(), box = document.getElementById('chatMessagesBox');
      return { out: Math.round(Math.max(0, img.right - bub.right)), onFace: Math.round(Math.max(0, img.right - face.left)), sideways: box.scrollWidth - box.clientWidth, w: Math.round(img.width), pad: Math.round(bub.width - img.width) };
    }));
  }
  await P.setViewportSize({ width: 390, height: 844 });
  record('team chat: a photo stays inside its bubble on every width and the bubble hugs it', photos.every(x => x.pad <= 26 && x.out === 0 && x.onFace === 0 && x.sideways <= 0 && x.w >= 110), JSON.stringify(photos));
  const light = (rgb) => { const f = (v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }, [r, g, b] = rgb.match(/\d+/g).map(Number); return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
  record('the read mark next to an own message is bright enough on the dark chat (4.5:1)', (light(c.mark) + .05) / (light('rgb(12, 17, 30)') + .05) >= 4.5, c.mark);
  await P.evaluate(() => { toggleLineChat(false); openCancelJobModal('doing'); });
  await P.waitForTimeout(500);
  const m = await P.evaluate(() => { const l = document.getElementById('cancelJobLabel'), p = l.parentElement; return { text: l.scrollWidth - l.clientWidth, panel: p.scrollWidth - p.clientWidth }; });
  record('cancel popup: a long link wraps', m.text <= 0 && m.panel <= 0, JSON.stringify(m));
  await P.evaluate(() => { closeModal('cancelJobModal'); openSummaryModal(); });
  await P.waitForTimeout(500);
  const s = await P.evaluate(() => {
    const hue = (c) => { const [r, g, b] = c.match(/\d+/g).map(Number); return r > b + 40 ? (g > r - 50 ? 'amber' : 'orange') : b > r + 40 ? 'blue' : 'other ' + c; };
    const tile = [...document.querySelectorAll('#summaryContent .grid > div')].find(d => /ล่าช้า/.test(d.textContent)), tag = (w) => [...document.querySelectorAll('#summaryContent td span')].find(x => x.textContent.trim() === w);
    const cell = tag('กำลังทำ').closest('tr').querySelectorAll('td')[3];
    return { late: hue(getComputedStyle(tile.lastElementChild).color), doing: hue(getComputedStyle(tag('กำลังทำ')).color), wait: hue(getComputedStyle(tag('รอรับใบงาน')).color), cell: Math.round(cell.getBoundingClientRect().width), table: Math.round(cell.closest('table').getBoundingClientRect().width) };
  });
  record('summary popup uses the colours of the job cards: late orange, in progress blue, waiting amber', s.late === 'orange' && s.doing === 'blue' && s.wait === 'amber', JSON.stringify(s));
  record('summary popup: a long link does not stretch the table', s.cell <= 320, s.cell + 'px, table ' + s.table + 'px');
  await P.context().close();
}

(async () => {
  const browser = await chromium.launch();
  await Promise.all([fewJobs(browser), manyRows(browser), dates(browser), phoneDetails(browser)]);
  record('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  const bad = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - bad}/${results.length} passed`);
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
