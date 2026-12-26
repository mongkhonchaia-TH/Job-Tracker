// Phone look "the opening scene goes on" (under 1280 px): greeting + progress line that follow the real jobs, search box
// and chips, job cards per group, spark on accept/close, all-closed finale, tab bar, dark popups that stay readable,
// opening scene turning into the page, reload, logout half-way, reduced motion, no WebGL, light that goes idle, and the
// switch phone <-> computer. In-memory Supabase only.
// Run in Chromium (Android) and WebKit (iPhone): JT_ENGINE=webkit bash run-tests.sh test24.js
const { chromium } = require('playwright');
const path = require('path');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info !== '' ? '  — ' + info : ''}`);
}
const until = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);
const wait = (ms) => new Promise(r => setTimeout(r, ms));
// like a person: act once the page has stopped scrolling and moving (WebKit here has no graphics card, so motion takes longer)
const settled = (page) => page.evaluate(() => new Promise(r => { const t0 = performance.now(); let y = -1, since = t0; (function look() { const now = performance.now(), moving = document.getAnimations().some(a => a.playState === 'running' && a.effect && a.effect.getComputedTiming().endTime !== Infinity); if (scrollY !== y || moving) { y = scrollY; since = now; } if (now - since > 250 || now - t0 > 6000) r(); else setTimeout(look, 40); })(); }));
const J = JSON.stringify;
const PIC = 'data:image/svg+xml;utf8,' + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='40' height='30'><rect width='40' height='30' fill='#6B8'/></svg>");
const PHONE = { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' };

// 6 open/closed jobs of every kind + 1 cancelled
function seed(mock) {
  const now = Date.now();
  const add = (id, n, min, over) => {
    const createdAt = now - min * 60000;
    mock.db.jobs.set(id, { id, created_at: new Date(createdAt).toISOString(), data: {
      seqNumber: n, jobLabel: `ใบงานพิมพ์ครั้งที่ ${n}`, jobMode: 'text', booth: 'B' + n, category: 'งานทั่วไป', details: 'ปลั๊กไฟไม่ติด ' + n, scheduledDate: '', scheduledTime: '',
      status: 'รอรับใบงาน', createdBy: 'มายด์', createdByRole: 'กลุ่ม Counter', createdAt, updatedAt: createdAt, images: [], closeImages: [], notes: [], followUpCount: 0, ...over } });
  };
  add('late', 6, 45, { booth: 'P07', category: 'งานเร่งด่วน', details: 'เบรกเกอร์ตัด ไฟทั้งบูธดับ', images: [PIC, PIC], notes: [{ sender: 'มายด์', role: 'กลุ่ม Counter', avatar: '', text: 'ด่วนนะคะ', time: '10:00' }] });
  add('wait', 5, 4, { booth: 'M01', category: 'งานเพิ่มเติม', details: 'ขอปลั๊ก 3 ขาเพิ่ม 2 จุด' });
  add('doing', 4, 12, { booth: 'HB12/14', status: 'กำลังทำ', acceptedBy: 'ช่างหนุ่ม', acceptedAt: now - 9 * 60000, editedBy: 'มายด์', editedTimeStr: '13:39' });
  add('appt', 3, 3, { booth: '', category: 'งานนัดหมาย', scheduledDate: '2099-12-31', scheduledTime: '10:30', details: 'นัดเช็กไฟ' });
  add('done', 2, 90, { booth: 'K11', status: 'งานเสร็จแล้ว', acceptedBy: 'ช่างเอก', completedBy: 'ช่างเอก', completedAt: now - 60 * 60000, closeNote: 'ขันแน่นแล้ว', closeImages: [PIC], usedItems: [{ name: 'ปลั๊ก 3 ขา', qty: 2, unit: 'จุด', src: 'tech' }] });
  add('off', 1, 95, { booth: 'A3', status: 'ยกเลิกใบงาน', cancelledBy: 'มายด์', cancelReason: 'ลูกค้าย้ายเอง', cancelledTimeStr: '09:10' });
}

// text that is hard to read against what is really behind it (every colour stop of a gradient counts)
const unreadable = (page, sel) => page.evaluate((sel) => {
  const nums = (c) => (c.match(/[\d.]+/g) || []).map(Number), rgba = (c) => { const m = nums(c); return m.length ? [m[0], m[1], m[2], m[3] ?? 1] : [0, 0, 0, 0]; };
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3]));
  const lum = (c) => { const f = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const root = document.querySelector(sel), bad = [], light = [];
  for (const e of [root, ...root.querySelectorAll('*')]) {
    const s = getComputedStyle(e), r = e.getBoundingClientRect();
    if (!r.width || !r.height || s.visibility === 'hidden' || e.closest('.sr-only, [aria-hidden="true"], svg')) continue;
    const own = /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) ? !/checkbox|file/.test(e.type) : [...e.childNodes].some(n => n.nodeType === 3 && /[\p{L}\p{N}]/u.test(n.textContent));
    const b0 = rgba(s.backgroundColor);
    if (b0[3] > .6 && lum(b0.slice(0, 3)) > .55 && r.width > 130 && r.height > 60) light.push((e.id || e.className || e.tagName).toString().slice(0, 40));
    if (!own || s.webkitTextFillColor === 'rgba(0, 0, 0, 0)' || s.color === 'rgba(0, 0, 0, 0)') continue;
    let grounds = [[5, 7, 12]]; const chain = []; let op = 1;
    for (let q = e; q; q = q.parentElement) { const z = getComputedStyle(q); op *= Number(z.opacity); const c = rgba(z.backgroundColor), g = z.backgroundImage.includes('gradient') && !/url/.test(z.backgroundImage) ? (z.backgroundImage.match(/rgba?\([^)]+\)/g) || []).map(rgba) : []; chain.push([c, g]); if (c[3] === 1) break; if (q.matches('#categoryCards > .is-active')) { chain.push([rgba(getComputedStyle(q.parentElement.querySelector('.jt-pill')).backgroundColor), []]); break; } }
    chain.reverse().forEach(([c, g]) => { grounds = grounds.map(b => over(c, b)); if (g.length) grounds = grounds.flatMap(b => g.map(x => over(x, b))); });
    const col = rgba(s.color); col[3] *= Math.min(1, op);
    const k = Math.min(...grounds.map(b => ratio(over(col, b), b))), fs = parseFloat(s.fontSize), big = fs >= 24 || (fs >= 18.6 && Number(s.fontWeight) >= 700);
    if (k < (big ? 3 : 4.5)) bad.push(`${(e.textContent || e.placeholder || e.id).trim().replace(/\s+/g, ' ').slice(0, 26)} ${k.toFixed(1)}`);
  }
  return { bad: [...new Set(bad)], light: [...new Set(light)] };
}, sel);

const hello = (page) => page.evaluate(() => {
  const box = document.getElementById('heroToday'), t = (s) => { const e = box.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; };
  const fill = box.querySelector('.ph-fill');
  return { hi: t('.ph-hi'), head: t('.ph-head'), kind: box.querySelector('.ph-head')?.dataset.kind || null, cap: t('.ph-cap'), dots: [...box.querySelectorAll('.ph-dots i')].map(i => i.className.replace('is-', '')).join(','),
    p: fill ? Number((/scaleX\(([\d.]+)\)/.exec(fill.style.transform) || [])[1]) : null, all: box.querySelector('.ph-head')?.dataset.kind === 'all' };
});
// what a person can see near the top of the page right now
const seen = (page) => page.evaluate(() => {
  const op = (s) => { let e = document.querySelector(s), o = 1; if (!e || !e.getClientRects().length) return 0; for (; e; e = e.parentElement) { const c = getComputedStyle(e); o *= c.visibility === 'hidden' ? 0 : Number(c.opacity); } return Math.round(o * 100) / 100; };
  return { head: op('.ph-head'), cap: op('.ph-cap'), search: op('#searchInput'), chips: op('#categoryCards > button'), list: op('#jobsList > [data-job-card]'), tab: op('#mobileTabBar button'), h1: op('#appHero h1'), fly: document.querySelectorAll('.ph-fly, .ph-ring').length, pre: document.documentElement.classList.contains('ph-pre'), intro: !!document.getElementById('jtIntro') && document.documentElement.classList.contains('jt-intro-on') };
});
const allSeen = (s) => ['head', 'cap', 'search', 'chips', 'list', 'tab', 'h1'].every(k => s[k] >= .95) && !s.pre && !s.intro;

(async () => {
  const mock = createMock({ indexPath });
  seed(mock);
  const browser = await chromium.launch();
  const errors = [];
  async function context(tag, opts = {}, m = mock) {
    const ctx = await browser.newContext({ ...PHONE, ...opts });
    await m.attach(ctx, tag);
    await ctx.addInitScript(() => {
      window.__draws = 0;
      const P = window.WebGLRenderingContext && WebGLRenderingContext.prototype;
      if (P) { const d = P.drawArrays; P.drawArrays = function (...a) { window.__draws++; return d.apply(this, a); }; }
      try { localStorage.setItem('jt_push_banner_dismissed', '1'); } catch (e) {}
      window.__fly = 0; window.__morph = false;
      document.addEventListener('DOMContentLoaded', () => {
        new MutationObserver(l => l.forEach(m => m.addedNodes.forEach(n => { if (n.classList && n.classList.contains('ph-fly')) window.__fly++; }))).observe(document.body, { childList: true });
        new MutationObserver(() => { if (window.jtIntroBusy && document.querySelector('#appHero h1').style.visibility === 'hidden') window.__morph = true; }).observe(document.querySelector('#appHero h1'), { attributes: true });
      });
    });
    return ctx;
  }
  async function newPage(ctx, tag) {
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${tag}: ${e.message}`));
    return page;
  }
  async function signIn(page, name, role) {
    if (await page.locator('#loginSwitchBtn').isVisible()) await page.locator('#loginSwitchBtn').click();
    await page.fill('#loginName', name);
    await page.selectOption('#loginRole', role);
    await page.locator('button.jt-go').first().evaluate(el => el.click());
    await page.waitForSelector('#appScreen:not(.hidden)');
  }
  async function open(tag, name, role, opts, m = mock) {
    const ctx = await context(tag, opts, m), page = await newPage(ctx, tag);
    await page.goto(m.APP_ORIGIN + '/');
    await signIn(page, name, role);
    await until(page, () => jobs.length > 0 && document.querySelectorAll('#jobsList > [data-job-card]').length > 0 && isBusSubscribed);
    await quiet(page);
    return page;
  }
  // the late job opens the alert box by itself: put it away, that is tested in test12
  const quiet = (page) => page.evaluate(() => { for (let i = 0; i < 30; i++) { const b = document.querySelector('#persistentAlertModal:not(.hidden) button'); if (!b) break; b.click(); } document.getElementById('toastContainer').innerHTML = ''; });
  const card = (page, id, fn) => page.evaluate(([id, f]) => { const c = document.querySelector(`#jobsList > [data-job-card="${id}"]`); return c ? (0, eval)(`(${f})`)(c) : null; }, [id, fn.toString()]);

  const flights = (page) => page.evaluate(() => { window.__fly = 0; }), flown = (page) => page.evaluate(() => window.__fly);
  // colour of the light at two spots (top left = the blue flow, bottom right = the bloom when every job is closed)
  const light = (page) => page.evaluate(() => { const c = document.querySelector('.ph-light'), k = document.createElement('canvas'); k.width = 20; k.height = 40; const x = k.getContext('2d'); phLight.set('e', 1); x.drawImage(c, 0, 0, 20, 40); const at = (a, b) => [...x.getImageData(a, b, 1, 1).data].slice(0, 3); return { top: at(1, 1), low: at(12, 38) }; });
  // the greeting fades with the scroll position: is it where it should be?
  const fade = (page) => page.evaluate(() => { const y = Math.max(0, scrollY), want = y ? Math.max(0, 1 - Math.min(1, y / 340) * 1.1) : 1, l = 1 - Math.min(1, y / 340) * .62; return { y: Math.round(y), hello: +Number(getComputedStyle(document.querySelector('.ph-hello')).opacity).toFixed(2), light: +Number(getComputedStyle(document.querySelector('.ph-light')).opacity).toFixed(2), want: +want.toFixed(2), wantLight: +l.toFixed(2) }; });
  const fadeOk = (f) => Math.abs(f.hello - f.want) < .03 && Math.abs(f.light - f.wantLight) < .03;
  const HAS_GL = process.env.JT_ENGINE !== 'webkit'; // the WebKit build on a server may have no WebGL

  const [A, C] = await Promise.all([open('A', 'ช่างหนุ่ม', 'Electrical'), open('C', 'มายด์', 'กลุ่ม Counter')]);
  await wait(3200);
  await quiet(A);

  // ---------- 1) the night page ----------
  const look = await A.evaluate(() => ({ body: getComputedStyle(document.body).backgroundColor, gl: document.documentElement.classList.contains('ph-gl'), light: !!document.querySelector('#appScreen > .ph-light') && getComputedStyle(document.querySelector('.ph-light')).display, spacing: [getComputedStyle(document.getElementById('appScreen')).letterSpacing, getComputedStyle(document.getElementById('settingsModal')).letterSpacing, getComputedStyle(document.querySelector('#appHero h1')).letterSpacing, getComputedStyle(document.getElementById('listTitle')).letterSpacing], wide: document.documentElement.scrollWidth - innerWidth }));
  record('night background with the light from the opening scene', look.body === 'rgb(5, 7, 12)' && (look.gl ? look.light === 'block' : look.light === 'none'), J(look));
  const li = look.gl ? await light(A) : null;
  record('the blue light is really drawn', look.gl ? li.top[2] > 90 && li.top[2] > li.top[0] * 2 : !HAS_GL, J(li));
  record('Thai text has no squeezed letter spacing (tone marks overlapped vowels on iPhone)', look.spacing.every(s => s === 'normal' || s === '0px'), J(look.spacing));
  record('nothing makes the page wider than the phone', look.wide <= 0, String(look.wide));

  // ---------- 2) greeting follows the real jobs ----------
  let h = await hello(A);
  record('greeting: name and "เหลืออีก 4 ใบ"', h.hi === 'สวัสดี ช่างหนุ่ม' && h.head === 'เหลืออีก 4 ใบ' && h.kind === 'left', J(h));
  record('greeting: "ปิดแล้ว 1 จาก 5 ใบ" and the line filled to 1/5 (cancelled jobs do not count)', h.cap === 'ปิดแล้ว 1 จาก 5 ใบ' && Math.abs(h.p - .2) < .001, J(h));
  record('one dot per open job, coloured by status, late first', h.dots === 'late,wait,wait,doing', h.dots);
  const s0 = await seen(A);
  record('a few seconds after signing in everything is on screen and no spark is left behind', allSeen(s0) && s0.fly === 0, J(s0));

  // ---------- 3) header tools, search, chips ----------
  const tools = await A.evaluate(() => {
    const q = (s) => document.querySelector(s), r = (e) => { const b = e.getBoundingClientRect(); return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), h: Math.round(b.height), w: Math.round(b.width) }; };
    const hall = q('#btnHall3d'), full = q('#btnFullscreen'), online = q('#onlineUsersList');
    return { hall: r(hall), full: r(full), online: r(online), fullName: full.textContent.trim(), hallName: hall.textContent.trim(), same: hall.parentElement === full.parentElement, search: r(q('#searchInput')), chips: r(q('#categoryCards')), title: r(q('#listTitle')), W: innerWidth };
  });
  record('3D hall and full-screen buttons sit next to the people online, big enough to tap, still named', tools.same && tools.hall.h >= 44 && tools.full.h >= 44 && tools.full.w >= 44 && tools.full.r <= tools.W && Math.abs(tools.hall.t - tools.online.t) < 12 && tools.fullName === 'เต็มจอ' && tools.hallName === 'ฮอลล์ 3D', J(tools));
  record('search box above the chips, chips above the list', tools.search.t < tools.chips.t && tools.chips.t < tools.title.t && tools.search.h >= 48, J([tools.search.t, tools.chips.t, tools.title.t]));
  const x = () => A.evaluate(() => { const v = (e) => !!e && e.getClientRects().length > 0; return { x: v(document.querySelector('button[aria-label="ล้างคำค้นหา"]')), go: v(document.querySelector('.ph-go')), cards: document.querySelectorAll('#jobsList > [data-job-card]').length, focus: document.activeElement?.id || '' }; });
  const x0 = await x();
  await A.locator('.ph-go').click();
  const xf = await x();
  await A.fill('#searchInput', 'P07');
  await until(A, () => document.querySelectorAll('#jobsList > [data-job-card]').length === 1);
  const x1 = await x();
  await settled(A);
  await A.locator('button[aria-label="ล้างคำค้นหา"]').click();
  await until(A, () => document.querySelectorAll('#jobsList > [data-job-card]').length === 6);
  const x2 = await x();
  record('search: round button focuses the box, typing filters, ✕ shows only then and clears', !x0.x && x0.go && xf.focus === 'searchInput' && x1.cards === 1 && x1.x && !x1.go && x2.cards === 6 && !x2.x && x2.go, J([x0, xf, x1, x2]));
  await A.evaluate(() => { document.activeElement.blur(); scrollTo({ top: 0, behavior: 'instant' }); });
  const chips = await A.evaluate(() => [...document.querySelectorAll('#categoryCards > button')].map(b => b.querySelector('.whitespace-nowrap').textContent.trim() + ' ' + b.querySelector('.jt-count').textContent.trim()));
  record('chips: status first, all 10, right numbers', chips.length === 10 && chips.slice(0, 5).join('|') === 'งานทั้งหมด 6|รอรับใบงาน 3|กำลังทำ 1|ล่าช้าเกิน 30 นาที 1|งานเสร็จแล้ว 1', J(chips));
  const pillUnder = () => A.evaluate(() => { const p = document.querySelector('#categoryCards .jt-pill').getBoundingClientRect(), a = document.querySelector('#categoryCards .is-active').getBoundingClientRect(); return Math.abs(p.left - a.left) + Math.abs(p.width - a.width) + Math.abs(p.top - a.top) + Math.abs(p.height - a.height); });
  await A.evaluate(() => [...document.querySelectorAll('#categoryCards > button')].find(b => b.textContent.includes('กำลังทำ')).click());
  await until(A, () => document.querySelectorAll('#jobsList > [data-job-card]').length === 1);
  await wait(900);
  record('tapping a chip filters the list and the white capsule moves under it', await A.evaluate(() => selectedFilter === 'กำลังทำ') && await pillUnder() < 3, String(await pillUnder()));
  await A.evaluate(() => document.querySelector('.ph-cap').click());
  record('tapping "ปิดแล้ว …" shows the closed jobs', await until(A, () => selectedFilter === 'งานเสร็จแล้ว' && !!document.querySelector('#jobsList > [data-job-card="done"]') && document.querySelectorAll('#jobsList > [data-job-card]').length === 1));
  await A.evaluate(() => document.querySelector('.ph-head').click());
  record('tapping the headline shows every job', await until(A, () => selectedFilter === 'งานทั้งหมด' && document.querySelectorAll('#jobsList > [data-job-card]').length === 6));
  await wait(900);

  // ---------- 4) job cards ----------
  const text = (c) => c.querySelector('.glass-ticket-card').textContent.replace(/\s+/g, ' ');
  const late = await card(A, 'late', (c) => ({ t: c.querySelector('.glass-ticket-card').textContent.replace(/\s+/g, ' '), pics: c.querySelectorAll('.ph-pics img').length, acts: [...c.querySelectorAll('.jt-act')].map(b => b.textContent.trim()), h: Math.min(...[...c.querySelectorAll('.jt-act')].map(b => Math.round(b.getBoundingClientRect().height))), swipe: c.classList.contains('can-swipe'), note: !!c.querySelector('#noteInput_late'), files: c.querySelectorAll('input[type=file]').length, chat: !!c.querySelector('[data-ticket-chat-id="late"]'), read: !!c.querySelector('.jt-rd'), hist: c.querySelector('[data-booth-history]')?.getAttribute('role') }));
  record('late job card: booth, status, late mark, details, category, label, reporter, pictures, chat', late && /บูธงานเร่งด่วน\s?P07/.test(late.t) && ['รอรับใบงาน', 'ล่าช้าเกิน 30 นาที', 'เบรกเกอร์ตัด ไฟทั้งบูธดับ', 'งานเร่งด่วน', 'ใบงานพิมพ์ครั้งที่ 6', 'มายด์', 'ด่วนนะคะ', 'แชทในใบงานนี้ (1)'].every(w => late.t.includes(w)) && late.pics === 2 && late.note && late.files === 2 && late.chat && late.read && late.hist === 'button', J(late));
  record('Electrical, waiting job: accept, close, share; big buttons; can swipe', late && late.acts.length === 3 && late.acts[0] === 'รับใบงาน' && /ปิดงาน/.test(late.acts[1]) && /แชร์.*LINE/.test(late.acts[2]) && late.h >= 44 && late.swipe, J(late && late.acts));
  const mark = (c) => { const k = c.querySelector('.ph-card'), s = getComputedStyle(k), n = (v) => (v.match(/[\d.]+/g) || []).map(Number), b = n(s.borderTopColor), l = c.querySelector('.jt-st-late'), p = l ? n(getComputedStyle(l).backgroundColor) : [0, 0, 0, 0]; return { red: b[0] > 200 && b[1] < 130 && (b[3] ?? 1) > .6, pill: p[0] > 170 && p[1] < 100 && (p[3] ?? 1) === 1 }; };
  const lateMark = await card(A, 'late', mark), calm = await card(A, 'wait', mark);
  record('a late job has a red frame and a filled red label, others do not', lateMark.red && lateMark.pill && !calm.red && !calm.pill, J([lateMark, calm]));
  const doing = await card(A, 'doing', text), done = await card(A, 'done', (c) => ({ t: c.textContent.replace(/\s+/g, ' '), pics: c.querySelectorAll('.jt-closebox img').length })), off = await card(A, 'off', text), appt = await card(A, 'appt', text);
  record('job in progress: who took it, who edited', /HB12\/14/.test(doing) && /ผู้รับงาน: ช่างหนุ่ม/.test(doing) && /แก้ไขโดย มายด์ \(13:39\)/.test(doing), doing);
  record('closed job: who, note, used items, closing picture', /ปิดงานโดย: ช่างเอก/.test(done.t) && /ขันแน่นแล้ว/.test(done.t) && /ปลั๊ก 3 ขา × 2 จุด/.test(done.t) && done.pics === 1, J(done));
  record('cancelled job: who and why; appointment job without booth: number and time', /ยกเลิกใบงานโดย: มายด์/.test(off) && /ลูกค้าย้ายเอง/.test(off) && /ใบที่ 3/.test(appt) && /นัด.*10:30/.test(appt), J([off, appt]));
  const acts = (id) => card(C, id, (c) => [...c.querySelectorAll('.jt-act')].map(b => b.textContent.trim()).join('|'));
  record('Counter: edit, follow up, cancel, share on open jobs (the order staff know); restore on a cancelled one', /แก้ไข\|ตามงาน \(0\)\|ยกเลิกใบงาน\|แชร์/.test(await acts('late')) && /กู้คืนใบงาน\|แชร์/.test(await acts('off')), J([await acts('late'), await acts('off')]));
  const fit = await A.evaluate(() => { document.querySelectorAll('.glass-ticket-card').forEach(c => { c.style.contentVisibility = 'visible'; }); const bad = []; document.querySelectorAll('#jobsList .glass-ticket-card, #jobsList .glass-ticket-card *, #appHero *').forEach(e => { if (e.closest('#onlineUsersList, .ph-line, [data-rail], .sr-only')) return; const r = e.getBoundingClientRect(); if (r.width && (r.right > innerWidth + 1 || r.left < -1)) bad.push((e.textContent || e.className).toString().trim().slice(0, 24)); }); return bad; });
  record('nothing on the cards or in the header sticks out of the screen', fit.length === 0, J(fit.slice(0, 6)));
  await A.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await wait(500);
  const rd = await unreadable(A, '#appScreen');
  record('all text on the page is easy to read (contrast)', rd.bad.length === 0, J(rd.bad.slice(0, 10)));
  const rc = await unreadable(C, '#createJobSection');
  record('new-job form: dark and easy to read', rc.bad.length === 0 && rc.light.length === 0, J(rc));
  await C.evaluate(() => { setJobMode('photo'); [...document.querySelectorAll('#categoryPillsContainer button')].find(b => b.textContent.includes('งานนัดหมาย')).click(); document.getElementById('parsedHint').textContent = 'อ่านได้: บูธ A12'; document.getElementById('parsedHint').classList.remove('hidden'); });
  await wait(500);
  const rp = await unreadable(C, '#createJobSection');
  record('new-job form with photos and an appointment: dark and easy to read', rp.bad.length === 0 && rp.light.length === 0, J(rp));
  await C.evaluate(() => { document.getElementById('parsedHint').classList.add('hidden'); setJobMode('text'); [...document.querySelectorAll('#categoryPillsContainer button')].find(b => b.textContent.includes('งานทั่วไป')).click(); });
  const small = await C.evaluate(() => {
    const lum = (el) => { const m = getComputedStyle(el).backgroundColor.match(/[\d.]+/g).map(Number); return (m[0] + m[1] + m[2]) / 3 * (m[3] ?? 1); };
    const push = document.getElementById('pushBanner'); push.classList.remove('hidden');
    const box = document.createElement('div'); box.innerHTML = jobSkeletonHtml(); document.getElementById('jobsHead').after(box);
    const g = getComputedStyle(box.querySelector('.jt-skel')).backgroundImage.match(/rgba?\([^)]+\)/g).map(c => { const m = c.match(/[\d.]+/g).map(Number); return (m[0] + m[1] + m[2]) / 3 * (m[3] ?? 1); });
    const btn = getComputedStyle(document.getElementById('pushBannerBtn')); const r = { bone: Math.round(Math.max(...g)), button: btn.backgroundImage !== 'none' || lum(document.getElementById('pushBannerBtn')) > 60, buttonH: Math.round(document.getElementById('pushBannerBtn').getBoundingClientRect().height) };
    push.classList.add('hidden'); box.remove(); return r;
  });
  record('loading placeholder is dark; the notifications button stands out and is big enough to tap', small.bone < 90 && small.button && small.buttonH >= 44, J(small));

  const hints = (page) => page.evaluate(() => { const on = [...document.querySelectorAll('#jobsList > .job-slot')].filter(c => { const h = c.querySelector('.jt-swipe-hint'); return h && getComputedStyle(h).display !== 'none'; }), first = document.querySelector('#jobsList > .can-swipe'); return { shown: on.length, first: on[0] === first && !!first, can: document.querySelectorAll('#jobsList > .can-swipe').length }; });
  const hint0 = await hints(A);
  record('swipe hint: only on the first job that can be accepted', hint0.shown === 1 && hint0.first && hint0.can >= 2, J(hint0));

  // the light rests by itself (battery) and gives up on a phone too slow to draw it
  const draws = (page, ms) => page.evaluate((ms) => { const n = window.__draws; return new Promise(r => setTimeout(() => r(window.__draws - n), ms)); }, ms);
  const lightOn = await A.evaluate(() => document.documentElement.classList.contains('ph-gl'));
  await A.evaluate(() => { phLight.rest(); });
  await wait(4000);
  const restDraws = await draws(A, 1000);
  await A.evaluate(() => phLight.wake(1500));
  const flowDraws = await draws(A, 1000), tooSlow = await A.evaluate(() => phLight.still);
  await wait(4500);
  record('light: moves when woken, then stops drawing by itself', !lightOn ? !HAS_GL : (restDraws === 0 && (flowDraws > 3 || (tooSlow && await A.evaluate(() => window.__draws) > 20)) && await draws(A, 600) === 0), J([lightOn, restDraws, flowDraws, tooSlow]));
  await C.evaluate(() => { window.__busy = true; (function hog() { if (!window.__busy) return; const t = performance.now(); while (performance.now() - t < 80); requestAnimationFrame(hog); })(); phLight.wake(9000); });
  await wait(4500);
  const slowDraws = await draws(C, 800);
  await C.evaluate(() => { window.__busy = false; phLight.wake(3000); });
  const after = await draws(C, 800);
  record('light: a phone too slow for it keeps a still picture instead', slowDraws === 0 && after === 0, J([slowDraws, after]));

  // ---------- 5) live changes ----------
  const canvas = await A.evaluate(() => { const own = Object.getOwnPropertyDescriptor(window, 'innerHeight'); Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => 600 }); phFly([{ to: [100, 500], ms: 200 }], { from: [10, 10] }); if (own) Object.defineProperty(window, 'innerHeight', own); else delete window.innerHeight;
    const f = document.querySelector('.ph-fly'), r = f.getBoundingClientRect(); return { w: r.width, W: innerWidth, h: r.height, z: Number(getComputedStyle(f).zIndex), popup: Number(getComputedStyle(document.getElementById('settingsModal')).zIndex) }; });
  record('spark: drawn 1:1 while the address bar shortens the screen, and below open popups', canvas.w === canvas.W && canvas.h === 600 && canvas.z < canvas.popup, J(canvas));
  await until(A, () => !document.querySelector('.ph-fly'));
  await flights(A);
  await A.evaluate(() => { const c = document.querySelector('#jobsList > [data-job-card="late"]'); scrollTo({ top: c.getBoundingClientRect().top + scrollY - 60, behavior: 'instant' }); });
  await wait(300);
  const lampBefore = await card(A, 'late', (c) => c.querySelector('[data-rail]').style.background);
  await A.locator('#jobsList > [data-job-card="late"] .jt-act').first().click();
  const accepted = await until(A, () => jobs.find(j => j.id === 'late').status === 'กำลังทำ');
  await until(A, () => window.__fly > 0, null, 1500);
  await until(A, () => !document.querySelector('.ph-fly, .ph-ring'), null, 4000);
  await wait(700);
  const lamp = await card(A, 'late', (c) => ({ bg: c.querySelector('[data-rail]').style.background, st: c.querySelector('[data-st]').textContent.trim(), kids: c.querySelector('[data-rail]').children.length }));
  record('accepting: the spark flies once, the light in the card changes colour, status says กำลังทำ', accepted && await A.evaluate(() => window.__fly) === 1 && lamp.bg !== lampBefore && lamp.bg === 'var(--tint)' && lamp.st === 'กำลังทำ' && lamp.kids === 0, J([lampBefore, lamp, await A.evaluate(() => window.__fly)]));
  record('a late job someone is working on keeps the red frame', (await card(A, 'late', mark)).red);
  record('the other phone sees it too', await until(C, () => /กำลังทำ/.test(document.querySelector('#jobsList > [data-job-card="late"] [data-st]')?.textContent || '')));
  // the overdue helper's card in the team chat, with its two buttons (it goes away once the job is closed)
  await C.evaluate(() => toggleLineChat(true));
  const bot = await until(C, () => document.querySelectorAll('#chatMessagesBox .jt-bot-card button').length === 2);
  await settled(C);
  const br = await unreadable(C, '#chatMessagesBox'), bh = await C.evaluate(() => [...document.querySelectorAll('#chatMessagesBox .jt-bot-card button')].map(b => Math.round(b.getBoundingClientRect().height)));
  record('team chat: the overdue card is readable and its buttons are big enough', bot && br.bad.length === 0 && br.light.length === 0 && Math.min(...bh) >= 40, J([br, bh]));
  await C.evaluate(() => toggleLineChat(false));
  await A.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  const close = (page, ids) => page.evaluate((ids) => ids.forEach(id => optimisticUpdateJob(id, d => { d.status = 'งานเสร็จแล้ว'; d.completedBy = 'ช่างหนุ่ม'; d.acceptedBy = d.acceptedBy || 'ช่างหนุ่ม'; d.completedAt = Date.now(); d.closeNote = 'เรียบร้อย'; return d; }, 'close')), ids);
  await close(A, ['late']);
  await until(C, () => /เหลืออีก 3 ใบ/.test(document.querySelector('.ph-head').textContent.replace(/\s+/g, ' ')));
  h = await hello(C);
  record('a job closed on one phone changes the greeting on the other: 3 left, 2 of 5 closed', h.head === 'เหลืออีก 3 ใบ' && h.cap === 'ปิดแล้ว 2 จาก 5 ใบ' && Math.abs(h.p - .4) < .001 && h.dots === 'wait,wait,doing', J(h));
  const dark = look.gl ? await light(A) : null;
  await wait(1500);
  await flights(A);
  await close(A, ['wait', 'doing', 'appt']);
  const big = await until(A, () => document.querySelector('.ph-star').style.opacity === '0', null, 3000); // the line's own star is put away while the big one flies
  await until(A, () => document.querySelector('.ph-head').dataset.kind === 'all');
  await wait(2600);
  h = await hello(A);
  record('every job closed: "ปิดครบทุกใบแล้ว", line full, time of the last one', h.head === 'ปิดครบทุกใบแล้ว' && h.kind === 'all' && h.p === 1 && h.dots === '' && /^เคลียร์งานครบ \d\d:\d\d น\.$/.test(h.cap), J(h));
  await wait(1800);
  const bloom = look.gl ? await light(A) : null, sum = (c) => c[0] + c[1] + c[2];
  record('finale: one big spark flies and the light blooms from below', big && await flown(A) === 1 && (look.gl ? sum(bloom.low) > sum(dark.low) + 40 : !HAS_GL), J([big, await flown(A), dark, bloom]));
  await A.evaluate(() => { const j = jobs.find(j => j.id === 'appt'), s = j.status; j.status = 'กำลังทำ'; renderGlassyStats(); j.status = s; renderGlassyStats(); });
  await wait(400);
  record('finale: not played again when a job only flickers back for a moment', await flown(A) === 1 && (await hello(A)).kind === 'all', String(await flown(A)));
  const s1 = await seen(A);
  record('after the finale everything is still there and no spark is left', allSeen(s1) && s1.fly === 0, J(s1));
  await C.evaluate(() => { setJobMode('text'); document.getElementById('jobBooth').value = 'N09'; document.getElementById('jobDetails').value = 'ไฟกะพริบ'; submitNewJob(); });
  await until(A, () => /เหลืออีก 1 ใบ/.test(document.querySelector('.ph-head').textContent.replace(/\s+/g, ' ')));
  h = await hello(A);
  record('a new job arrives: back to "เหลืออีก 1 ใบ"', h.head === 'เหลืออีก 1 ใบ' && h.kind === 'left' && !h.all, J(h));

  // ---------- 6) tab bar ----------
  const tab = (page) => page.evaluate(() => { const p = document.querySelector('#mobileTabBar .jt-tabpill').getBoundingClientRect(), a = document.querySelector('#mobileTabBar button.is-active').getBoundingClientRect(), b = [...document.querySelectorAll('#mobileTabBar button')].filter(e => e.getClientRects().length); return { off: Math.round(Math.abs((p.left + p.width / 2) - (a.left + a.width / 2))), n: b.length, w: Math.min(...b.map(e => Math.round(e.getBoundingClientRect().height))), act: document.querySelector('#mobileTabBar button.is-active').dataset.tabfx }; });
  await A.locator('#mobileTabBar button[data-tabfx="set"]').click();
  await wait(500);
  await settled(A);
  const t4 = await tab(A);
  record('Electrical has 4 tabs and the light sits under the open one', t4.n === 4 && t4.act === 'set' && t4.off <= 3, J(t4));
  await A.evaluate(() => closeModal('settingsModal'));
  await C.locator('#mobileTabBar button[data-tabfx="sum"]').click();
  await wait(500);
  await settled(C);
  const t5 = await tab(C);
  record('Counter has 5 tabs and the light sits under the open one', t5.n === 5 && t5.act === 'sum' && t5.off <= 3 && t5.w >= 44, J(t5));
  await C.evaluate(() => closeModal('summaryModal'));
  await A.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await A.locator('#mobileTabBar button[data-tabfx="list"]').click();
  await wait(1200);
  const list = await A.evaluate(() => ({ chips: Math.round(document.getElementById('categoryCards').getBoundingClientRect().top), title: Math.round(document.getElementById('listTitle').getBoundingClientRect().top) }));
  record('"ใบงาน" tab goes to the chips and the list', list.chips >= -4 && list.title < 260, J(list));

  // ---------- 7) popups wear the same look and stay readable ----------
  await A.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await quiet(A); await quiet(C);
  const shots = process.env.SHOT_DIR;
  async function popup(page, id, show) {
    await page.evaluate(show);
    const open = await until(page, (id) => !document.getElementById(id).classList.contains('hidden'), id, 3000);
    await wait(650);
    await settled(page);
    if (shots) await page.screenshot({ path: path.join(shots, id + '.png') });
    const r = await unreadable(page, '#' + id + ' > *');
    const small = await page.evaluate((id) => [...document.querySelectorAll(`#${id} button, #${id} select, #${id} input:not([type=file]):not([type=checkbox])`)].filter(e => { const b = e.getBoundingClientRect(); return b.width && b.height < 40; }).map(e => (e.textContent.trim().slice(0, 20) || e.id) + ' ' + Math.round(e.getBoundingClientRect().height)), id);
    const radius = await page.evaluate((id) => { const p = document.querySelector(`#${id} > *`), c = getComputedStyle(p), m = (c.backgroundColor.match(/[\d.]+/g) || []).map(Number); return { bg: c.backgroundColor, dark: m.length >= 3 && Math.max(m[0], m[1], m[2]) < 60 }; }, id);
    record(`popup ${id}: dark, every word readable, buttons easy to tap`, open && radius.dark && r.bad.length === 0 && r.light.length === 0 && small.length === 0, J({ open, bg: radius.bg, bad: r.bad.slice(0, 8), light: r.light.slice(0, 5), small: small.slice(0, 6) }));
    await page.evaluate((id) => closeModal(id), id);
    await wait(260);
  }
  await popup(A, 'closeJobModal', () => { openCloseJobModal(jobs.find(j => j.booth === 'N09').id); addCloseUsed('ปลั๊ก 3 ขา', 'จุด'); showCloseUsedOther(); });
  await popup(A, 'summaryModal', () => openSummaryModal());
  await popup(A, 'boothHistoryModal', () => openBoothHistory());
  await popup(A, 'settingsModal', () => openSettingsModal());
  await popup(A, 'readersModal', () => openReaders('late'));
  await popup(A, 'onlineUserModal', () => openOnlineUserModal(0));
  await popup(C, 'editJobModal', () => { openEditJobModal(jobs.find(j => j.booth === 'N09').id); document.getElementById('editJobCategory').value = 'งานนัดหมาย'; toggleEditScheduleInput(); });
  await popup(C, 'cancelJobModal', () => openCancelJobModal(jobs.find(j => j.booth === 'N09').id));
  await popup(C, 'resetModal', () => openResetModal());
  await popup(C, 'lineShareModal', () => { document.getElementById('lineShareHint').textContent = 'บันทึกรูปแล้วเปิด LINE'; document.getElementById('lineShareTextPreview').value = 'ใบงานพิมพ์ครั้งที่ 1'; document.getElementById('lineShareModal').classList.remove('hidden'); });
  await popup(A, 'persistentAlertModal', () => { document.getElementById('alertModalTitle').textContent = 'ใบงานล่าช้า'; document.getElementById('alertModalBody').textContent = 'บูธ N09 เกิน 30 นาที'; document.getElementById('persistentAlertModal').classList.remove('hidden'); });
  await A.evaluate(() => { showToast('มีใบงานใหม่', 'บูธ N09 ไฟกะพริบ'); });
  await wait(700);
  const rt = await unreadable(A, '#toastContainer');
  const solid = await A.evaluate(() => { const c = getComputedStyle(document.querySelector('#toastContainer > *')).backgroundColor.match(/[\d.]+/g).map(Number); return c[3] ?? 1; });
  record('notification on top: dark and readable, the page does not show through', rt.bad.length === 0 && rt.light.length === 0 && solid === 1, J([rt, solid]));
  await C.evaluate(() => { document.getElementById('chatInput').value = 'ใครว่างไป N09'; sendChatMessage(); toggleLineChat(true); });
  await A.evaluate(() => toggleLineChat(true));
  await until(A, () => document.querySelectorAll('#chatMessagesBox > *').length > 0);
  await wait(600);
  for (const [p, who] of [[A, 'receiver'], [C, 'sender']]) { await settled(p); const r = await unreadable(p, '#lineChatWidget'); record(`team chat (${who}): dark and readable`, r.bad.length === 0 && r.light.length === 0, J(r)); }
  const chatBox = await A.evaluate(() => { const c = document.getElementById('lineChatWidget').getBoundingClientRect(), t = document.querySelector('#mobileTabBar > div').getBoundingClientRect(); return { chatBottom: Math.round(c.bottom), tabTop: Math.round(t.top) }; });
  record('team chat does not cover the tab bar', chatBox.chatBottom <= chatBox.tabTop, J(chatBox));
  await A.evaluate(() => toggleStickerTray(true));
  await wait(500);
  const tray = await A.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return { composer: Math.round(r('#chatInput').bottom), box: Math.round(r('#lineChatWidget').bottom), messages: Math.round(r('#chatMessagesBox').height) }; });
  record('stickers open: the message box is still whole and some messages still show', tray.composer <= tray.box - 6 && tray.messages >= 60, J(tray));
  await A.evaluate(() => toggleStickerTray(false));
  await Promise.all([A, C].map(p => p.evaluate(() => toggleLineChat(false))));

  // ---------- 8) the light rests ----------
  if (look.gl) {
    await wait(9500);
    const d0 = await A.evaluate(() => window.__draws); await wait(1500); const d1 = await A.evaluate(() => window.__draws);
    record('the light stops drawing when nothing happens (battery)', d1 === d0 && d0 > 10, `${d0} -> ${d1}`);
  }

  // ---------- 9) phone <-> computer width ----------
  const place = (page) => page.evaluate(() => { const ids = (s) => { const e = document.querySelector(s), p = e && e.closest('#phAsk, #jobsHead, #phTools, #heroBtnRow'); return p ? p.id : null; }; return { desk: isDeskLayout(), search: ids('#searchInput'), hall: ids('#btnHall3d'), full: ids('#btnFullscreen'), row: [...document.querySelectorAll('#heroBtnRow > button')].map(b => b.textContent.trim().replace(/\d+$/, '').trim()).join('|'), phoneCard: !!document.querySelector('#jobsList .ph-card'), light: getComputedStyle(document.querySelector('.ph-light')).display, bg: getComputedStyle(document.body).backgroundColor, hello: !!document.querySelector('.ph-hello')?.getClientRects().length }; });
  const lightOnPhone = (await place(C)).light;
  await C.setViewportSize({ width: 1440, height: 900 });
  await until(C, () => !document.querySelector('#jobsList .ph-card'));
  const w1 = await place(C);
  record('on a wide screen the computer page is back: search in the list head, buttons in their old order, same night background', w1.desk && w1.search === 'jobsHead' && w1.hall === 'heroBtnRow' && w1.full === 'heroBtnRow' && w1.row === 'ส่งใบงานใหม่|ฮอลล์ 3D|สรุปใบงาน|แชททีม|เสียง / กรอบ|เต็มจอ|รีเซ็ตนับ' && !w1.phoneCard && w1.light === lightOnPhone && w1.bg === 'rgb(5, 7, 12)' && !w1.hello, J(w1));
  await C.setViewportSize({ width: 360, height: 740 });
  await until(C, () => document.querySelectorAll('#jobsList .ph-card').length === document.querySelectorAll('#jobsList > [data-job-card]').length);
  const w2 = await place(C), w3 = await seen(C), h3 = await hello(C);
  record('and back on a phone width the phone page returns complete', !w2.desk && w2.search === 'phAsk' && w2.hall === 'phTools' && w2.full === 'phTools' && w2.phoneCard && w2.hello && allSeen(w3) && h3.head === 'เหลืออีก 1 ใบ', J([w2, w3, h3]));

  await C.setViewportSize({ width: 1024, height: 1366 });
  await wait(400);
  await C.evaluate(() => scrollTo({ top: 900, behavior: 'instant' }));
  await wait(400);
  const t1 = await fade(C);
  await C.setViewportSize({ width: 1366, height: 1024 });
  await until(C, () => !document.querySelector('#jobsList .ph-card'));
  await C.setViewportSize({ width: 1024, height: 1366 });
  await until(C, () => document.querySelectorAll('#jobsList .ph-card').length > 0);
  await wait(700);
  const t2 = await fade(C);
  record('turning a tablet to the computer page and back while scrolled: the greeting is not lost', t1.y > 60 && fadeOk(t1) && fadeOk(t2), J([t1, t2]));
  await C.setViewportSize({ width: 360, height: 740 });

  // ---------- 10) opening scene -> page, reload, logout ----------
  await A.goto(mock.APP_ORIGIN + '/?intro=1', { waitUntil: 'commit' });
  const played = await until(A, () => window.jtIntroStarted && window.jtIntroBusy, null, 6000);
  await until(A, () => window.jtIntroStarted && !window.jtIntroBusy, null, 12000);
  const m0 = await seen(A);
  await wait(3600);
  const m1 = await seen(A);
  record('opening scene ends inside the page: overlay gone, then everything visible, no spark left', played && !m0.intro && allSeen(m1) && m1.fly === 0 && await A.evaluate(() => !document.getElementById('jtIntro')), J([m0, m1]));
  const hand = await A.evaluate(() => [window.__morph, window.__fly]);
  record('opening scene: its title moves into the header and its spark flies on into the greeting', hand[0] && hand[1] === 1, J(hand));
  await A.goto(mock.APP_ORIGIN + '/?intro=1', { waitUntil: 'commit' });
  await until(A, () => window.jtIntroStarted && window.jtIntroBusy, null, 6000);
  await wait(900);
  await A.evaluate(() => document.getElementById('jtIntroSkip').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })));
  const skipped = await until(A, () => !window.jtIntroBusy, null, 1500);
  await wait(3200);
  const m2 = await seen(A);
  record('skipping the opening scene also ends on the complete page', skipped && allSeen(m2) && m2.fly === 0, J(m2));
  await A.goto(mock.APP_ORIGIN + '/');
  await until(A, () => typeof currentUser !== 'undefined' && !!currentUser && document.querySelectorAll('#jobsList > [data-job-card]').length > 0);
  const r0 = await seen(A); await wait(1200); const r1 = await seen(A); await wait(1200); const r2 = await seen(A);
  // the cards may still be fading in after the loading placeholder in the first picture (that is older than this look)
  record('opening the app again (no opening scene): the page is there at once and never hides again', allSeen({ ...r0, list: 1 }) && allSeen(r1) && allSeen(r2), J([r0, r1, r2]));
  await A.evaluate(() => handleLogout());
  await until(A, () => !document.getElementById('loginScreen').classList.contains('hidden'));
  await wait(300);
  await signIn(A, 'ช่างเก่ง', 'Electrical');
  await wait(1750); // the entrance has just begun
  await A.evaluate(() => handleLogout());
  await wait(300);
  const lo = await A.evaluate(() => ({ login: !document.getElementById('loginScreen').classList.contains('hidden'), fly: document.querySelectorAll('.ph-fly, .ph-ring').length, pre: document.documentElement.classList.contains('ph-pre') }));
  record('logging out half-way through the entrance leaves nothing behind on the login page', lo.login && lo.fly === 0 && !lo.pre, J(lo));
  await flights(A);
  await signIn(A, 'ช่างเก่ง', 'Electrical');
  await until(A, () => document.querySelectorAll('#jobsList > [data-job-card]').length > 0);
  await wait(4600);
  const back = await seen(A);
  h = await hello(A);
  record('signing in: one spark flies to the greeting', await flown(A) === 1, String(await flown(A)));
  record('signing in as someone else: greeting with the new name, complete page', h.hi === 'สวัสดี ช่างเก่ง' && allSeen(back) && back.fly === 0, J([h.hi, back]));

  await A.evaluate(() => scrollTo({ top: 400, behavior: 'instant' }));
  await wait(400);
  const f1 = await fade(A);
  await A.evaluate(() => handleLogout());
  await until(A, () => !document.getElementById('loginScreen').classList.contains('hidden'));
  await wait(300);
  await signIn(A, 'ช่างเก่ง', 'Electrical');
  await wait(4600);
  const f2 = await fade(A);
  record('signing out while scrolled down and in again: the greeting is not lost', f1.y > 60 && fadeOk(f1) && fadeOk(f2), J([f1, f2]));

  // ---------- 11) reduced motion, no WebGL, no jobs, narrow phone ----------
  const mR = createMock({ indexPath }); seed(mR);
  const mE = createMock({ indexPath });
  const mN = createMock({ indexPath }); seed(mN);
  mN.db.jobs.get('wait').data.booth = 'HA11-HA12/HB3';
  mN.db.jobs.get('doing').data.booth = 'โถงทางเข้าด้านหน้า ประตู 5 ฝั่งซ้าย'; // a person may type anything here
  delete mN.db.jobs.get('off').data.createdAt; // one damaged job must not empty the list
  const R = await open('R', 'ช่างหนุ่ม', 'Electrical', { reducedMotion: 'reduce' }, mR);
  await flights(R);
  const q0 = await seen(R);
  await R.evaluate(() => acceptJob('wait'));
  await until(R, () => /กำลังทำ/.test(document.querySelector('#jobsList > [data-job-card="wait"] [data-st]')?.textContent || ''));
  await wait(900);
  record('"reduce motion" phones: all there at once, no flying spark, accepting still works', allSeen(q0) && q0.fly === 0 && await R.evaluate(() => window.__fly === 0) && (await hello(R)).p === .2, J([q0, (await hello(R)).p]));
  const d2 = await R.evaluate(() => window.__draws); await wait(1200);
  record('"reduce motion" phones: the light stands still', await R.evaluate(() => window.__draws) === d2);
  const ctxN = await context('N', { viewport: { width: 320, height: 568 } }, mN);
  await ctxN.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...a) { return /webgl/.test(k) ? null : g.call(this, k, ...a); }; });
  const N = await newPage(ctxN, 'N');
  await N.goto(mN.APP_ORIGIN + '/');
  await signIn(N, 'ช่างหนุ่ม', 'Electrical');
  record('one job without a time does not hide the others', await until(N, () => document.querySelectorAll('#jobsList > [data-job-card]').length === 6), String(await N.evaluate(() => document.querySelectorAll('#jobsList > [data-job-card]').length)));
  await wait(3600);
  await quiet(N);
  const nl = await N.evaluate(() => { document.querySelectorAll('.glass-ticket-card').forEach(c => { c.style.contentVisibility = 'visible'; }); const bad = []; document.querySelectorAll('#appHero .jt-hbtn, .ph-head, #searchInput, #jobsList .glass-ticket-card *').forEach(e => { if (e.closest('[data-rail]')) return; const r = e.getBoundingClientRect(); if (r.width && (r.right > innerWidth + 1 || r.left < -1)) bad.push((e.textContent || e.className).toString().trim().slice(0, 24)); }); return { gl: document.documentElement.classList.contains('ph-gl'), glow: getComputedStyle(document.getElementById('appScreen'), '::before').backgroundImage.includes('gradient'), wide: document.documentElement.scrollWidth - innerWidth, bad }; });
  record('small 320 px phone without WebGL: painted light instead, long booth names fit, all visible', !nl.gl && nl.glow && nl.wide <= 0 && nl.bad.length === 0 && allSeen(await seen(N)), J(nl));
  const names = await N.evaluate(() => [...document.querySelectorAll('.jt-booth-num')].map(e => [e.textContent, Math.round(parseFloat(getComputedStyle(e).fontSize)), Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).fontSize))]));
  record('booth names stay at least 20 px, very long ones wrap, normal ones keep to one line', names.length >= 5 && names.every(n => n[1] >= 20 && (n[0].length < 9 ? n[2] === 1 : n[2] <= 6)), J(names));
  await N.evaluate(() => { document.querySelectorAll('.glass-ticket-card').forEach(c => { c.style.contentVisibility = ''; }); selectCategory('รอรับใบงาน'); });
  await until(N, () => document.querySelectorAll('#jobsList > [data-job-card]').length === 3);
  await wait(900);
  await N.evaluate(() => acceptJob(document.querySelector('#jobsList > .can-swipe[data-job-card]').dataset.jobCard));
  await wait(2500);
  const hint1 = await hints(N);
  record('swipe hint moves on to the next job after the first one is accepted', hint1.shown === 1 && hint1.first && hint1.can === 2, J(hint1));
  const E = await open('E', 'มายด์', 'กลุ่ม Counter', {}, mE).catch(() => null) || (await browser.contexts().at(-1).pages())[0];
  await wait(3200);
  h = await hello(E);
  record('no jobs yet: "พร้อมรับงานแล้ว"', h.head === 'พร้อมรับงานแล้ว' && h.kind === 'none' && h.cap === 'ยังไม่มีใบงาน' && h.p === 0, J(h));

  record('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  await browser.close();
  const passed = results.filter(r => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
