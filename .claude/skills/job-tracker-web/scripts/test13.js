// Login with LINE (LIFF): the button takes the user to LINE, comes back with the LINE name and profile picture filled
// in, the user still picks a group and taps "เข้าสู่ระบบ". The LINE SDK and LINE servers are faked here (no network);
// the page gets a test LIFF ID because the real one is empty until the owner sets it. In-memory Supabase only.
const { chromium, devices } = require('playwright');
const path = require('path');
const fs = require('fs');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}
const until = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);

const TEST_LIFF = '1234567890-TestLiff';
const html = fs.readFileSync(indexPath, 'utf8');
// the real page has the owner's LIFF ID; tests serve it with a test ID, or with none
const LIFF_LINE = /const LINE_LIFF_ID = '[^']*';/;
if (!LIFF_LINE.test(html)) throw new Error('LINE_LIFF_ID line not found in index.html');
const htmlWithLiff = html.replace(LIFF_LINE, `const LINE_LIFF_ID = '${TEST_LIFF}';`);
const htmlNoLiff = html.replace(LIFF_LINE, "const LINE_LIFF_ID = '';");

// fake LIFF SDK: login goes "to LINE" and straight back with ?code=…; settings in localStorage.__fakeLine
const FAKE_SDK = `
window.liff = (function () {
  var cfg = function () { try { return JSON.parse(localStorage.getItem('__fakeLine') || '{}'); } catch (e) { return {}; } };
  var loggedIn = false;
  return {
    init: function (o) {
      window.__liffInit = (window.__liffInit || 0) + 1;
      if (!o || o.liffId !== '${TEST_LIFF}') return Promise.reject(new Error('INVALID_CONFIG: wrong liffId'));
      var p = new URLSearchParams(location.search);
      if (p.get('code') === 'okcode') localStorage.setItem('__fakeLineToken', '1');
      loggedIn = localStorage.getItem('__fakeLineToken') === '1';
      return Promise.resolve();
    },
    isLoggedIn: function () { return loggedIn; },
    isInClient: function () { return false; },
    login: function (o) {
      localStorage.setItem('__fakeLoginCalls', String(Number(localStorage.getItem('__fakeLoginCalls') || 0) + 1));
      localStorage.setItem('__fakeLoginRedirect', o && o.redirectUri || '');
      location.href = (o.redirectUri) + (cfg().cancel ? '?error=access_denied&error_description=cancel&state=s1' : '?code=okcode&state=s1&liffClientId=1234567890');
    },
    getProfile: function () {
      var c = cfg();
      return Promise.resolve({ userId: 'U123', displayName: c.name || 'สมชาย ใจดี', pictureUrl: c.pic || 'https://profile.line-scdn.net/fake-cors' });
    },
    logout: function () { localStorage.removeItem('__fakeLineToken'); loggedIn = false; localStorage.setItem('__fakeLogouts', String(Number(localStorage.getItem('__fakeLogouts') || 0) + 1)); }
  };
})();`;

async function device(browser, mock, label, opts, { liff = true, sdk = 'ok' } = {}) {
  const ctx = await browser.newContext(opts);
  await mock.attach(ctx, label);
  // the page with a test LIFF ID, or with none (later routes win over the mock's)
  await ctx.route(url => url.href.startsWith(mock.APP_ORIGIN + '/') && new URL(url.href).pathname === '/', route =>
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: liff ? htmlWithLiff : htmlNoLiff }));
  await ctx.route(/static\.line-scdn\.net\/liff\/edge\/2\/sdk\.js/, route => sdk === 'ok'
    ? route.fulfill({ status: 200, contentType: 'application/javascript', body: FAKE_SDK })
    : route.abort('connectionrefused'));
  // LINE profile pictures: one that can be copied into the app, one that cannot
  const png = await (async () => {
    const p = await ctx.newPage();
    const b64 = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 120; const g = c.getContext('2d'); g.fillStyle = '#06C755'; g.fillRect(0, 0, 120, 120); return c.toDataURL('image/png').split(',')[1]; });
    await p.close();
    return Buffer.from(b64, 'base64');
  })();
  await ctx.route(/profile\.line-scdn\.net\/fake-cors/, route => route.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: png }));
  // (Playwright answers CORS by itself, so "cannot be copied" is simulated by a picture that fails to load)
  await ctx.route(/profile\.line-scdn\.net\/fake-nocors/, route => route.abort('accessdenied'));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept().catch(() => {}));
  await page.goto(mock.APP_ORIGIN + '/');
  await page.waitForSelector('#loginScreen:not(.hidden)');
  return { ctx, page, errors };
}

const lineBox = (page) => page.evaluate(() => {
  const box = document.getElementById('lineLoginBox');
  const b = document.getElementById('lineLoginBtn').getBoundingClientRect();
  const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
  return { shown: !box.classList.contains('hidden'), h: Math.round(b.height), inside: b.left >= 0 && b.right <= innerWidth, tappable: !!hit && !!hit.closest('#lineLoginBtn') };
});

(async () => {
  const mock = createMock({ indexPath });
  const browser = await chromium.launch();

  // 1) real page (no LIFF ID yet): no LINE button, the normal login still works as before
  const N = await device(browser, mock, 'N', { ...devices['iPhone 13'] }, { liff: false });
  record('without a LIFF ID the LINE button is hidden', !(await lineBox(N.page)).shown);
  await N.ctx.close();

  // 2) phone with LINE login
  const P = await device(browser, mock, 'P', { ...devices['iPhone 13'] });
  await P.page.waitForTimeout(1200); // login intro animation
  await P.page.evaluate(() => document.getElementById('lineLoginBtn').scrollIntoView({ block: 'center' }));
  const box = await lineBox(P.page);
  record('phone: "เข้าสู่ระบบด้วย LINE" button shown, on screen and tappable', box.shown && box.h >= 44 && box.inside && box.tappable, JSON.stringify(box));
  if (process.env.SHOT_DIR) await P.page.screenshot({ path: path.join(process.env.SHOT_DIR, 'line-login-phone.png') });

  await Promise.all([P.page.waitForNavigation({ timeout: 10000 }).catch(() => null), P.page.click('#lineLoginBtn')]);
  await P.page.waitForSelector('#loginScreen:not(.hidden)');
  const back = await until(P.page, () => /ได้ชื่อและรูปจาก LINE แล้ว/.test(document.getElementById('lineLoginStatus').textContent), null, 10000);
  const form = await P.page.evaluate(() => ({
    name: document.getElementById('loginName').value,
    avatar: document.getElementById('avatarPreview').src.slice(0, 23),
    status: document.getElementById('lineLoginStatus').textContent,
    url: location.href,
    pending: localStorage.getItem('jt_line_login_pending'),
    redirect: localStorage.getItem('__fakeLoginRedirect'),
    logouts: localStorage.getItem('__fakeLogouts'),
    btnEnabled: !document.getElementById('lineLoginBtn').disabled
  }));
  if (process.env.SHOT_DIR) { await P.page.waitForTimeout(1500); await P.page.screenshot({ path: path.join(process.env.SHOT_DIR, 'line-login-filled.png') }); }
  record('back from LINE: LINE name filled in', back && form.name === 'สมชาย ใจดี', JSON.stringify(form));
  record('back from LINE: LINE profile picture copied into the app (small JPEG)', form.avatar.startsWith('data:image/jpeg;base64'), form.avatar);
  record('LINE sends the user back to this page, and the LINE codes are removed from the address', form.redirect === 'https://jt.local/' && form.url === 'https://jt.local/' && form.pending === null, `${form.redirect} → ${form.url}`);
  record('signed out of LINE right after reading the profile (shared devices)', form.logouts === '1' && form.btnEnabled);
  record('still in the login form: not logged in until a group is picked and "เข้าสู่ระบบ" is tapped', await P.page.evaluate(() => !currentUser && !document.getElementById('loginScreen').classList.contains('hidden')));

  // pick the group and log in
  await P.page.selectOption('#loginRole', 'Electrical');
  await P.page.locator('button.jt-go').last().evaluate(el => el.click());
  await P.page.waitForSelector('#appScreen:not(.hidden)');
  const user = await P.page.evaluate(() => ({ name: currentUser.name, role: currentUser.role, avatar: String(currentUser.avatar).slice(0, 23), header: document.getElementById('currentUserDisplay').textContent }));
  record('logged in with the LINE name and the chosen group', user.name === 'สมชาย ใจดี' && user.role === 'Electrical' && user.avatar.startsWith('data:image/jpeg'), JSON.stringify(user));
  const moved = await until(P.page, () => String(currentUser.avatar).startsWith('https://') && String(currentUser.avatar).includes('/avatars/'), null, 12000);
  record('LINE picture is stored like a normal profile photo (moved to Storage)', moved, await P.page.evaluate(() => String(currentUser.avatar).slice(0, 80)));

  // another device sees the LINE name and picture in the online list
  const D = await device(browser, mock, 'D', { viewport: { width: 1280, height: 900 } }, { liff: false });
  await D.page.fill('#loginName', 'แอน');
  await D.page.locator('button.jt-go').first().evaluate(el => el.click());
  await D.page.waitForSelector('#appScreen:not(.hidden)');
  const seen = await until(D.page, () => onlineUsers.some(u => u.name === 'สมชาย ใจดี' && String(u.avatar || '').startsWith('https://')), null, 15000);
  record('other device sees the LINE name and picture online', seen, JSON.stringify(await D.page.evaluate(() => onlineUsers.map(u => [u.name, String(u.avatar || '').slice(0, 30)]))));

  // reopening the app: remembered like any profile, no LINE trip needed
  await P.page.reload();
  await P.page.waitForSelector('#appScreen:not(.hidden)');
  record('reopening the app keeps the LINE name logged in', await P.page.evaluate(() => currentUser && currentUser.name === 'สมชาย ใจดี' && currentUser.role === 'Electrical'));

  // logout, then the next person uses LINE again: goes to LINE again (previous account not reused)
  await P.page.evaluate(() => handleLogout());
  await P.page.waitForSelector('#loginScreen:not(.hidden)');
  record('after logout the LINE message is cleared', await P.page.evaluate(() => document.getElementById('lineLoginStatus').classList.contains('hidden')));
  await P.page.evaluate(() => localStorage.setItem('__fakeLine', JSON.stringify({ name: 'มานี LINE', pic: 'https://profile.line-scdn.net/fake-nocors' })));
  await Promise.all([P.page.waitForNavigation({ timeout: 10000 }).catch(() => null), P.page.evaluate(() => document.getElementById('lineLoginBtn').click())]);
  await P.page.waitForSelector('#loginScreen:not(.hidden)');
  await until(P.page, () => /ได้ชื่อและรูปจาก LINE แล้ว/.test(document.getElementById('lineLoginStatus').textContent), null, 10000);
  const second = await P.page.evaluate(() => ({ calls: localStorage.getItem('__fakeLoginCalls'), name: document.getElementById('loginName').value, avatar: document.getElementById('avatarPreview').src, banner: document.getElementById('savedProfileBanner').classList.contains('hidden') }));
  record('next person: goes through LINE again and gets their own name', second.calls === '2' && second.name === 'มานี LINE', JSON.stringify(second));
  record('picture that cannot be copied: uses the LINE picture link', second.avatar === 'https://profile.line-scdn.net/fake-nocors', second.avatar);
  record('the old "remembered profile" box is hidden after LINE fills the form', second.banner);

  // cancel on the LINE page
  await P.page.evaluate(() => { localStorage.setItem('__fakeLine', JSON.stringify({ cancel: true })); document.getElementById('loginName').value = 'เดิม'; });
  await Promise.all([P.page.waitForNavigation({ timeout: 10000 }).catch(() => null), P.page.evaluate(() => document.getElementById('lineLoginBtn').click())]);
  await P.page.waitForSelector('#loginScreen:not(.hidden)');
  const cancelled = await until(P.page, () => /ยกเลิกการเข้าสู่ระบบด้วย LINE/.test(document.getElementById('lineLoginStatus').textContent), null, 10000);
  record('cancelled on the LINE page: says so, address cleaned, button usable', cancelled && await P.page.evaluate(() => location.search === '' && !document.getElementById('lineLoginBtn').disabled),
    await P.page.evaluate(() => document.getElementById('lineLoginStatus').textContent + ' | ' + location.href));
  record('no page errors (phone)', P.errors.length === 0, P.errors.join(' | '));

  // 3) LINE unreachable: clear message, normal login still possible
  const X = await device(browser, mock, 'X', { viewport: { width: 1280, height: 900 } }, { sdk: 'fail' });
  await X.page.waitForTimeout(800);
  await X.page.evaluate(() => document.getElementById('lineLoginBtn').click());
  const failMsg = await until(X.page, () => /ไม่สำเร็จ/.test(document.getElementById('lineLoginStatus').textContent));
  record('LINE unreachable: error message, button can be tapped again', failMsg && await X.page.evaluate(() => !document.getElementById('lineLoginBtn').disabled),
    await X.page.evaluate(() => document.getElementById('lineLoginStatus').textContent));
  await X.page.fill('#loginName', 'ทดสอบ');
  await X.page.locator('button.jt-go').last().evaluate(el => el.click());
  record('LINE unreachable: normal name login still works', await until(X.page, () => !document.getElementById('appScreen').classList.contains('hidden')));
  const box2 = await (async () => { await X.page.evaluate(() => handleLogout()); await X.page.waitForTimeout(500); return lineBox(X.page); })();
  record('computer: LINE button shown and tappable', box2.shown && box2.inside && box2.tappable, JSON.stringify(box2));
  if (process.env.SHOT_DIR) { await X.page.waitForTimeout(2500); await X.page.screenshot({ path: path.join(process.env.SHOT_DIR, 'line-login-pc.png') }); }
  record('no page errors (computer)', X.errors.length === 0 && D.errors.length === 0, [...X.errors, ...D.errors].join(' | '));

  await browser.close();
  const passed = results.filter(r => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
