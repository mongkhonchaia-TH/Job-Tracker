// Login page with the crew badge on a lanyard: "welcome back" and the form, the 3 group buttons, the badge that mirrors
// the name/photo/group, the photo menu, switching user and going back, the sign-in animation (flip, scan, stamp),
// logout in the middle of it, reduced motion, LINE-only mode, phones/tablet/computer layout. In-memory Supabase only.
// Run in Chromium (Android/computers) and WebKit (iPhone/iPad): JT_ENGINE=webkit bash run-tests.sh test18.js
const { chromium, devices } = require('playwright');
const path = require('path');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const IS_WK = !!chromium.__jtWebkit;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Hm1GXNAAAAAElFTkSuQmCC', 'base64');

const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function device(browser, mock, label, opts, { saved = null, reduce = false } = {}) {
  const o = { ...opts };
  if (reduce) o.reducedMotion = 'reduce';
  const ctx = await browser.newContext(o);
  await mock.attach(ctx, label);
  if (saved) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('__seeded')) { sessionStorage.setItem('__seeded', '1'); localStorage.setItem('jt_saved_profile', JSON.stringify(s)); } }, saved);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/access control|Failed to load resource/i.test(m.text())) errors.push('console.error: ' + m.text()); });
  page.on('dialog', d => d.accept());
  await page.goto(mock.APP_ORIGIN + '/');
  await page.waitForSelector('#loginScreen:not(.hidden)');
  await page.waitForTimeout(400);
  return { ctx, page, errors, label };
}

// what the login page shows right now
const look = (page) => page.evaluate(() => {
  const $ = (id) => document.getElementById(id);
  const vis = (el) => !!el && el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden';
  const ls = $('loginScreen');
  return {
    pass: $('loginCard').classList.contains('is-pass'),
    bannerShown: !$('savedProfileBanner').classList.contains('hidden'),
    bannerName: $('bannerNameRole').textContent, chip: $('bannerRoleChip').textContent,
    nameVisible: vis($('loginName')), name: $('loginName').value, role: $('loginRole').value,
    pressed: Array.from(document.querySelectorAll('#loginRoleTiles .jt-tile')).filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.dataset.role),
    thumbI: $('loginRoleTiles').style.getPropertyValue('--i'), dataRole: ls.dataset.role,
    badgeName: $('badgeName').textContent, badgeRole: $('badgeRole').textContent,
    initial: $('avatarInitial').textContent, badgeInitial: $('badgeInitial').textContent,
    avatarNone: $('avatarPreview').classList.contains('is-none'), badgeImgShown: !$('badgeImg').hidden && !!$('badgeImg').getAttribute('src'),
    switchVisible: vis($('loginSwitchBtn')), footVisible: vis($('loginSavedFoot')), backName: $('loginBackName').textContent,
    lineVisible: vis($('lineLoginBox')), errVisible: vis($('loginNameErr')),
    menuOpen: !$('avatarMenu').classList.contains('hidden'), expanded: $('avatarBtn').getAttribute('aria-expanded'),
    hidden: ls.classList.contains('hidden'), leaving: ['is-leaving', 'is-go', 'is-scan', 'is-stamp'].filter(c => ls.classList.contains(c)),
    label: document.querySelector('.jt-go-l').textContent, inert: !!ls.inert,
    swing: $('loginSwing').style.transform, bs: parseFloat(getComputedStyle(ls).getPropertyValue('--bs')) || 0,
    user: (typeof currentUser !== 'undefined' && currentUser) ? currentUser.name + '|' + currentUser.role : null,
    saved: JSON.parse(localStorage.getItem('jt_saved_profile') || 'null'),
  };
});

// every visible button/field of the login fits the screen sideways and is big enough to tap
const layout = (page) => page.evaluate(() => {
  const W = innerWidth, H = innerHeight;
  const bad = [];
  document.querySelectorAll('#loginScreen button, #loginScreen input:not(.sr-only), #loginScreen label.jt-btn2').forEach(el => {
    if (el.offsetParent === null) return;
    const r = el.getBoundingClientRect();
    if (r.width === 0) return;
    if (r.left < -1 || r.right > W + 1) bad.push(`${el.id || el.className || el.tagName} sideways ${Math.round(r.left)}-${Math.round(r.right)}`);
    if (r.height < 43.5) bad.push(`${el.id || el.textContent.trim().slice(0, 16)} only ${Math.round(r.height)}px tall`);
  });
  const go = document.querySelector('.jt-go').getBoundingClientRect();
  return { bad, overflowX: document.documentElement.scrollWidth > W + 1, goBottom: Math.round(go.bottom), H, W, docH: document.documentElement.scrollHeight };
});

async function waitFor(page, fn, arg, ms = 5000) {
  try { await page.waitForFunction(fn, arg, { timeout: ms }); return true; } catch (e) { return false; }
}

(async () => {
  const mock = createMock({ indexPath });
  const browser = await chromium.launch();
  console.log(IS_WK ? 'Engine: WebKit (iPhone/iPad)' : 'Engine: Chromium (Android/computers)');
  const IPHONE = { ...devices['iPhone 13'] };

  // ---------- 1) phone, nobody remembered: the form ----------
  const A = await device(browser, mock, 'A', IPHONE);
  const P = A.page;
  let s = await look(P);
  record('first visit: the form, no "welcome back", no switch/back buttons', !s.pass && !s.bannerShown && s.nameVisible && !s.switchVisible && !s.footVisible, JSON.stringify({ pass: s.pass, sw: s.switchVisible, foot: s.footVisible }));
  record('empty badge: "ชื่อของคุณ", "?" and the Counter group', s.badgeName === 'ชื่อของคุณ' && s.initial === '?' && s.badgeInitial === '?' && s.badgeRole === 'Counter · ส่ง / ตามงาน' && s.dataRole === 'กลุ่ม Counter');
  let L = await layout(P);
  record('phone form: nothing sticks out, every button/field ≥44px tall, login button on screen', !L.overflowX && L.bad.length === 0 && L.goBottom <= L.H, JSON.stringify(L));

  // group buttons <-> hidden select
  await P.tap('#loginRoleTiles .jt-tile[data-role="Electrical"]');
  s = await look(P);
  record('tap "Electrical": group saved, button lit, badge and colours follow', s.role === 'Electrical' && s.pressed.join() === 'Electrical' && s.thumbI === '1' && s.dataRole === 'Electrical' && s.badgeRole === 'Electrical · รับ / ปิดงาน', JSON.stringify({ role: s.role, pressed: s.pressed, i: s.thumbI }));
  await P.selectOption('#loginRole', 'ผู้เยี่ยมชม');
  s = await look(P);
  record('group set in the hidden list (old way): buttons and badge follow', s.pressed.join() === 'ผู้เยี่ยมชม' && s.thumbI === '2' && s.badgeRole === 'ผู้เยี่ยมชม · ดูอย่างเดียว');
  const roleA11y = await P.evaluate(() => ({ hidden: document.getElementById('loginRole').getAttribute('aria-hidden'), tab: document.getElementById('loginRole').tabIndex, group: document.getElementById('loginRoleTiles').getAttribute('role') }));
  record('screen readers use the 3 buttons (the hidden list is skipped)', roleA11y.hidden === 'true' && roleA11y.tab === -1 && roleA11y.group === 'group', JSON.stringify(roleA11y));

  // empty name
  await P.tap('button.jt-go');
  await P.waitForTimeout(300);
  s = await look(P);
  record('login with no name: error shown, still on the login page', s.errVisible && !s.user && !s.hidden);
  await P.fill('#loginName', 'ก๊อฟ');
  s = await look(P);
  record('typing a name: error goes away, badge shows the name and its first letter', !s.errVisible && s.badgeName === 'ก๊อฟ' && /^ก/.test(s.initial) && s.initial === s.badgeInitial, JSON.stringify({ i: s.initial }));
  record('Thai first letter keeps its tone mark (ก๊) where the browser can split letters', await P.evaluate(() => !(window.Intl && Intl.Segmenter) || document.getElementById('avatarInitial').textContent === 'ก๊'));

  // badge: drag swings it, it settles and stops
  const bb = await P.locator('#loginBadge').boundingBox();
  await P.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await P.mouse.down();
  for (let i = 1; i <= 6; i++) await P.mouse.move(bb.x + bb.width / 2 + i * 12, bb.y + bb.height / 2);
  const during = (await look(P)).swing;
  await P.mouse.up();
  await P.waitForTimeout(200);
  record('dragging the badge swings it (at most ±12°)', /rotate\((-?[\d.]+)rad\)/.test(during) && Math.abs(parseFloat(/rotate\((-?[\d.]+)rad\)/.exec(during)[1])) <= 0.2095, during);
  const settled = await waitFor(P, () => document.getElementById('loginSwing').style.transform === '', null, 7000);
  record('badge comes to rest by itself and stops moving', settled);
  const quiet = await P.evaluate(() => new Promise(res => { const a = document.getElementById('loginSwing').style.transform; setTimeout(() => res(a === document.getElementById('loginSwing').style.transform), 500); }));
  record('at rest nothing keeps redrawing the badge', quiet);
  await P.tap('#loginBadge');
  await P.waitForTimeout(120);
  record('tapping the badge makes it swing', (await look(P)).swing !== '');

  // photo menu
  await P.tap('#avatarBtn');
  s = await look(P);
  record('tap the round photo: "ถ่ายรูป / เลือกรูป" menu opens', s.menuOpen && s.expanded === 'true');
  await P.tap('.jt-login-top');
  s = await look(P);
  record('tap somewhere else: menu closes', !s.menuOpen && s.expanded === 'false');
  await P.tap('#avatarBtn');
  await P.keyboard.press('Escape');
  s = await look(P);
  record('Escape closes the menu', !s.menuOpen);
  const menuFit = await P.evaluate(() => { const m = document.getElementById('avatarMenu'); m.classList.remove('hidden'); const r = m.getBoundingClientRect(); m.classList.add('hidden'); return r.right <= innerWidth && r.left >= 0; });
  record('photo menu fits on the phone screen', menuFit);
  await P.tap('#avatarBtn');
  await P.setInputFiles('#loginAvatarInput', { name: 'me.png', mimeType: 'image/png', buffer: PNG });
  const gotPhoto = await waitFor(P, () => /^data:image\/(jpeg|png|webp)/.test(document.getElementById('avatarPreview').getAttribute('src')), null, 5000);
  await P.waitForTimeout(300);
  s = await look(P);
  record('picked photo: shown in the circle and on the badge, menu closed', gotPhoto && !s.avatarNone && s.badgeImgShown && !s.menuOpen, JSON.stringify({ none: s.avatarNone, img: s.badgeImgShown, menu: s.menuOpen }));

  // sign in: app at once, badge flips, scan, stamp, then gone
  await P.tap('button.jt-go');
  await P.waitForTimeout(80);
  const t0 = await P.evaluate(() => ({ app: !document.getElementById('appScreen').classList.contains('hidden'), leaving: document.getElementById('loginScreen').classList.contains('is-leaving'), label: document.querySelector('.jt-go-l').textContent }));
  record('sign in: the app is ready underneath at once, the login plays its exit on top', t0.app && t0.leaving && t0.label === 'กำลังสแกนบัตร…', JSON.stringify(t0));
  await P.waitForTimeout(420);
  await waitFor(P, () => getComputedStyle(document.querySelector('.jt-bback')).visibility === 'visible', null, 2500); // slow machines turn it a little later
  const flip = await P.evaluate(() => ({ front: getComputedStyle(document.querySelector('.jt-bfront')).visibility, back: getComputedStyle(document.querySelector('.jt-bback')).visibility, through: getComputedStyle(document.getElementById('loginScreen')).pointerEvents }));
  record('the badge is turned over: back side showing (works on iPhone too)', flip.front === 'hidden' && flip.back === 'visible', JSON.stringify(flip));
  record('taps go through to the app while the exit plays', flip.through === 'none');
  await P.waitForTimeout(300);
  s = await look(P);
  record('visitor: stamp and button say "เข้าระบบแล้ว" (not "on shift")', s.leaving.includes('is-stamp') && s.label === 'เข้าระบบแล้ว ✓' && await P.evaluate(() => document.getElementById('badgeStamp').textContent === 'เข้าระบบแล้ว'), JSON.stringify({ l: s.leaving, label: s.label }));
  const stampBox = await P.evaluate(async () => {
    // the stamp lands from 1.5x its size: measure it once it has landed (a slow machine is still on the way here)
    const s = document.getElementById('badgeStamp'), until = performance.now() + 900;
    while (performance.now() < until && s.getAnimations().some(a => a.playState === 'running')) await new Promise(r => requestAnimationFrame(r));
    const r = (id) => { const b = document.getElementById(id).getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); };
    const t = r('badgeBackText'), m = r('badgeStamp'), c = (() => { const b = document.querySelector('.jt-bback').getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); })();
    return { t, m, c, overlap: !(t[3] <= m[1] || m[3] <= t[1] || t[2] <= m[0] || m[2] <= t[0]), inside: m[1] >= c[1] && m[3] <= c[3] };
  });
  record('the stamp does not cover the words on the back of the badge, and stays on the badge', !stampBox.overlap && stampBox.inside, JSON.stringify(stampBox));
  const gone = await waitFor(P, () => document.getElementById('loginScreen').classList.contains('hidden'), null, 3000);
  s = await look(P);
  record('login page gone after the exit, everything put back for next time', gone && s.leaving.length === 0 && s.label === 'เข้าสู่ระบบ' && !s.inert, JSON.stringify({ l: s.leaving, label: s.label }));
  record('logged in with the typed name and the chosen group; remembered on the device', s.user === 'ก๊อฟ|ผู้เยี่ยมชม' && s.saved && s.saved.name === 'ก๊อฟ' && s.saved.role === 'ผู้เยี่ยมชม' && /^data:image/.test(s.saved.avatar || ''));
  const savedAvatar = s.saved.avatar;

  // logout -> welcome back
  await P.evaluate(() => handleLogout());
  await P.waitForSelector('#loginScreen:not(.hidden)');
  await P.waitForTimeout(500);
  s = await look(P);
  record('after logout: "welcome back" with the name and group, the form is hidden', s.pass && s.bannerShown && s.bannerName === 'ก๊อฟ' && s.chip === 'ผู้เยี่ยมชม' && !s.nameVisible && s.switchVisible && !s.footVisible, JSON.stringify({ pass: s.pass, n: s.bannerName, chip: s.chip, nameVis: s.nameVisible }));
  record('badge shows the remembered person and photo', s.badgeName === 'ก๊อฟ' && s.badgeImgShown && s.dataRole === 'ผู้เยี่ยมชม');
  L = await layout(P);
  record('phone "welcome back": fits, buttons ≥44px, login button on screen', !L.overflowX && L.bad.length === 0 && L.goBottom <= L.H, JSON.stringify(L));
  const bsPass = s.bs;

  // switch user -> empty form, remembered person kept
  await P.tap('#loginSwitchBtn');
  await P.waitForTimeout(500);
  s = await look(P);
  record('"ไม่ใช่ฉัน · เปลี่ยนผู้ใช้": empty form, plain photo, "← กลับไปใช้ ก๊อฟ" shown', !s.pass && s.nameVisible && s.name === '' && s.avatarNone && !s.badgeImgShown && s.badgeName === 'ชื่อของคุณ' && s.footVisible && s.backName === 'ก๊อฟ', JSON.stringify({ name: s.name, none: s.avatarNone, foot: s.footVisible }));
  record('switching does not forget the remembered person', s.saved && s.saved.name === 'ก๊อฟ' && s.saved.avatar === savedAvatar);
  record('the badge gets smaller on the phone to make room for the form', s.bs < bsPass && s.bs >= 0.35, `${bsPass} -> ${s.bs}`);
  await P.tap('#avatarBtn');
  await P.setInputFiles('#loginAvatarInput', { name: 'other.png', mimeType: 'image/png', buffer: PNG });
  await waitFor(P, () => !document.getElementById('avatarPreview').classList.contains('is-none'), null, 5000);
  s = await look(P);
  record('a new person picking a photo does not change the remembered person\'s photo', s.saved.avatar === savedAvatar);
  await P.tap('#loginBackBtn');
  await P.waitForTimeout(400);
  s = await look(P);
  record('"← กลับไปใช้ ก๊อฟ": back to welcome back with ก๊อฟ, the photo and the group', s.pass && s.name === 'ก๊อฟ' && s.role === 'ผู้เยี่ยมชม' && s.badgeImgShown && s.bannerName === 'ก๊อฟ');

  // new person signs in
  await P.tap('#loginSwitchBtn');
  await P.fill('#loginName', 'แอน');
  await P.tap('#loginRoleTiles .jt-tile[data-role="กลุ่ม Counter"]');
  await P.tap('button.jt-go');
  await waitFor(P, () => typeof currentUser !== 'undefined' && currentUser && currentUser.name === 'แอน', null, 4000);
  s = await look(P);
  record('a new person signs in after "switch user"; now remembered instead', s.user === 'แอน|กลุ่ม Counter' && s.saved.name === 'แอน');

  // logout in the middle of the exit animation
  await P.waitForTimeout(2000);
  await P.evaluate(() => handleLogout());
  await P.waitForSelector('#loginScreen:not(.hidden)');
  await P.waitForTimeout(300);
  await P.tap('button.jt-go');
  await P.waitForTimeout(250);
  await P.evaluate(() => handleLogout());
  await P.waitForTimeout(2200);
  s = await look(P);
  record('logout during the exit: login page back to normal and stays', !s.hidden && s.leaving.length === 0 && s.label === 'เข้าสู่ระบบ' && !s.inert && !s.user, JSON.stringify({ hidden: s.hidden, l: s.leaving, label: s.label, user: s.user }));
  const usable = await P.evaluate(() => { const r = document.querySelector('.jt-go').getBoundingClientRect(); const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!(el && el.closest('.jt-go')); });
  record('...and its buttons can be tapped again', usable);

  // forget the remembered person
  await P.tap('#loginSwitchBtn');
  await P.tap('#loginSavedFoot .jt-forget');
  await P.waitForTimeout(200);
  s = await look(P);
  record('"ลืมชื่อในเครื่องนี้": remembered person removed, no back button', !s.saved && !s.footVisible && !s.pass);

  // rotate the phone
  const bsBefore = (await look(P)).bs;
  await P.setViewportSize({ width: 844, height: 390 });
  await P.waitForTimeout(600);
  L = await layout(P);
  s = await look(P);
  record('phone turned sideways: nothing sticks out, badge resized', !L.overflowX && L.bad.length === 0 && s.bs !== bsBefore, JSON.stringify({ L, bs: s.bs }));
  await P.setViewportSize({ width: 390, height: 664 });
  record('phone page: no errors', A.errors.length === 0, A.errors.slice(0, 5).join(' | '));
  await A.ctx.close();

  // ---------- 2) small iPhone (SE): both states fit ----------
  const SE = await device(browser, mock, 'SE', { ...devices['iPhone SE'] }, { saved: { name: 'ก๊อฟ', role: 'Electrical', avatar: '', savedAt: Date.now() } });
  L = await layout(SE.page);
  record('iPhone SE welcome back: login button on screen, fits', L.goBottom <= L.H && !L.overflowX && L.bad.length === 0, JSON.stringify(L));
  await SE.page.tap('#loginSwitchBtn');
  await SE.page.waitForTimeout(600);
  L = await layout(SE.page);
  record('iPhone SE form: login button on screen, fits', L.goBottom <= L.H && !L.overflowX && L.bad.length === 0, JSON.stringify(L));
  record('iPhone SE: no errors', SE.errors.length === 0, SE.errors.join(' | '));
  await SE.ctx.close();

  // ---------- 3) remembered photo link that no longer loads ----------
  const BR = await device(browser, mock, 'BR', IPHONE, { saved: { name: 'บิ๊ก', role: 'กลุ่ม Counter', avatar: 'https://profile.line-scdn.net/gone.jpg', savedAt: Date.now() } });
  await waitFor(BR.page, () => document.getElementById('avatarPreview').classList.contains('is-none'), null, 6000);
  s = await look(BR.page);
  record('photo that cannot load: first letter shown instead (no broken picture)', s.avatarNone && !s.badgeImgShown && s.badgeInitial === 'บิ๊' || (s.avatarNone && !s.badgeImgShown && /^บ/.test(s.badgeInitial)), JSON.stringify({ none: s.avatarNone, img: s.badgeImgShown, i: s.badgeInitial }));
  await BR.ctx.close();

  // ---------- 4) very long name ----------
  const LN = await device(browser, mock, 'LN', IPHONE, { saved: { name: 'สมชายผู้ยิ่งใหญ่แห่งบูธไฟฟ้าฮอลล์ห้าหกเจ็ดแปด', role: 'Electrical', avatar: '', savedAt: Date.now() } });
  L = await layout(LN.page);
  const longOk = await LN.page.evaluate(() => { const c = document.getElementById('loginCard').getBoundingClientRect(); const n = document.getElementById('bannerNameRole').getBoundingClientRect(); return c.right <= innerWidth && n.right <= c.right && n.left >= c.left; });
  record('very long name: wraps inside the box, nothing sticks out', longOk && !L.overflowX, JSON.stringify(L));
  await LN.ctx.close();

  // ---------- 5) computer: side by side, keyboard ----------
  const D = await device(browser, mock, 'D', { viewport: { width: 1280, height: 800 } });
  const side = await D.page.evaluate(() => { const b = document.getElementById('loginBadge').getBoundingClientRect(), c = document.getElementById('loginCard').getBoundingClientRect(); return b.right < c.left && c.top > 0 && c.bottom < innerHeight; });
  record('computer: badge on the left, login box on the right, all on screen', side);
  await D.page.focus('#loginName');
  await D.page.keyboard.type('Big');
  await D.page.keyboard.press('Tab'); // -> first group button
  const firstTile = await D.page.evaluate(() => document.activeElement && document.activeElement.dataset.role);
  await D.page.keyboard.press('Tab');
  await D.page.keyboard.press('Enter');
  s = await look(D.page);
  record('keyboard: Tab reaches the group buttons, Enter picks one', firstTile === 'กลุ่ม Counter' && s.role === 'Electrical', JSON.stringify({ firstTile, role: s.role }));
  await D.page.focus('#loginName');
  await D.page.keyboard.press('Enter');
  await waitFor(D.page, () => typeof currentUser !== 'undefined' && currentUser, null, 3000);
  s = await look(D.page);
  record('keyboard: Enter in the name box signs in', s.user === 'Big|Electrical');
  record('computer: no errors', D.errors.length === 0, D.errors.join(' | '));
  await D.ctx.close();

  // ---------- 6) reduced motion ----------
  const R = await device(browser, mock, 'R', IPHONE, { reduce: true });
  const rb = await R.page.locator('#loginBadge').boundingBox();
  await R.page.mouse.move(rb.x + 50, rb.y + 50); await R.page.mouse.down(); await R.page.mouse.move(rb.x + 120, rb.y + 50);
  const rSwing = (await look(R.page)).swing;
  await R.page.mouse.up();
  record('reduced motion: badge does not swing', rSwing === '');
  await R.page.fill('#loginName', 'นิ่ง');
  await R.page.tap('button.jt-go');
  await R.page.waitForTimeout(150);
  s = await look(R.page);
  record('reduced motion: login page closes at once, no flip', s.hidden && s.leaving.length === 0 && s.user === 'นิ่ง|กลุ่ม Counter');
  await R.ctx.close();

  // ---------- 7) LINE-only (as on the real site) ----------
  const lineMock = createMock({ indexPath, keepLine: true });
  const N = await device(browser, lineMock, 'N', IPHONE);
  s = await look(N.page);
  const ro = await N.page.evaluate(() => ({ ro: document.getElementById('loginName').readOnly, ph: document.getElementById('loginName').placeholder }));
  record('LINE-only: LINE button shown, name comes from LINE (read-only, short hint)', s.lineVisible && ro.ro && ro.ph === 'กดปุ่ม LINE ก่อน', JSON.stringify(ro));
  L = await layout(N.page);
  record('LINE-only form on the phone: fits, login button on screen', !L.overflowX && L.bad.length === 0 && L.goBottom <= L.H, JSON.stringify(L));
  await N.page.tap('button.jt-go');
  await N.page.waitForTimeout(250);
  s = await look(N.page);
  const focusLine = await N.page.evaluate(() => document.activeElement && document.activeElement.id);
  record('LINE-only: login without LINE first is refused and points to the LINE button', s.errVisible && !s.user && focusLine === 'lineLoginBtn', focusLine);
  await N.page.evaluate(() => applyLineProfileData('ลีน่า ในไลน์', ''));
  await N.page.waitForTimeout(300);
  s = await look(N.page);
  record('LINE name arrives: shown in the box and on the badge', s.name === 'ลีน่า ในไลน์' && s.badgeName === 'ลีน่า ในไลน์' && !s.errVisible);
  await N.page.tap('#loginRoleTiles .jt-tile[data-role="Electrical"]');
  await N.page.tap('button.jt-go');
  await waitFor(N.page, () => typeof currentUser !== 'undefined' && currentUser, null, 3000);
  s = await look(N.page);
  record('LINE-only: signs in with the LINE name and the chosen group', s.user === 'ลีน่า ในไลน์|Electrical');
  await N.page.waitForTimeout(1800);
  await N.page.evaluate(() => handleLogout());
  await N.page.waitForSelector('#loginScreen:not(.hidden)');
  await N.page.waitForTimeout(400);
  s = await look(N.page);
  record('LINE-only: welcome back with the LINE name (no LINE button needed)', s.pass && s.bannerName === 'ลีน่า ในไลน์' && !s.lineVisible && s.switchVisible);
  await N.page.tap('#loginSwitchBtn');
  await N.page.waitForTimeout(300);
  s = await look(N.page);
  const lv = await N.page.evaluate(() => lineVerifiedName);
  record('LINE-only switch user: LINE button back, the old LINE name cannot be used', !s.pass && s.lineVisible && s.name === '' && lv === '');
  await N.page.tap('button.jt-go');
  await N.page.waitForTimeout(250);
  record('...login refused until the new person uses LINE', !(await look(N.page)).user);
  await N.page.tap('#loginBackBtn');
  await N.page.waitForTimeout(300);
  await N.page.tap('button.jt-go');
  await waitFor(N.page, () => typeof currentUser !== 'undefined' && currentUser, null, 3000);
  record('LINE-only: "back" then sign in as the remembered LINE person', (await look(N.page)).user === 'ลีน่า ในไลน์|Electrical');
  record('LINE-only page: no errors', N.errors.length === 0, N.errors.join(' | '));
  await N.ctx.close();

  // the hint in the name box fits on a narrow phone (320 px), not cut off
  const NS = await device(browser, lineMock, 'NS', { ...devices['iPhone SE'] });
  const fit = await NS.page.evaluate(() => {
    const inp = document.getElementById('loginName'); const cs = getComputedStyle(inp);
    const c = document.createElement('canvas').getContext('2d'); c.font = cs.font;
    return { text: Math.ceil(c.measureText(inp.placeholder).width), room: Math.floor(inp.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) };
  });
  record('LINE-only hint fits in the name box on a 320 px phone', fit.text <= fit.room, JSON.stringify(fit));
  await NS.ctx.close();

  // ---------- 8) found in an independent review ----------
  const RV = await device(browser, lineMock, 'R', IPHONE, { saved: { name: 'เก่ง', role: 'Electrical', avatar: '', savedAt: Date.now(), line: true } });
  const RP = RV.page;
  s = await look(RP);
  const chipFont = await RP.evaluate(() => { const c = getComputedStyle(document.getElementById('bannerRoleBtn')); return c.fontSize + ' ' + c.fontWeight; });
  record('group chip keeps its small bold text (13px, 600)', chipFont === '13px 600', chipFont);
  record('Thai name starting with a front vowel: first letter is readable ("เก่" not "เ")', s.pass && s.badgeInitial === 'เก่' && s.initial === 'เก่', s.badgeInitial);
  // a remembered person changes group without LINE again
  await RP.tap('#bannerRoleBtn');
  await RP.waitForTimeout(300);
  const picker = await RP.evaluate(() => ({ tiles: document.getElementById('loginRoleTiles').offsetParent !== null, line: document.getElementById('lineLoginBox').offsetParent !== null, name: document.getElementById('loginName').offsetParent !== null, exp: document.getElementById('bannerRoleBtn').getAttribute('aria-expanded'), focus: document.activeElement && document.activeElement.dataset.role }));
  record('remembered person: "เปลี่ยนกลุ่ม" shows only the group buttons', picker.tiles && !picker.line && !picker.name && picker.exp === 'true' && picker.focus === 'Electrical', JSON.stringify(picker));
  L = await layout(RP);
  record('...fits the phone, buttons ≥44px, login button on screen', !L.overflowX && L.bad.length === 0 && L.goBottom <= L.H, JSON.stringify(L));
  await RP.tap('#loginRoleTiles .jt-tile[data-role="กลุ่ม Counter"]');
  await RP.waitForTimeout(200);
  s = await look(RP);
  record('...picking Counter updates the chip and the badge', s.pass && s.chip === 'Counter' && s.role === 'กลุ่ม Counter' && s.badgeRole === 'Counter · ส่ง / ตามงาน');
  await RP.tap('button.jt-go');
  await waitFor(RP, () => typeof currentUser !== 'undefined' && currentUser, null, 3000);
  s = await look(RP);
  record('...and signs in as the same LINE person with the new group (no LINE again)', s.user === 'เก่ง|กลุ่ม Counter' && s.saved.role === 'กลุ่ม Counter');
  await RP.waitForTimeout(1800);
  await RP.evaluate(() => handleLogout());
  await RP.waitForSelector('#loginScreen:not(.hidden)');
  await RP.waitForTimeout(400);
  // coming back from LINE on a phone that remembers someone else: LINE's messages are seen, not the old person's card
  await RP.evaluate(() => setLineStatus('กำลังรับชื่อและรูปจาก LINE...', 'busy'));
  await RP.waitForTimeout(250);
  s = await look(RP);
  const st = await RP.evaluate(() => { const e = document.getElementById('lineLoginStatus'); return { vis: e.offsetParent !== null, text: e.textContent }; });
  record('LINE is answering: its message is shown and the remembered person\'s card is not', !s.pass && st.vis && /กำลังรับ/.test(st.text), JSON.stringify({ pass: s.pass, st }));
  await RP.evaluate(() => setLineStatus('ยกเลิกการเข้าสู่ระบบด้วย LINE แล้ว', 'error'));
  await RP.waitForTimeout(200);
  const wrong = await RP.evaluate(() => ({ name: document.getElementById('loginName').value, lv: lineVerifiedName, badge: document.getElementById('badgeName').textContent, img: document.getElementById('avatarPreview').getAttribute('src') === DEFAULT_AVATAR_SVG }));
  record('LINE cancelled/failed: the remembered person\'s name and photo are not left in the form (no sign-in as the wrong person)', wrong.name === '' && wrong.lv === '' && wrong.badge !== 'เก่ง' && wrong.img, JSON.stringify(wrong));
  await RP.tap('button.jt-go');
  await RP.waitForTimeout(400);
  record('...pressing เข้าสู่ระบบ then does not sign in', await RP.evaluate(() => !(typeof currentUser !== 'undefined' && currentUser)));
  // switch: focus moves to the LINE button (the pressed button is gone)
  await RP.evaluate(() => { setLineStatus(''); backToSavedProfile(); });
  await RP.waitForTimeout(300);
  const fBack = await RP.evaluate(() => document.activeElement && document.activeElement.classList.contains('jt-go'));
  await RP.tap('#loginSwitchBtn');
  await RP.waitForTimeout(300);
  const fSwitch = await RP.evaluate(() => document.activeElement && document.activeElement.id);
  await RP.tap('#loginBackBtn'); await RP.waitForTimeout(300);
  await RP.tap('#bannerRoleBtn'); await RP.waitForTimeout(200);
  const axOpen = await RP.evaluate(() => document.getElementById('bannerRoleBtn').getAttribute('aria-expanded'));
  await RP.tap('#loginSwitchBtn'); await RP.waitForTimeout(250);
  await RP.tap('#loginBackBtn'); await RP.waitForTimeout(300);
  const ax = await RP.evaluate(() => ({ exp: document.getElementById('bannerRoleBtn').getAttribute('aria-expanded'), role: document.getElementById('loginCard').classList.contains('is-role') }));
  record('group picker closed by "not me" then "back": screen readers hear "collapsed"', axOpen === 'true' && ax.exp === 'false' && !ax.role, JSON.stringify({ axOpen, ...ax }));
  await RP.tap('#loginSwitchBtn'); await RP.waitForTimeout(300);
  record('focus follows: after "not me" to the LINE button, after "back" to the login button', fSwitch === 'lineLoginBtn' && fBack, `switch ${fSwitch}, back ${fBack}`);
  const foot = await RP.evaluate(() => { const b = document.getElementById('loginBackBtn').getBoundingClientRect(), f = document.querySelector('.jt-forget').getBoundingClientRect(); return { sameRow: Math.abs(b.top - f.top) < 4, left: b.left < f.left }; });
  record('"← กลับไปใช้" and "ลืมชื่อในเครื่องนี้" sit side by side', foot.sameRow && foot.left, JSON.stringify(foot));
  // new person filled in, then forgets the old one: the new person's form stays
  await RP.evaluate(() => applyLineProfileData('ใหม่', ''));
  await RP.tap('#loginRoleTiles .jt-tile[data-role="Electrical"]');
  await RP.waitForTimeout(200);
  await RP.tap('.jt-forget');
  await RP.waitForTimeout(300);
  s = await look(RP);
  const lv2 = await RP.evaluate(() => lineVerifiedName);
  record('"ลืมชื่อในเครื่องนี้" while a new person is filling in: old person forgotten, new form kept', !s.saved && s.name === 'ใหม่' && lv2 === 'ใหม่' && s.role === 'Electrical' && !s.footVisible, JSON.stringify({ saved: s.saved, name: s.name, role: s.role, foot: s.footVisible }));
  record('review checks: no errors', RV.errors.length === 0, RV.errors.join(' | '));
  await RV.ctx.close();

  // an old or broken saved group: the hidden list and the buttons agree (Counter)
  const B2 = await device(browser, mock, 'B2', IPHONE, { saved: { name: 'บี', role: 'ช่างไฟ', avatar: '', savedAt: Date.now() } });
  s = await look(B2.page);
  record('broken saved group: falls back to Counter everywhere (no sign-in with no group)', s.role === 'กลุ่ม Counter' && s.pressed.join() === 'กลุ่ม Counter' && s.chip === 'Counter', JSON.stringify({ role: s.role, pressed: s.pressed }));
  await B2.ctx.close();

  await browser.close();
  const fails = results.filter(r => !r.ok);
  console.log(`\n${results.length - fails.length}/${results.length} passed`);
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
