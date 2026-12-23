// The made-up event used by the guide's pictures and videos: jobs, chat, a small hall plan and booth drawings.
// Everything lives in the tests' in-memory Supabase. Nothing here is real and nothing touches the real project.
const ROOT = require('path').resolve(__dirname, '../..');
const S = ROOT + '/.claude/skills/job-tracker-web/scripts/';
const { chromium } = require('playwright');
const crypto = require('crypto');
const { createMock } = require(S + 'mock');

const indexPath = ROOT + '/index.html', TZ = 'Asia/Bangkok', M = 60000;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const hhmm = (t) => new Date(t).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
const ymd = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: TZ });
const avatar = (letter, bg) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' fill='${bg}'/><text x='50' y='67' font-size='50' font-weight='700' text-anchor='middle' fill='#fff' font-family='Loma, sans-serif'>${letter}</text></svg>`);
const AV = { nun: avatar('น', '#E0569B'), ton: avatar('ต', '#2F6FE4'), boy: avatar('บ', '#16A34A') };
const NAME = { nun: 'นุ่น', ton: 'ต้น', boy: 'บอย' }, ROLE = { nun: 'กลุ่ม Counter', ton: 'Electrical', boy: 'Electrical' };
const GL = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const launch = (...more) => chromium.launch({ args: [...GL, ...more], env: { ...process.env, LANG: 'th_TH.UTF-8', LANGUAGE: 'th' } });

// sample site photos and booth drawings (drawn here, not real)
const PLUG = (led, bg) => `<div style="position:absolute;inset:0;background:${bg}"></div>
  <div style="position:absolute;left:160px;top:250px;width:480px;height:110px;border-radius:20px;background:#fafafa;box-shadow:0 8px 20px rgba(0,0,0,.25)"></div>
  ${[0, 1, 2, 3].map(i => `<div style="position:absolute;left:${200 + i * 105}px;top:275px;width:60px;height:60px;border-radius:50%;background:#e4e4e4;box-shadow:inset 0 2px 4px rgba(0,0,0,.3)"></div>`).join('')}
  <div style="position:absolute;left:600px;top:283px;width:22px;height:22px;border-radius:50%;background:${led};box-shadow:0 0 16px ${led}"></div>
  <div style="position:absolute;left:630px;top:300px;width:200px;height:14px;background:#222;border-radius:7px"></div>`;
const LIGHTS = (on) => `<div style="position:absolute;inset:0;background:linear-gradient(#2b2f38,#151821)"></div><div style="position:absolute;left:0;right:0;top:40px;height:26px;background:#3b414d"></div>
  ${[120, 300, 480, 660].map((x, i) => `<div style="position:absolute;left:${x}px;top:66px;width:40px;height:44px;border-radius:8px;background:#9aa3b2"></div>
  <div style="position:absolute;left:${x - 70}px;top:100px;width:180px;height:420px;background:radial-gradient(ellipse at 50% 0,rgba(255,236,170,${on || i === 0 || i === 3 ? .6 : .1}),rgba(255,236,170,0) 70%)"></div>`).join('')}
  <div style="position:absolute;left:0;right:0;bottom:0;height:120px;background:#2a2320"></div>`;
const drawing = (booth, title) => `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1300" viewBox="0 0 1000 1300" font-family="Loma, sans-serif"><rect width="1000" height="1300" fill="#fff"/><rect x="30" y="30" width="940" height="1240" fill="none" stroke="#222" stroke-width="4"/>
  <text x="60" y="110" font-size="52" font-weight="700">${title} บูธ ${booth}</text><text x="60" y="160" font-size="30" fill="#555">ตัวอย่างสำหรับคู่มือ</text>
  <rect x="200" y="260" width="600" height="600" fill="#F6F8FC" stroke="#111" stroke-width="8"/><line x1="200" y1="860" x2="800" y2="860" stroke="#fff" stroke-width="12" stroke-dasharray="60 30"/>
  ${[300, 500, 700].map(x => `<circle cx="${x}" cy="330" r="26" fill="#FFE08A" stroke="#B57500" stroke-width="5"/><path d="M${x - 15} 315l30 30M${x + 15} 315l-30 30" stroke="#B57500" stroke-width="5"/>`).join('')}
  ${[[240, 600], [760, 600]].map(([x, y]) => `<rect x="${x - 28}" y="${y - 28}" width="56" height="56" fill="#CFE0FF" stroke="#1D5FE0" stroke-width="5"/><circle cx="${x - 10}" cy="${y}" r="6"/><circle cx="${x + 10}" cy="${y}" r="6"/>`).join('')}
  <rect x="400" y="690" width="200" height="90" fill="#E7ECF5" stroke="#445" stroke-width="4"/><text x="500" y="746" font-size="30" text-anchor="middle">เคาน์เตอร์</text>
  <text x="500" y="930" font-size="34" text-anchor="middle">3.00 ม.</text><g font-size="34"><circle cx="230" cy="1035" r="22" fill="#FFE08A" stroke="#B57500" stroke-width="4"/><text x="275" y="1047">สปอตไลท์ 3 ดวง</text><rect x="208" y="1088" width="44" height="44" fill="#CFE0FF" stroke="#1D5FE0" stroke-width="4"/><text x="275" y="1122">ปลั๊ก 2 จุด</text></g></svg>`;

async function pictures(browser) {
  const p = await browser.newPage({ viewport: { width: 800, height: 600 } }), out = {};
  const shoot = async (html, w, h) => { await p.setViewportSize({ width: w, height: h }); await p.setContent(`<body style="margin:0;position:relative;width:${w}px;height:${h}px;overflow:hidden">${html}</body>`); return p.screenshot({ type: 'jpeg', quality: 84 }); };
  out.spot = await shoot(LIGHTS(false), 800, 600); out.lit = await shoot(LIGHTS(true), 800, 600);
  out.plug = await shoot(PLUG('#ef4444', 'linear-gradient(#e9e4dc,#cfc8bd)'), 800, 600); out.done = await shoot(PLUG('#22c55e', 'linear-gradient(#f2efe9,#dcd6cc)'), 800, 600);
  out.drawA12 = await shoot(drawing('A12', 'แบบติดตั้ง'), 1000, 1300); out.drawB05 = await shoot(drawing('B05', 'แบบติดตั้ง'), 1000, 1300); out.drawC21 = await shoot(drawing('C21', 'แบบติดตั้ง'), 1000, 1300);
  await p.close(); return out;
}

const BOOTHS = [];
'ABCDEFGH'.split('').forEach((z, r) => { for (let i = 0; i < 24; i++) BOOTHS.push({ n: z + String(i + 1).padStart(2, '0'), x: 4 + (i >> 1) * 3 + (i > 11 ? 4 : 0), y: 5 + r * 9 + (i & 1) * 3, w: 3, d: 3, k: 0 }); });
BOOTHS.push({ n: 'เวทีกลาง', x: 14, y: 79, w: 18, d: 8, k: 1 });
const PLAN = { id: 'plan_guide', name: 'งานตัวอย่าง', ev: { v: 1, w: 48, h: 92, booths: BOOTHS, grid: null, dots: [], off: [] }, recheck: {} };
const DAY = 'media/2026-01-02/', d1 = (f) => [{ k: 'install', t: 'แบบติดตั้ง', p: [[DAY + f, 1000, 1300]] }];
const FILES = { id: 'files_guide', names: BOOTHS.map(b => b.n), files: { A12: d1('a12.jpg'), B05: d1('b05.jpg'), C21: d1('c21.jpg') } };

function makeWorld(P, { keepLine = false, skip = [], calm = false } = {}) {
  const mock = createMock({ indexPath, keepLine }), now = Date.now(), SB = 'https://cptxntlllvexgywlteqi.supabase.co/storage/v1/object/public/job-media/';
  const put = (key, body) => { mock.storage.set(key, { body, contentType: 'image/jpeg', createdAt: now }); return SB + key; };
  const spot = put(`media/${ymd(now)}/guide_spot.jpg`, P.spot), doneUrl = put(`media/${ymd(now)}/guide_done.jpg`, P.done);
  put(DAY + 'a12.jpg', P.drawA12); put(DAY + 'b05.jpg', P.drawB05); put(DAY + 'c21.jpg', P.drawC21);
  const note = (who, ago, text) => ({ sender: NAME[who], role: ROLE[who], time: hhmm(now - ago * M), text, image: '', avatar: AV[who] });
  const sched = Math.ceil((now + 110 * M) / (30 * M)) * 30 * M; // an appointment about 2 hours from now, on the half hour
  [
    { seq: 1, booth: 'F08', cat: 'งานทั่วไป', details: 'ขอปลั๊กเพิ่ม 1 จุด ข้างทีวี', ago: 190, status: 'งานเสร็จแล้ว', acc: 180, done: 160, closeNote: 'ติดตั้งและทดสอบไฟปกติ' },
    { seq: 2, booth: 'D02', cat: 'งานแก้ไข', details: 'ปลั๊กพ่วงช็อต ไฟตัดทั้งบูธ', ago: 85, status: 'งานเสร็จแล้ว', acc: 80, done: 52, closeNote: 'แก้ไขเรียบร้อยแล้ว', closeImages: [doneUrl] },
    { seq: 3, booth: 'E14', cat: 'งานทั่วไป', details: 'ขอไฟเพิ่ม 1 จุด หน้าบูธ', ago: 70, status: 'ยกเลิกใบงาน', cancelReason: 'ส่งใบงานซ้ำ', cancelAgo: 66 },
    { seq: 4, booth: 'H11', cat: 'งานเพิ่มเติม', details: 'เพิ่มปลั๊ก 2 ตัว ใต้เคาน์เตอร์', ago: calm ? 25 : 41, status: 'กำลังทำ', acc: calm ? 22 : 36 },
    { seq: 1, mode: 'photo', booth: 'C21', cat: 'งานแก้ไข', details: 'ไฟสปอตไลท์ดับ 2 ดวง ด้านหน้าบูธ', ago: 17, status: 'กำลังทำ', acc: 14, images: [spot], notes: [note('ton', 9, 'ถึงบูธแล้ว กำลังเช็คสายครับ'), note('nun', 8, 'ลูกค้ารออยู่หน้าบูธค่ะ')] },
    { seq: 5, booth: 'B05', cat: 'งานนัดหมาย', details: 'เพิ่มสปอตไลท์ 4 ดวง หน้าบูธ', ago: 12, status: 'รอรับใบงาน', sched },
    { seq: 6, booth: 'A12', cat: 'งานเร่งด่วน', details: 'ปลั๊กไฟไม่ติด 2 จุด หลังบูธ ลูกค้ารอใช้งาน', ago: 4, status: 'รอรับใบงาน' }
  ].filter(j => !skip.includes(j.booth)).forEach(j => {
    const createdAt = now - j.ago * M, id = `job_${createdAt}_${crypto.randomBytes(4).toString('hex')}`;
    const data = { seqNumber: j.seq, jobLabel: j.mode === 'photo' ? `ใบงานที่ ${j.seq}` : `ใบงานพิมพ์ครั้งที่ ${j.seq}`, jobMode: j.mode || 'text', booth: j.booth, category: j.cat, details: j.details,
      scheduledDate: j.sched ? ymd(j.sched) : '', scheduledTime: j.sched ? hhmm(j.sched) : '', status: j.status, createdBy: 'นุ่น', createdByRole: 'กลุ่ม Counter', createdAt, updatedAt: createdAt,
      images: j.images || [], closeImages: j.closeImages || [], notes: j.notes || [], followUpCount: 0 };
    if (j.acc) Object.assign(data, { acceptedBy: 'ต้น', acceptedAt: now - j.acc * M });
    if (j.done) Object.assign(data, { completedBy: 'ต้น', completedAt: now - j.done * M, closeNote: j.closeNote });
    if (j.cancelReason) Object.assign(data, { cancelledBy: 'นุ่น', cancelledAt: now - j.cancelAgo * M, cancelledTimeStr: hhmm(now - j.cancelAgo * M), cancelReason: j.cancelReason });
    mock.db.jobs.set(id, { id, data, created_at: new Date(createdAt).toISOString() });
  });
  const last = (mode) => Math.max(0, ...[...mock.db.jobs.values()].filter(r => r.data.jobMode === mode).map(r => r.data.seqNumber));
  Object.assign(mock.counters, { text: last('text'), photo: last('photo') }); // the next job sent gets the next number
  [['nun', 22, 'บูธ C21 ไฟสปอตไลท์ดับ ฝากดูให้หน่อยนะคะ'], ['ton', 21, 'รับทราบครับ กำลังไป'], ['boy', 15, 'ปลั๊กสำรองเหลือ 6 ตัวนะครับ'], ['nun', 3, 'บูธ A12 ด่วนนะคะ ลูกค้ารอใช้ไฟ']].forEach(([who, ago, text]) => {
    const ts = now - ago * M, id = `msg_${ts}_${crypto.randomBytes(3).toString('hex')}`;
    mock.db.chat_messages.set(id, { id, data: { sender: NAME[who], role: ROLE[who], text, time: hhmm(ts), timestamp: ts, image: '', avatar: AV[who] }, created_at: new Date(ts).toISOString() });
  });
  mock.db.event_plans.set('plan', { id: 'plan', data: PLAN, created_at: 1 }); mock.db.event_plans.set('files', { id: 'files', data: FILES, created_at: 2 });
  return mock;
}

const errors = [];
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
async function device(browser, mock, label, { width = 390, height = 664, scale = 2, desk = false, push = true, serviceWorkers = 'allow', init } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, ...(desk ? {} : { isMobile: true, hasTouch: true, userAgent: ANDROID }), locale: 'th-TH', timezoneId: TZ, serviceWorkers });
  await ctx.route('**/static.line-scdn.net/**', r => r.abort());
  await mock.attach(ctx, label);
  const page = await ctx.newPage();
  if (push) await page.addInitScript(() => { try { Object.defineProperty(Notification, 'permission', { get: () => 'default' }); } catch (e) {} }); // a fresh phone has not been asked yet
  if (init) await page.addInitScript(init);
  page.on('dialog', d => d.accept()); page.on('pageerror', e => errors.push(label + ' ' + e.message));
  await page.goto(mock.APP_ORIGIN + '/'); await page.evaluate(() => document.fonts && document.fonts.ready);
  return page;
}
async function login(page, who, { quiet = true } = {}) {
  await page.fill('#loginName', NAME[who]); await page.selectOption('#loginRole', ROLE[who]);
  await page.evaluate((src) => { document.getElementById('avatarPreview').src = src; }, AV[who]);
  await page.locator('button.jt-go').first().evaluate(el => el.click()); await page.waitForSelector('#appScreen:not(.hidden)'); await sleep(3500);
  if (quiet) await closeAlerts(page);
}
async function closeAlerts(page) { for (let i = 0; i < 8; i++) { if (!await page.locator('#persistentAlertModal:not(.hidden)').count()) return; await page.locator('#persistentAlertModal button', { hasText: 'รับทราบ' }).evaluate(b => b.click()); await sleep(450); } }
async function settle(page, loc, block = 'center') { for (let i = 0; i < 3; i++) { await loc.evaluate((el, b) => el.scrollIntoView({ block: b }), block); await sleep(350); } }
const card = (page, text) => page.locator('.job-slot', { hasText: text }).first();
module.exports = { launch, pictures, makeWorld, device, login, closeAlerts, settle, card, sleep, errors, AV, NAME, ROLE, ROOT, S, TZ, hhmm };
