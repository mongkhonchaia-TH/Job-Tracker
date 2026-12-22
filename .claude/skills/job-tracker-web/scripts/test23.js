// Installation / pit drawings kept per booth ("มีแบบติดตั้ง"): the button on the job card, the full-screen viewer
// (zoom, save, Back, failed pictures), the 3D hall (paper on the booth, button, list of all booths), reset, bad data.
// Made-up booths and drawings, in-memory Supabase only.
const { chromium } = require('playwright');
const path = require('path');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const webkit = process.env.JT_ENGINE === 'webkit';
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info && !ok ? '  — ' + info : ''}`);
}
const until = (page, fn, arg, timeout = 15000) => page.waitForFunction(fn, arg, { timeout, polling: 100 }).then(() => true, () => false);
const PANE = '.pane:not(.ghost)';
const DAY = 'media/2026-01-02/';

const BOOTHS = [];
'MNPQ'.split('').forEach((z, r) => { for (let i = 0; i < 10; i++) BOOTHS.push({ n: z + String(i + 1).padStart(2, '0'), x: 4 + i * 4, y: 5 + r * 7, w: 3, d: 3, k: 0 }); });
BOOTHS.push({ n: 'R05.1', x: 46, y: 5, w: 3, d: 3, k: 0 }, { n: 'R05.2', x: 49, y: 5, w: 3, d: 3, k: 0 }, { n: 'MAIN STAGE', x: 20, y: 36, w: 14, d: 7, k: 1 });
const PLAN = { id: 'plan_t23', name: 'งานทดสอบแบบ', ev: { v: 1, w: 54, h: 42, booths: BOOTHS, grid: null, dots: [], off: [] }, recheck: {} };
const one = (file, w = 900, h = 1200) => [DAY + file, w, h];
const FILES = {
  id: 'files_1', names: BOOTHS.map(b => b.n),
  files: {
    M01: [{ k: 'install', t: 'แบบติดตั้ง', p: [one('a1.jpg'), one('a2.jpg', 1200, 700)] }],
    N02: [{ k: 'pit', t: 'แบบหลุมไฟ', note: 'ใช้หลุม <b>7B</b>', p: [one('b1.jpg')] }],
    M02: [{ k: 'install', t: 'แบบติดตั้ง', p: [one('c1.jpg')] }, { k: 'pit', t: 'แบบหลุมไฟ', p: [one('c2.jpg')] }],
    M03: [{ k: 'install', t: 'แบบติดตั้ง', p: [one('d1.jpg')] }],
    'R05.1': [{ k: 'install', t: 'แบบติดตั้ง', p: [one('e1.jpg')] }],
    'R05.2': [{ k: 'install', t: 'แบบติดตั้ง', p: [one('e2.jpg')] }],
    Q04: [{ k: 'install', t: 'แบบติดตั้ง', p: [one('f1.jpg')] }],
    P07: [{ k: 'install', t: 'แบบติดตั้ง', p: [one('g1.jpg')] }],
    'MAIN STAGE': [{ k: 'pit', t: 'แบบเวที', p: [one('h1.jpg')] }],
    // rows that must be ignored: another site, a path that climbs out, no size, empty
    M04: [{ k: 'install', t: 'x', p: [['https://evil.example/x.png', 10, 10]] }], M05: [{ k: 'install', t: 'x', p: [[DAY + '../../x.png', 10, 10]] }], M06: [{ k: 'install', t: 'x', p: [[DAY + 'x.png', 0, 10]] }], M07: [], M08: 'x'
  }
};
const GOOD = 9;

function seed(mock) {
  const now = Date.now(), min = 60000;
  [
    { id: 'j1', booth: 'M1', det: 'ปลั๊กไม่มีไฟ', ago: 5 },
    { id: 'j2', booth: 'N02', st: 'กำลังทำ', det: 'ย้ายตู้ไฟ', ago: 12, acc: 'ช่างหนุ่ม' },
    { id: 'j3', booth: 'M02, M03', det: 'เพิ่มไฟสองบูธ', ago: 20 },
    { id: 'j4', booth: 'R5', det: 'ติดสปอตไลท์', ago: 9 },
    { id: 'j5', booth: 'ZZ9', det: 'ขอปลั๊กเพิ่ม', ago: 8 },
    { id: 'j6', booth: 'P07', st: 'ยกเลิกใบงาน', det: 'ลูกค้ายกเลิกแล้ว', ago: 60 },
    { id: 'j7', booth: '', det: 'บูธ Q04 ไฟกะพริบ', ago: 3 },
    { id: 'j8', booth: 'M04', det: 'บูธที่ข้อมูลแบบเสีย', ago: 4 }
  ].forEach((r, i) => {
    const createdAt = now - r.ago * min;
    const data = { seqNumber: i + 1, jobLabel: `ใบงานที่ ${i + 1}`, jobMode: 'text', booth: r.booth, category: 'งานทั่วไป', details: r.det, scheduledDate: '', scheduledTime: '',
      status: r.st || 'รอรับใบงาน', createdBy: 'มายด์', createdByRole: 'กลุ่ม Counter', createdAt, updatedAt: createdAt + min, images: [], closeImages: [], followUpCount: 0, notes: [] };
    if (r.acc) { data.acceptedBy = r.acc; data.acceptedAt = createdAt + 2 * min; }
    if (r.st === 'ยกเลิกใบงาน') { data.cancelledBy = 'มายด์'; data.cancelledAt = createdAt + 5 * min; }
    mock.db.jobs.set(r.id, { id: r.id, data, created_at: new Date(createdAt).toISOString() });
  });
}

(async () => {
  const mock = createMock({ indexPath }); seed(mock);
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' }, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  { const p = await browser.newPage({ viewport: { width: 900, height: 1200 } }); // made-up drawings
    const shot = async (f, w, h) => { await p.setViewportSize({ width: w, height: h }); await p.setContent(`<body style="margin:0;font:60px sans-serif"><div style="border:8px solid #c00;box-sizing:border-box;width:${w}px;height:${h}px;padding:40px">${f}</div>`); mock.storage.set(DAY + f, { body: await p.screenshot({ type: 'jpeg', quality: 60 }), contentType: 'image/jpeg', createdAt: Date.now() }); };
    for (const l of Object.values(FILES.files)) if (Array.isArray(l)) for (const d of l) for (const q of d.p) if (/\/[a-h]\d\.jpg$/.test(q[0])) await shot(q[0].slice(DAY.length), q[1], q[2]);
    await p.close(); }
  mock.db.event_plans.set('plan', { id: 'plan', data: PLAN, created_at: 1 });
  const errors = [];
  async function open(tag, name, role, phone, cards = 8) {
    const ctx = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: true, ...(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1360, height: 800 } }) });
    await mock.attach(ctx, tag); const page = await ctx.newPage(); page.asked = []; page.on('request', r => page.asked.push(r.url())); page.setDefaultTimeout(15000);
    page.on('pageerror', e => errors.push(`${tag}: ${e.message}`)); await page.goto(mock.APP_ORIGIN + '/'); await login(page, name, role, cards); return page;
  }
  async function login(page, name, role, cards) {
    await page.fill('#loginName', name); await page.selectOption('#loginRole', role); await page.locator('button.jt-go').first().evaluate(el => el.click()); await page.waitForSelector('#appScreen:not(.hidden)');
    await until(page, n => document.querySelectorAll('#jobsList > [data-job-card]').length >= n, cards); await page.evaluate(() => { const m = document.getElementById('persistentAlertModal'); if (!m.classList.contains('hidden')) m.classList.add('hidden'); });
  }
  const label = (page, id) => page.evaluate(id => { const b = document.querySelector(`#jobsList [data-job-card="${id}"] [data-draw]`); return b ? b.textContent.replace(/\s+/g, ' ').trim() : ''; }, id); // textContent: cards off screen have no innerText
  const tapDraw = (page, id) => page.evaluate(id => document.querySelector(`#jobsList [data-job-card="${id}"] [data-draw]`).click(), id);
  const on = page => page.evaluate(() => { const v = document.getElementById('drawView'); return !!v && !v.hidden; });
  const loaded = (page, n) => until(page, n => { const l = [...document.querySelectorAll('#drawView .dv-p img')].filter(i => i.complete && i.naturalWidth > 100); return l.length >= n; }, n);
  const text = page => page.evaluate(() => document.getElementById('drawView').innerText);
  const imgAsked = page => page.asked.filter(u => /\/media\/2026-01-02\//.test(u));
  const hall = async page => { await page.locator('#btnHall3d').evaluate(b => b.click()); const el = await page.waitForSelector('#hallView iframe', { state: 'attached' }), f = await el.contentFrame(); await f.waitForSelector('body.ready', { timeout: 30000 }); await until(page, () => !document.getElementById('hallLoading').offsetParent, null, 3000); return f; };
  const tapJob = (f, id) => f.evaluate(([P, id]) => { const r = [...document.querySelectorAll(`${P} [data-j="${id}"]`)].find(e => e.offsetParent); if (r) r.click(); return !!r; }, [PANE, id]);

  // ---------- no drawings yet ----------
  const A = await open('A', 'ปอน', 'กลุ่ม Counter', true); await A.waitForTimeout(800);
  record('no drawings for this event: nothing on the cards, nothing extra downloaded', !await A.$('[data-draw]') && !A.asked.some(u => /\/hall\//.test(u)));

  // ---------- the list arrives ----------
  mock.db.event_plans.set('files', { id: 'files', data: FILES, created_at: 2 });
  await A.evaluate(() => handleAppResume(false));
  record('drawings added while the app is open show up after coming back to it', await until(A, () => !!document.querySelector('[data-job-card="j1"] [data-draw]')));
  const l1 = await label(A, 'j1');
  record('job card says the booth has an installation drawing, which booth and how many sheets', /มีแบบติดตั้ง/.test(l1) && /M01/.test(l1) && /2 แผ่น/.test(l1), l1);
  const l2 = await label(A, 'j2'); record('a booth with only a pit drawing says so', /มีแบบหลุมไฟ/.test(l2) && !/ติดตั้ง/.test(l2) && /N02/.test(l2), l2);
  const l3 = await label(A, 'j3'); record('a job for two booths names both', /M02/.test(l3) && /M03/.test(l3) && /3 แผ่น/.test(l3), l3);
  const l4 = await label(A, 'j4'); record('an unclear booth number is marked to be checked first', /เช็กเลขบูธ/.test(l4) && /R05\.1/.test(l4) && await A.evaluate(() => document.querySelector('[data-job-card="j4"] [data-draw]').classList.contains('is-guess')), l4);
  const l7 = await label(A, 'j7'); record('a booth read from the details is also only a guess', /เช็กเลขบูธ/.test(l7) && /Q04/.test(l7), l7);
  record('no button: unknown booth, cancelled job, broken or foreign file links', !await label(A, 'j5') && !await label(A, 'j6') && !await label(A, 'j8'), JSON.stringify([await label(A, 'j5'), await label(A, 'j6'), await label(A, 'j8')]));
  record('no picture is downloaded until a drawing is opened', !imgAsked(A).length);
  const whole = () => mock.stats.rest.filter(r => r.label === 'A' && r.path === 'event_plans' && !/data-%3E%3E|data->>/.test(r.query)).length, w0 = whole();
  await A.evaluate(() => handleAppResume(false)); await A.waitForTimeout(700); await A.evaluate(() => handleAppResume(false)); await A.waitForTimeout(700);
  record('the list is downloaded once, later only its number is asked', w0 === 1 && whole() === 1, `${w0} ${whole()}`);
  record('the button fits the phone', await A.evaluate(() => [...document.querySelectorAll('[data-draw]')].every(b => { b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.height >= 44 && b.scrollWidth <= b.clientWidth + 1; })));

  // ---------- the viewer ----------
  await A.evaluate(() => document.querySelector('[data-job-card="j1"]').scrollIntoView({ block: 'center', behavior: 'instant' })); await A.waitForTimeout(500); const y0 = await A.evaluate(() => scrollY);
  await tapDraw(A, 'j1'); record('tapping opens the drawing', await on(A) && await loaded(A, 1), await A.evaluate(() => document.getElementById('drawView') && document.getElementById('drawView').innerText));
  let t = await text(A); record('the viewer names the booth and the sheets', /M01/.test(t) && /แบบติดตั้ง/.test(t) && await A.evaluate(() => document.querySelectorAll('#drawView .dv-p').length === 2), t);
  await A.waitForTimeout(400);
  const fit = await A.evaluate(() => { const v = document.getElementById('drawView').getBoundingClientRect(), im = document.querySelector('#drawView .dv-p').getBoundingClientRect(), x = document.getElementById('dvClose').getBoundingClientRect(), e = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2); return { full: v.width === innerWidth && v.height >= innerHeight - 1, im: im.left >= 0 && im.right <= innerWidth + 1 && im.width > innerWidth * .85, ratio: Math.abs(im.width / im.height - .75) < .02, x: x.width >= 44 && x.height >= 44 && !!e.closest('#dvClose'), inert: document.getElementById('appScreen').inert }; });
  record('full screen, the sheet fills the width in its own shape, close button free, page behind out of reach', Object.values(fit).every(Boolean), JSON.stringify(fit));
  const width = () => A.evaluate(() => document.querySelector('#drawView .dv-p').getBoundingClientRect().width), wd = await width();
  await A.click('#dvIn'); await A.waitForTimeout(350); const wd2 = await width(); await A.click('#dvOut'); await A.waitForTimeout(350);
  record('plus and minus zoom', wd2 > wd * 1.3 && Math.abs(await width() - wd) < 2, `${wd} ${wd2} ${await width()}`);
  // the spot that was double-tapped stays under the finger
  const spot = (x, y) => A.evaluate(([x, y]) => { const r = document.querySelector('#drawView .dv-p').getBoundingClientRect(); return [(x - r.left) / r.width, (y - r.top) / r.height]; }, [x, y]);
  const s0 = await spot(280, 420); await A.touchscreen.tap(280, 420); await A.waitForTimeout(90); await A.touchscreen.tap(280, 420); await A.waitForTimeout(450); const s1 = await spot(280, 420), wd3 = await width();
  record('double tap zooms in on that spot', wd3 > wd * 1.8 && Math.abs(s0[0] - s1[0]) < .03 && Math.abs(s0[1] - s1[1]) < .03, JSON.stringify([wd3 / wd, s0, s1]));
  record('zoomed in: the drawing scrolls sideways, the page itself does not', await A.evaluate(() => { const s = document.getElementById('dvScroll'); s.scrollLeft = 0; s.scrollLeft = 9999; return s.scrollLeft > 100 && document.documentElement.scrollWidth <= innerWidth + 1; }));
  await A.touchscreen.tap(200, 420); await A.waitForTimeout(90); await A.touchscreen.tap(200, 420); await A.waitForTimeout(450); record('double tap again goes back to the full sheet', Math.abs(await width() - wd) < 2, String(await width()));
  if (!webkit) {
    const c = await A.context().newCDPSession(A), pt = (x1, x2, y) => [{ x: x1, y, id: 0 }, { x: x2, y, id: 1 }], p0 = await spot(195, 400);
    await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(165, 225, 400) }); for (let i = 1; i <= 8; i++) { await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(165 - i * 9, 225 + i * 9, 400) }); await A.waitForTimeout(16); }
    const mid = await width(); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await A.waitForTimeout(350); const p1 = await spot(195, 400), wd4 = await width();
    record('two fingers zoom, follow the fingers and stay sharp after letting go', mid > wd * 2 && Math.abs(wd4 - mid) < mid * .06 && Math.abs(p0[0] - p1[0]) < .04 && Math.abs(p0[1] - p1[1]) < .04 && await A.evaluate(() => getComputedStyle(document.getElementById('dvCol')).transform === 'none'), JSON.stringify([wd, mid, wd4, p0, p1]));
    record('the phone page itself was not zoomed', await A.evaluate(() => !window.visualViewport || Math.abs(visualViewport.scale - 1) < .01));
    await A.evaluate(() => { for (let i = 0; i < 8; i++) document.getElementById('dvOut').click(); }); await A.waitForTimeout(300);
  }
  { const [dl] = await Promise.all([A.waitForEvent('download', { timeout: 8000 }).catch(() => null), A.evaluate(() => document.querySelector('#drawView [data-save]').click())]); record('a sheet can be saved, with the booth in its file name', dl && /M01/.test(dl.suggestedFilename()) && /\.jpg$/.test(dl.suggestedFilename()), dl && dl.suggestedFilename()); }
  await A.evaluate(() => openPersistentAlert('ทดสอบเตือน', 'ข้อความ'));
  record('a job alert still comes up on top', await A.evaluate(() => { const b = document.querySelector('#persistentAlertModal button'), r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); const ok = b.contains(e); document.getElementById('persistentAlertModal').classList.add('hidden'); return ok; }));
  await A.goBack(); await A.waitForTimeout(300);
  record('the phone Back button closes the drawing and stays in the app', !await on(A) && await A.evaluate(() => !document.getElementById('appScreen').classList.contains('hidden') && !document.getElementById('appScreen').inert));
  record('back at the same place in the list', Math.abs(await A.evaluate(() => scrollY) - y0) < 4, `${y0} ${await A.evaluate(() => scrollY)}`);
  const h0 = await A.evaluate(() => history.length); await tapDraw(A, 'j1'); await A.click('#dvClose'); await A.waitForTimeout(300);
  record('closing with the button leaves no extra step behind', !await on(A) && await A.evaluate(() => !(history.state && history.state.jtHall)) && await A.evaluate(() => history.length) <= h0 + 1);
  await tapDraw(A, 'j1'); await A.click('#dvClose'); await tapDraw(A, 'j2'); await A.waitForTimeout(500);
  record('closed and opened again at once: stays open', await on(A)); t = await text(A);
  record('the note of a drawing is shown as text', /ใช้หลุม <b>7B<\/b>/.test(t), t); await A.goBack(); await A.waitForTimeout(300); record('... and Back still closes it', !await on(A));

  // ---------- several booths, a guess ----------
  await tapDraw(A, 'j3'); await loaded(A, 1); const chips = await A.evaluate(() => [...document.querySelectorAll('#drawView [data-dv-b]')].map(b => b.textContent + b.getAttribute('aria-pressed')));
  record('two booths: a switch between them', chips.join() === 'M02true,M03false' && /แบบหลุมไฟ/.test(await text(A)), chips.join());
  await A.click('#drawView [data-dv-b="M03"]'); record('switching shows the other booth', await until(A, () => document.querySelectorAll('#drawView .dv-p').length === 1 && document.querySelector('#drawView .dv-p img').src.includes('d1.jpg'))); await A.click('#dvClose'); await A.waitForTimeout(250);
  await tapDraw(A, 'j4'); record('a guessed booth is repeated as a warning in the viewer', /เช็กเลขบูธ/.test(await text(A)) && /R5/.test(await text(A)), await text(A)); await A.click('#dvClose'); await A.waitForTimeout(250);

  // ---------- picture that does not load ----------
  const keep = mock.storage.get(DAY + 'b1.jpg'); mock.storage.delete(DAY + 'b1.jpg'); const B = await open('B', 'ช่างบี', 'Electrical', false);
  await until(B, () => !!document.querySelector('[data-job-card="j2"] [data-draw]')); await tapDraw(B, 'j2');
  record('a picture that cannot be loaded says so', await until(B, () => /โหลดแบบไม่ได้/.test(document.getElementById('drawView').innerText)), await text(B));
  mock.storage.set(DAY + 'b1.jpg', keep); await B.click('#drawView [data-retry]'); record('... and can be tried again', await loaded(B, 1));
  await B.keyboard.press('Escape'); await B.waitForTimeout(300); record('computer: Escape closes the drawing', !await on(B));
  await tapDraw(B, 'j1'); await loaded(B, 1); const bf = await B.evaluate(() => { const r = document.querySelector('#drawView .dv-p').getBoundingClientRect(); return [r.width, r.height, innerHeight]; });
  record('computer: a whole portrait sheet fits on the screen', bf[1] <= bf[2] && bf[1] > bf[2] * .6, bf.join()); await B.mouse.move(680, 400); await B.keyboard.down('Control'); await B.mouse.wheel(0, -300); await B.keyboard.up('Control'); await B.waitForTimeout(350);
  record('computer: Ctrl + wheel zooms the drawing', await B.evaluate(w => document.querySelector('#drawView .dv-p').getBoundingClientRect().width > w * 1.15, bf[0])); await B.keyboard.press('Escape'); await B.waitForTimeout(300);

  { await B.setViewportSize({ width: 1280, height: 560 }); await B.evaluate(() => focusJobCard('j4')); await B.waitForTimeout(600); // a long guess on a short window with a long chat
    const q = await B.evaluate(() => { const c = document.querySelector('[data-job-card="j4"]'), b = c.querySelector('[data-draw]'), s = b.querySelector('small'); s.textContent = 'เช็กเลขบูธก่อน น่าจะเป็นบูธ R05.1, R05.2 และอีก 7 บูธ '.repeat(3); const f = document.createElement('div'); f.style.cssText = 'height:900px;flex:0 1 auto'; b.after(f); const r = b.getBoundingClientRect(), t = b.querySelector('span').getBoundingClientRect(); f.remove(); return [Math.round(t.top - r.top), Math.round(r.bottom - t.bottom)]; });
    record('computer: a long text on the button is not squashed', Math.min(...q) >= 6, q.join()); await B.setViewportSize({ width: 1360, height: 800 }); }

  // ---------- opened again without internet ----------
  mock.setPlansAvailable(false); await A.reload(); await A.waitForSelector('#loginName', { state: 'attached' }); if (await A.evaluate(() => document.getElementById('appScreen').classList.contains('hidden'))) await login(A, 'ปอน', 'กลุ่ม Counter', 8);
  record('the list is remembered on the device', await until(A, () => !!document.querySelector('[data-job-card="j1"] [data-draw]'))); mock.setPlansAvailable(true);

  // ---------- 3D hall ----------
  const a = await hall(A); record('hall: a paper on every booth that has a drawing', await until(a, n => H && H.papers === n, GOOD, 5000), String(await a.evaluate(() => H && H.papers)));
  record('hall: says how many booths have drawings', await until(a, P => /มีแบบ\s*9 บูธ/.test(document.querySelector(P).innerText), PANE, 4000), await a.evaluate(P => document.querySelector(P).innerText.slice(0, 200), PANE));
  record('hall: jobs with a drawing are marked in the list', await a.evaluate(P => { const has = id => !!document.querySelector(`${P} [data-j="${id}"] .pap`); return has('j1') && has('j2') && !has('j5') && !has('j8'); }, PANE));
  await tapJob(a, 'j1'); await A.waitForTimeout(400); await a.evaluate(P => document.querySelector(`${P} [data-a=draw]`).click(), PANE);
  record('hall: the job has a button that opens the drawing over the hall', await on(A) && await loaded(A, 1) && /M01/.test(await text(A))); const z = await A.evaluate(() => { const r = document.getElementById('dvClose').getBoundingClientRect(); return !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2).closest('#drawView'); }); record('hall: the drawing lies on top', z);
  await A.goBack(); await A.waitForTimeout(400); record('hall: Back closes only the drawing', !await on(A) && await A.evaluate(() => !document.getElementById('hallView').hidden && !document.getElementById('hallView').inert) && await a.evaluate(() => cur === 'j1'));
  await A.goBack(); await A.waitForTimeout(400); record('hall: the next Back closes the job', await a.evaluate(() => cur === null) && await A.evaluate(() => !document.getElementById('hallView').hidden));
  await a.evaluate(() => { document.body.dispatchEvent(new MouseEvent('click', { bubbles: true })); PITS.P07 = { p: '7B', by: 'ช่างหนุ่ม', t: 1 }; pick('P07'); }); await A.waitForTimeout(300); const pitSaid = await A.evaluate(() => document.getElementById('dvSub').textContent); record('hall: and still tells its pit', /แบบติดตั้ง 1 แผ่น · หลุม 7B/.test(pitSaid), pitSaid); record('hall: tapping a booth without a job opens its drawing', await on(A) && /P07/.test(await text(A))); await A.click('#dvClose'); await A.waitForTimeout(300);
  record('hall: closing it by the button keeps the hall and its Back steps', await A.evaluate(() => !document.getElementById('hallView').hidden && history.state && history.state.jtHall > 0));
  await a.evaluate(() => pick('M09')); await A.waitForTimeout(200); record('hall: a booth with neither says there is no job', !await on(A) && await a.evaluate(() => /ไม่มีใบงาน/.test(document.getElementById('toast').textContent)));
  await a.evaluate(P => document.querySelector(`${P} [data-a=draws]`).click(), PANE); await A.waitForTimeout(300);
  const all = await A.evaluate(() => [...document.querySelectorAll('#drawView [data-dv-i]')].map(b => b.dataset.dvI)); record('hall: list of all booths with drawings, common areas too', all.length === GOOD && all.includes('MAIN STAGE') && all.includes('Q04') && !all.includes('M04'), all.join());
  await A.click('#drawView [data-dv-i="Q04"]'); record('hall: choosing one shows it', await loaded(A, 1) && /Q04/.test(await text(A)));
  await A.goBack(); await A.waitForTimeout(300); record('hall: Back returns to the list first', await on(A) && await A.evaluate(() => document.querySelectorAll('#drawView [data-dv-i]').length > 0)); await A.click('#drawView [data-dv-i="MAIN STAGE"]'); await loaded(A, 1);
  record('common areas are not called a booth', !/บูธ MAIN STAGE/.test(await text(A))); await A.goBack(); await A.waitForTimeout(300); await A.goBack(); await A.waitForTimeout(300); record('hall: then the list closes, the hall stays', !await on(A) && await A.evaluate(() => !document.getElementById('hallView').hidden));
  { const f2 = JSON.parse(JSON.stringify(FILES)); f2.id = 'files_2'; delete f2.files.P07; f2.files.N09 = [{ k: 'install', t: 'แบบติดตั้ง', p: [one('g1.jpg')] }, { k: 'install', t: 'แบบใหม่', p: [one('f1.jpg')] }]; f2.files.N10 = f2.files.N09; mock.db.event_plans.set('files', { id: 'files', data: f2, created_at: 3 });
    await A.evaluate(() => handleAppResume(false)); record('hall: papers follow when the list changes', await until(a, n => H && H.papers === n, GOOD + 1, 6000), String(await a.evaluate(() => H.papers))); }
  { const bar = P => document.querySelector(`${P} [data-a=draws] small`)?.textContent, both = await a.evaluate(bar, PANE);
    await A.evaluate(d => useDraws(d), { id: 'files_i', names: FILES.names, files: { M01: FILES.files.M01, P07: FILES.files.M01 } });
    const only = await until(a, P => document.querySelector(`${P} [data-a=draws] small`)?.textContent === 'แบบติดตั้ง', PANE, 6000);
    record('hall: the bar names only the kinds there are', both === 'แบบติดตั้งและหลุมไฟ' && only, both + ' / ' + await a.evaluate(bar, PANE));
    await until(A, () => !!draws.find); const shared = await A.evaluate(() => jobDrawHtml({ id: 'x', booth: 'M01, P07', details: '' })); record('card: booths that share a drawing count its sheets once', / 2 แผ่น</.test(shared), shared.slice(-80));
    const late = await A.evaluate(async (d) => { const real = sb.from.bind(sb); sb.from = (t) => t !== 'event_plans' ? real(t) : { select: (c) => ({ eq: () => ({ maybeSingle: () => new Promise((r) => setTimeout(() => r({ data: c === 'data' ? { data: d } : { fid: 'files_late' }, error: null }), c === 'data' ? 400 : 10)) }) }) }; try { const p = loadDraws(); await new Promise((r) => setTimeout(r, 150)); useDraws(null); await p; return [draws.list.size, Date.now() - draws.askedAt > DRAW_EVERY_MS]; } finally { sb.from = real; } }, FILES); record('a list that arrives after a reset is dropped', late[0] === 0, late.join()); record('... and the next check asks again instead of waiting 10 minutes', late[1], late.join());
    await A.evaluate(() => handleAppResume(false)); await until(a, n => H.papers === n, GOOD + 1, 6000); }
  { const say = await A.evaluate(() => { const at = (booth, details) => (/<small>(.*?)<\/small>/.exec(jobDrawHtml({ id: 'x', booth, details })) || [])[1]; return [at('', 'MAIN STAGE ไฟดับ'), at('R5', '')]; });
    record('card: a guessed name is not glued to the word before it', /น่าจะเป็น MAIN STAGE ·/.test(say[0]) && /น่าจะเป็นบูธ R05\.1/.test(say[1]), JSON.stringify(say)); }

  // ---------- notification, visitor, logout ----------
  await a.evaluate(P => document.querySelector(`${P} [data-a=draws]`).click(), PANE); await A.waitForTimeout(200); await A.evaluate(() => openFromNotification({ jobId: 'j2' })); await A.waitForTimeout(500);
  record('a tapped notification closes the drawing and the hall', !await on(A) && await A.evaluate(() => document.getElementById('hallView').hidden && !document.getElementById('appScreen').inert && !(history.state && history.state.jtHall)));
  const V = await open('V', 'แขก', 'ผู้เยี่ยมชม', true); await until(V, () => !!document.querySelector('[data-job-card="j1"] [data-draw]')); await tapDraw(V, 'j1'); record('visitors can look too', await on(V)); await V.evaluate(() => handleLogout()); await V.waitForTimeout(300); record('logging out closes the drawing', !await on(V) && await V.evaluate(() => !(history.state && history.state.jtHall)));

  // ---------- reset ----------
  await tapDraw(B, 'j1'); const C = await open('C', 'มายด์', 'กลุ่ม Counter', false); C.on('dialog', d => d.accept());
  await C.evaluate(() => { openResetModal(); document.getElementById('resetPinInput').value = '9999'; executeResetJobs('none'); });
  record('reset closes open drawings on the other devices', await until(B, () => document.getElementById('drawView').hidden, null, 20000)); record('reset clears the list on the devices', await until(C, () => !localStorage.getItem('jt_booth_files')) && await until(B, () => !localStorage.getItem('jt_booth_files')) && mock.db.event_plans.size === 0);
  mock.db.jobs.clear(); seed(mock); await B.evaluate(() => handleAppResume(true)); await until(B, () => document.querySelectorAll('#jobsList > [data-job-card]').length >= 3); await B.waitForTimeout(600); record('new jobs after the reset have no old drawings', !await B.$('[data-draw]'));

  // ---------- database without the table ----------
  mock.setPlansAvailable(false); const D = await open('D', 'มายด์', 'กลุ่ม Counter', false); await D.waitForTimeout(500); record('database without the table: the page works as before', !await D.$('[data-draw]') && await D.evaluate(() => document.querySelectorAll('#jobsList > [data-job-card]').length >= 8));

  record('no page errors', !errors.length, errors.slice(0, 4).join(' | '));
  const ok = results.filter(r => r.ok).length; console.log(`${ok}/${results.length} passed`); await browser.close(); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.log('FAIL  stopped: ' + e.message.slice(0, 600)); console.log(`${results.filter(r => r.ok).length}/${results.length + 1} passed`); process.exit(1); });
