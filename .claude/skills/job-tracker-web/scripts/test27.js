// Health check of 24 Dec 2026: live channels after a lost signal, the ringing alert over an open photo, time wording.
//   The page queued a "join" for every retry while the signal was gone and sent them all at once when it came back
//   (18 joins in one second after 40 s), which the live server answers with "Too many joins on this socket".
// In-memory Supabase only.
const { chromium } = require('playwright');
const path = require('path');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}
const until = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LIVE = () => isBusSubscribed && isDbSyncSubscribed;
const PIC = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200"><rect width="800" height="1200" fill="#345"/></svg>');

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  async function open(mock, name, viewport = { width: 1280, height: 900 }) {
    const ctx = await browser.newContext({ viewport, hasTouch: viewport.width < 700 });
    await mock.attach(ctx, name);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    await page.goto(mock.APP_ORIGIN + '/');
    await page.fill('#loginName', name);
    await page.selectOption('#loginRole', 'Electrical');
    await page.locator('button.jt-go').first().evaluate((el) => el.click());
    await page.waitForSelector('#appScreen:not(.hidden)');
    await until(page, LIVE);
    return page;
  }
  const drop = (mock) => Promise.all([...mock.sockets].map((s) => s.ws.close({ code: 1011, reason: 'test' }).catch(() => {})));

  // ---- 1) the signal is gone for a while; the phone keeps retrying (each "online" event is one retry) ----
  async function lostSignal() {
    const mock = createMock({ indexPath }), rt = mock.rt;
    const A = await open(mock, 'ช่างหนึ่ง'), B = await open(mock, 'ช่างสอง');
    rt.down = true;
    await drop(mock);
    for (let i = 0; i < 8; i++) { await A.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(700); }
    const beforeBack = await A.evaluate(LIVE);
    rt.joins.length = 0;
    rt.down = false;
    const back = await until(A, LIVE, null, 20000) && await until(B, LIVE, null, 20000);
    await sleep(1500);
    const perSocket = new Map();
    rt.joins.forEach((j) => perSocket.set(j.sock, (perSocket.get(j.sock) || 0) + 1));
    const most = Math.max(...perSocket.values());
    record('signal back after a long gap: live again', !beforeBack && back);
    record('signal back: the old joins are not all sent at once (2 channels, at most one retry)', most <= 4, `joins on one connection: ${[...perSocket.values()].join(', ')}`);
    // still really live: a job sent by B shows on A at once
    await B.evaluate(() => broadcastEvent('job_created', { job: { id: 'live1', jobLabel: 'ใบงานพิมพ์ครั้งที่ 1', jobMode: 'text', booth: 'C08.1', category: 'งานเร่งด่วน', details: 'ทดสอบสด', status: 'รอรับใบงาน', createdBy: 'แอน', createdAt: Date.now(), updatedAt: Date.now(), images: [], closeImages: [], notes: [] } }));
    record('live messages arrive after the reconnect', await until(A, () => jobs.some((j) => j.id === 'live1'), null, 3000));
  }

  // ---- 2) the server refuses joins on this connection: open a new one instead of asking the same one again and again ----
  async function refused() {
    const mock = createMock({ indexPath }), rt = mock.rt;
    const A = await open(mock, 'ช่างสาม');
    // a real connection takes a moment to close; a new one opened too early loses its heartbeat (worker)
    await A.evaluate(() => { const o = WebSocket.prototype.close; WebSocket.prototype.close = function (...a) { setTimeout(() => { o.apply(this, a); Object.defineProperty(this, 'readyState', { value: 3, configurable: true }); }, 300); }; });
    let bad = null;
    rt.onJoin = (sock) => { bad = bad || sock; return sock === bad ? 'SocketJoinRateLimitReached: Too many joins on this socket' : 'ok'; };
    rt.joins.length = 0;
    await drop(mock);
    const t0 = Date.now();
    const back = await until(A, LIVE, null, 30000);
    const secs = Math.round((Date.now() - t0) / 1000);
    const onBad = rt.joins.filter((j) => j.sock === bad).length;
    record('server refuses more joins on this connection: live again through a new connection', back && rt.joins.some((j) => j.sock !== bad), `after ${secs} s`);
    record('the refused connection is left alone', onBad <= 4, `joins on it: ${onBad}`);
    await sleep(3000);
    record('the new connection has its heartbeat', await A.evaluate(() => Boolean(sb.realtime.workerRef)));
    record('stays live, no reconnect loop', await A.evaluate(LIVE) && rt.joins.filter((j) => j.sock !== bad).length <= 4, `joins on the new one: ${rt.joins.filter((j) => j.sock !== bad).length}`);
  }

  // ---- 3) the alert has to be on top of whatever is open, on a phone and on a computer ----
  async function alertOnTop() {
    const mock = createMock({ indexPath });
    for (const [label, vp] of [['phone', { width: 360, height: 740 }], ['computer', { width: 1280, height: 900 }]]) {
      const P = await open(mock, 'ช่าง' + label, vp);
      await P.evaluate((src) => openLightbox(src, 'รูปหน้างาน'), PIC);
      await until(P, () => !document.getElementById('lightboxModal').classList.contains('hidden'));
      await P.evaluate(() => openPersistentAlert('ลูกค้าตามงานด่วน!', 'บูธ C08.1'));
      await sleep(700);
      const top = await P.evaluate(() => {
        const b = [...document.querySelectorAll('#persistentAlertModal button')].pop().getBoundingClientRect();
        return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest('[id$="Modal"]')?.id || 'none';
      });
      record(`${label}: the ringing alert shows above an open photo, its button can be pressed`, top === 'persistentAlertModal', top);
      await P.evaluate(() => acknowledgeAlert());
      await P.context().close();
    }
  }

  // ---- 4) words for time ----
  async function words() {
    const mock = createMock({ indexPath });
    const P = await open(mock, 'ช่างเวลา');
    const w = await P.evaluate(() => { const m = 60000, now = 1e12, t = (s, mins) => formatJobElapsedBadge(s, now - mins * m, now).replace(/\u00a0/g, ' ');
      return { soon: t(true, -199), hour: t(true, -120), late: t(true, 45), lateH: t(true, 1288), age: t(false, 59), ageH: t(false, 60), ageHM: t(false, 135), day: t(false, 26 * 60 + 5) }; });
    record('time until the appointment says นาที, not น. (น. means o\'clock)', w.soon === 'อีก 3 ชม. 19 นาที ถึงเวลานัด' && w.hour === 'อีก 2 ชม. ถึงเวลานัด', JSON.stringify([w.soon, w.hour]));
    const short = await P.evaluate(() => [5, 90, 1288, 3000].map(shortAge).join(' | '));
    record('computer list: short age without "น."', short === '5 นาที | 1 ชม. | 21 ชม. | 2 วัน', short);
    record('late appointments and old jobs count in hours after 60 minutes', w.late === 'เลยเวลานัด 45 นาที' && w.lateH === 'เลยเวลานัด 21 ชม. 28 นาที' && w.age === '59 นาทีที่แล้ว' && w.ageH === '1 ชม. ที่แล้ว' && w.ageHM === '2 ชม. 15 นาทีที่แล้ว' && w.day === '1 วัน 2 ชม. ที่แล้ว', JSON.stringify(w));
  }

  await Promise.all([lostSignal(), refused(), alertOnTop().then(words)]);
  record('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
