// Header booth plan waits for the job list: the moving picture on the header must not start until the first
// load of job cards is on screen (on a slow phone it used to slow the first load by about 2 seconds).
// It still starts afterwards, and a logout before it starts leaves it stopped. In-memory Supabase only.
// The current light header hides the picture, so the timing checks show it on purpose; a last check makes sure a
// hidden picture is never started at all (no drawing nobody sees).
const { chromium } = require('playwright');
const path = require('path');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}
const SEED = 120;

(async () => {
  const mock = createMock({ indexPath });
  const base = Date.now() - SEED * 60000;
  for (let i = 0; i < SEED; i++) {
    const id = `job_${base + i * 60000}_${i}`;
    const data = {
      seqNumber: i + 1, jobLabel: `ใบงานพิมพ์ครั้งที่ ${i + 1}`, jobMode: 'text', booth: 'A' + (i % 40), category: 'งานทั่วไป',
      details: 'ปลั๊กไฟไม่ติด ' + i, scheduledDate: '', scheduledTime: '', status: ['รอรับใบงาน', 'กำลังทำ', 'งานเสร็จแล้ว'][i % 3],
      createdBy: 'ปอน', createdByRole: 'กลุ่ม Counter', createdAt: base + i * 60000, updatedAt: base + i * 60000,
      images: [], closeImages: [], notes: [], followUpCount: 0, acceptedBy: i % 3 ? 'ก๊อฟ' : ''
    };
    mock.db.jobs.set(id, { id, data, created_at: new Date(data.createdAt).toISOString() });
  }

  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await mock.attach(ctx, 'A');
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  // every frame: note when the header picture was first created and when all cards were first on screen
  await page.addInitScript((n) => {
    window.__heroAt = 0; window.__cardsAt = 0;
    const tick = () => {
      let hero = null;
      try { hero = heroGlobeCtl; } catch (e) {}
      const now = performance.now();
      if (hero && !window.__heroAt) window.__heroAt = now;
      if (!window.__cardsAt && document.querySelectorAll('#jobsList > [data-job-card]').length >= n) window.__cardsAt = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, SEED);
  await page.goto(mock.APP_ORIGIN + '/');
  const SHOW_HERO = '.jt-hero #heroGlobe { display: block !important; }';
  await page.addStyleTag({ content: SHOW_HERO });
  const heroDrawn = () => {
    const c = document.getElementById('heroGlobe');
    if (!c || !c.width || !c.height) return false;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    for (let i = 3; i < d.length; i += 4 * 37) if (d[i] > 0) return true;
    return false;
  };

  // 1) logout right after login (before the list has loaded): the header picture never starts
  await page.fill('#loginName', 'ปอน');
  await page.selectOption('#loginRole', 'กลุ่ม Counter');
  await page.evaluate(() => { document.querySelector('button.jt-go').click(); handleLogout(); });
  await page.waitForTimeout(14000);
  const afterLogout = await page.evaluate(() => { let h = null; try { h = heroGlobeCtl; } catch (e) {} return { hero: !!h, user: !!currentUser }; });
  record('logout before the list loads: header picture never starts', !afterLogout.hero && !afterLogout.user, JSON.stringify(afterLogout));

  // 2) log in for real: header picture starts only once every card is on screen
  await page.evaluate(() => { window.__heroAt = 0; window.__cardsAt = 0; });
  // after the logout the page shows "welcome back"; tap "ไม่ใช่ฉัน" to type the name again
  if (await page.locator('#loginSwitchBtn').isVisible()) await page.locator('#loginSwitchBtn').click();
  await page.fill('#loginName', 'ปอน');
  await page.selectOption('#loginRole', 'กลุ่ม Counter');
  await page.locator('button.jt-go').first().evaluate(el => el.click());
  await page.waitForSelector('#appScreen:not(.hidden)');
  await page.waitForFunction(() => window.__cardsAt > 0, null, { timeout: 60000 });
  await page.waitForFunction(() => window.__heroAt > 0, null, { timeout: 20000 }).catch(() => {});
  const t = await page.evaluate(() => ({ hero: window.__heroAt, cards: window.__cardsAt }));
  record('header picture waits until all cards are on screen', t.hero > 0 && t.hero >= t.cards,
    `cards at ${Math.round(t.cards)} ms, picture at ${Math.round(t.hero)} ms`);
  record('header picture starts soon after the cards', t.hero > 0 && t.hero - t.cards < 6000, `${Math.round(t.hero - t.cards)} ms after`);
  const drawn = await page.waitForFunction(heroDrawn, null, { timeout: 10000 }).then(() => true, () => false);
  record('header picture is drawn', drawn);

  // 3) the normal light header (picture hidden): the picture is never started
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await mock.attach(ctx2, 'B');
  const p2 = await ctx2.newPage();
  p2.on('pageerror', e => errors.push(e.message));
  await p2.goto(mock.APP_ORIGIN + '/');
  await p2.fill('#loginName', 'ก๊อฟ');
  await p2.selectOption('#loginRole', 'Electrical');
  await p2.locator('button.jt-go').first().evaluate(el => el.click());
  await p2.waitForFunction((n) => document.querySelectorAll('#jobsList > [data-job-card]').length >= n, SEED, { timeout: 60000 });
  await p2.waitForTimeout(6000);
  const hidden = await p2.evaluate(() => { let h = null; try { h = heroGlobeCtl; } catch (e) {} return { started: !!h, shown: !!document.getElementById('heroGlobe').getClientRects().length }; });
  record('hidden header picture is never started', !hidden.started && !hidden.shown, JSON.stringify(hidden));
  await ctx2.close();

  record('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const passed = results.filter(r => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
