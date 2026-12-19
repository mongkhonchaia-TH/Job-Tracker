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
      // opened as https://liff.line.me/<id>?x=…: LINE first loads the page with liff.state, then LIFF moves to the real address
      if (p.get('liff.state')) { location.replace(location.origin + location.pathname + p.get('liff.state')); return new Promise(function () {}); }
      if (p.get('code') === 'okcode') localStorage.setItem('__fakeLineToken', '1');
      loggedIn = !!cfg().inClient || localStorage.getItem('__fakeLineToken') === '1';
      return Promise.resolve();
    },
    isLoggedIn: function () { return loggedIn; },
    isInClient: function () { return !!cfg().inClient; },
    closeWindow: function () { localStorage.setItem('__fakeClosed', '1'); },
    login: function (o) {
      localStorage.setItem('__fakeLoginCalls', String(Number(localStorage.getItem('__fakeLoginCalls') || 0) + 1));
      localStorage.setItem('__fakeLoginRedirect', o && o.redirectUri || '');
      var sep = o.redirectUri.indexOf('?') >= 0 ? '&' : '?';
      location.href = o.redirectUri + sep + (cfg().cancel ? 'error=access_denied&error_description=cancel&state=s1' : 'code=okcode&state=s1&liffClientId=1234567890');
    },
    getProfile: function () {
      var c = cfg();
      return Promise.resolve({ userId: 'U123', displayName: c.name || 'สมชาย ใจดี', pictureUrl: c.pic || 'https://profile.line-scdn.net/fake-cors' });
    },
    logout: function () { localStorage.removeItem('__fakeLineToken'); loggedIn = false; localStorage.setItem('__fakeLogouts', String(Number(localStorage.getItem('__fakeLogouts') || 0) + 1)); }
  };
})();`;

async function device(browser, mock, label, opts, { liff = true, sdk = 'ok', standalone = false, line = null, start = '/' } = {}) {
  const ctx = await browser.newContext(opts);
  await mock.attach(ctx, label);
  // iPhone app opened from the home-screen icon
  if (standalone) await ctx.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true }));
  // settings of the fake LINE (e.g. running inside the LINE app) before the page loads
  if (line) await ctx.addInitScript((c) => localStorage.setItem('__fakeLine', c), JSON.stringify(line));
  // https://liff.line.me/… : the real one opens the LINE app; here it only records the address
  ctx.lineOpened = [];
  await ctx.route(/^https:\/\/liff\.line\.me\//, route => { ctx.lineOpened.push(route.request().url()); return route.fulfill({ status: 200, contentType: 'text/html', body: '<p>LINE</p>' }); });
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
  await page.goto(mock.APP_ORIGIN + start);
  if (start === '/') await page.waitForSelector('#loginScreen:not(.hidden)');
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
  // LINE only: a typed name cannot be used (even if put into the box by a script)
  await X.page.evaluate(() => { document.getElementById('loginName').value = 'ทดสอบ'; });
  await X.page.locator('button.jt-go').last().evaluate(el => el.click());
  await X.page.waitForTimeout(800);
  const xRefused = await X.page.evaluate(() => ({ loggedIn: !!currentUser, err: !document.getElementById('loginNameErr').classList.contains('hidden') && document.getElementById('loginNameErr').textContent }));
  record('LINE only: without LINE the login is refused with a message', !xRefused.loggedIn && /เข้าสู่ระบบด้วย LINE/.test(xRefused.err || ''), JSON.stringify(xRefused));
  const box2 = await lineBox(X.page);
  record('computer: LINE button shown and tappable', box2.shown && box2.inside && box2.tappable, JSON.stringify(box2));
  if (process.env.SHOT_DIR) { await X.page.waitForTimeout(2500); await X.page.screenshot({ path: path.join(process.env.SHOT_DIR, 'line-login-pc.png') }); }
  record('no page errors (computer)', X.errors.length === 0 && D.errors.length === 0, [...X.errors, ...D.errors].join(' | '));


  // 4) iPhone app on the home screen: LINE's answer goes to Safari, not the app, so the LINE page leaves
  //    the name and picture in the database under a random code and the app picks them up
  const I = await device(browser, mock, 'I', { ...devices['iPhone 13'] }, { standalone: true });
  await I.page.waitForTimeout(800);
  await I.page.evaluate(() => document.getElementById('lineLoginBtn').click());
  await until(I.page, () => /อนุญาต/.test(document.getElementById('lineLoginStatus').textContent));
  await I.page.waitForTimeout(500);
  const opened = I.ctx.lineOpened[0] || '';
  const token = (opened.match(/jt_handoff=([A-Za-z0-9_-]+)/) || [])[1] || '';
  const iState = await I.page.evaluate(() => ({ url: location.href, status: document.getElementById('lineLoginStatus').textContent, btn: !document.getElementById('lineLoginBtn').disabled, saved: localStorage.getItem('jt_line_handoff') }));
  record('iPhone home-screen app: opens LINE (liff.line.me) with a random code and stays on its login page',
    opened.startsWith(`https://liff.line.me/${TEST_LIFF}?jt_handoff=`) && token.length >= 20 && iState.url === 'https://jt.local/' && iState.btn && iState.saved.includes(token), JSON.stringify({ opened, ...iState }));

  // the page inside the LINE app (own storage, already signed in to LINE)
  const L = await device(browser, mock, 'L', { ...devices['iPhone 13'] }, { line: { inClient: true, name: 'ลีน่า ในไลน์', pic: 'https://profile.line-scdn.net/fake-cors' }, start: '/?liff.state=' + encodeURIComponent('?jt_handoff=' + token) });
  const lDone = await until(L.page, () => /ส่งชื่อและรูปให้แอปแล้ว/.test(document.getElementById('lineHandoffScreen')?.textContent || ''), null, 12000);
  const lState = await L.page.evaluate(() => ({ text: document.getElementById('lineHandoffScreen').textContent, close: !!document.getElementById('lineHandoffBtn'), inApp: !!currentUser || !document.getElementById('appScreen').classList.contains('hidden'), url: location.href }));
  record('inside LINE: sends name and picture, says "go back to the app", does not open the app there', lDone && lState.close && !lState.inApp && lState.url === 'https://jt.local/', JSON.stringify(lState));
  if (process.env.SHOT_DIR) await L.page.screenshot({ path: path.join(process.env.SHOT_DIR, 'line-handoff-in-line.png') });
  await L.page.click('#lineHandoffBtn');
  record('inside LINE: "ปิดหน้านี้" closes the LINE window', await L.page.evaluate(() => localStorage.getItem('__fakeClosed') === '1'));

  // back in the home-screen app: picked up automatically
  const iDone = await until(I.page, () => /ได้ชื่อและรูปจาก LINE แล้ว/.test(document.getElementById('lineLoginStatus').textContent), null, 8000);
  const iForm = await I.page.evaluate(() => ({ name: document.getElementById('loginName').value, avatar: document.getElementById('avatarPreview').src.slice(0, 23), saved: localStorage.getItem('jt_line_handoff') }));
  record('back in the app: LINE name and picture filled in by themselves', iDone && iForm.name === 'ลีน่า ในไลน์' && iForm.avatar.startsWith('data:image/jpeg') && iForm.saved === null, JSON.stringify(iForm));
  record('the code is used once: nothing left in the database', mock.lineHandoffs.size === 0);
  if (process.env.SHOT_DIR) await I.page.screenshot({ path: path.join(process.env.SHOT_DIR, 'line-handoff-app.png') });
  const asked = mock.stats.rest.filter(r => r.label === 'I' && r.path === 'rpc/line_handoff_take').length;
  await I.page.waitForTimeout(4500);
  record('stops asking the database once it has the name', mock.stats.rest.filter(r => r.label === 'I' && r.path === 'rpc/line_handoff_take').length === asked, String(asked));
  await I.page.selectOption('#loginRole', 'Electrical');
  await I.page.locator('button.jt-go').last().evaluate(el => el.click());
  await I.page.waitForSelector('#appScreen:not(.hidden)');
  record('iPhone app: logs in with the LINE name and the chosen group', await I.page.evaluate(() => currentUser.name === 'ลีน่า ในไลน์' && currentUser.role === 'Electrical'));

  // no LINE app: the link opens in Safari, which asks to sign in to LINE first, then sends the name
  await I.page.evaluate(() => handleLogout());
  await I.page.waitForSelector('#loginScreen:not(.hidden)');
  I.ctx.lineOpened.length = 0;
  await I.page.evaluate(() => document.getElementById('lineLoginBtn').click());
  await I.page.waitForTimeout(500);
  const token2 = ((I.ctx.lineOpened[0] || '').match(/jt_handoff=([A-Za-z0-9_-]+)/) || [])[1] || '';
  const S = await device(browser, mock, 'S', { ...devices['iPhone 13'] }, { line: { name: 'โอ๊ต Safari', pic: 'https://profile.line-scdn.net/fake-nocors' }, start: '/?jt_handoff=' + token2 });
  const sDone = await until(S.page, () => /ส่งชื่อและรูปให้แอปแล้ว/.test(document.getElementById('lineHandoffScreen')?.textContent || ''), null, 12000);
  const sState = await S.page.evaluate(() => ({ redirect: localStorage.getItem('__fakeLoginRedirect'), logouts: localStorage.getItem('__fakeLogouts'), close: !!document.getElementById('lineHandoffBtn'), url: location.href }));
  record('Safari (no LINE app): signs in to LINE, comes back with the code kept, sends the name, signs out of LINE',
    sDone && token2.length >= 20 && sState.redirect === 'https://jt.local/?jt_handoff=' + token2 && sState.logouts === '1' && !sState.close && sState.url === 'https://jt.local/', JSON.stringify(sState));
  // the name is filled in first; the picture follows once the app has tried to copy it (up to 8 s), so wait for both
  const i2 = await until(I.page, () => document.getElementById('loginName').value === 'โอ๊ต Safari' && document.getElementById('avatarPreview').src === 'https://profile.line-scdn.net/fake-nocors', null, 15000);
  record('back in the app: name from Safari filled in, LINE picture link kept', i2, await I.page.evaluate(() => document.getElementById('loginName').value + ' | ' + document.getElementById('avatarPreview').src.slice(0, 60)));

  // the database was not updated yet (functions missing): clear message, name login still works
  mock.setRpcAvailable(false);
  await I.page.evaluate(() => document.getElementById('lineLoginBtn').click());
  const noDb = await until(I.page, () => /ฐานข้อมูลยังไม่ได้อัปเดต/.test(document.getElementById('lineLoginStatus').textContent), null, 8000);
  record('database not updated: says so in the app', noDb, await I.page.evaluate(() => document.getElementById('lineLoginStatus').textContent));
  mock.setRpcAvailable(true);
  record('no page errors (iPhone app, LINE, Safari)', I.errors.length === 0 && L.errors.length === 0 && S.errors.length === 0, [...I.errors, ...L.errors, ...S.errors].join(' | '));

  // 5) LINE only: the form
  const F = await device(browser, mock, 'F', { ...devices['iPhone 13'] });
  const fUi = await F.page.evaluate(() => {
    const n = document.getElementById('loginName'), r = document.getElementById('loginRole');
    return { readOnly: n.readOnly, placeholder: n.placeholder, label: document.getElementById('loginNameLabel').textContent.trim(), sep: getComputedStyle(document.getElementById('lineOrSep')).display === 'none' && !/หรือกรอกชื่อเอง/.test(document.getElementById('loginCard').innerText), roleEnabled: !r.disabled, roles: [...r.options].map(o => o.value) };
  });
  record('LINE only: name box is filled by LINE only (cannot type), "หรือกรอกชื่อเอง" removed', fUi.readOnly && /LINE/.test(fUi.placeholder) && /ชื่อจาก LINE/.test(fUi.label) && fUi.sep, JSON.stringify(fUi));
  record('LINE only: the group can still be chosen as before (3 groups)', fUi.roleEnabled && fUi.roles.join('|') === 'กลุ่ม Counter|Electrical|ผู้เยี่ยมชม', fUi.roles.join('|'));
  await F.page.locator('#loginName').type('พิมพ์เอง').catch(() => {});
  record('LINE only: typing in the name box does nothing', await F.page.evaluate(() => document.getElementById('loginName').value === ''));
  if (process.env.SHOT_DIR) { await F.page.waitForTimeout(1500); await F.page.screenshot({ path: path.join(process.env.SHOT_DIR, 'line-only-phone.png') }); }

  // a name typed in an older version and remembered on this device is not offered any more (the group is kept)
  await F.page.evaluate(() => localStorage.setItem('jt_saved_profile', JSON.stringify({ name: 'ชื่อเก่าพิมพ์เอง', role: 'Electrical', avatar: '', savedAt: Date.now() })));
  await F.page.reload();
  await F.page.waitForSelector('#loginScreen:not(.hidden)');
  const fOld = await F.page.evaluate(() => ({ banner: !document.getElementById('savedProfileBanner').classList.contains('hidden'), name: document.getElementById('loginName').value, role: document.getElementById('loginRole').value }));
  record('LINE only: a remembered typed name is not offered, the remembered group is kept', !fOld.banner && fOld.name === '' && fOld.role === 'Electrical', JSON.stringify(fOld));
  await F.page.locator('button.jt-go').last().evaluate(el => el.click());
  await F.page.waitForTimeout(800);
  record('LINE only: cannot log in with the old remembered name', await F.page.evaluate(() => !currentUser));

  // LINE name, group, log in; after logout the LINE name is remembered for a quick login like before
  await F.page.evaluate(() => localStorage.setItem('__fakeLine', JSON.stringify({ name: 'ฟ้า LINE' })));
  await Promise.all([F.page.waitForNavigation({ timeout: 10000 }).catch(() => null), F.page.evaluate(() => document.getElementById('lineLoginBtn').click())]);
  await F.page.waitForSelector('#loginScreen:not(.hidden)');
  await until(F.page, () => document.getElementById('loginName').value === 'ฟ้า LINE', null, 10000);
  await F.page.selectOption('#loginRole', 'ผู้เยี่ยมชม');
  await F.page.locator('button.jt-go').last().evaluate(el => el.click());
  await F.page.waitForSelector('#appScreen:not(.hidden)');
  record('LINE only: logs in with the LINE name and the chosen group', await F.page.evaluate(() => currentUser.name === 'ฟ้า LINE' && currentUser.role === 'ผู้เยี่ยมชม'));
  await F.page.evaluate(() => handleLogout());
  await F.page.waitForSelector('#loginScreen:not(.hidden)');
  const fSaved = await F.page.evaluate(() => ({ banner: !document.getElementById('savedProfileBanner').classList.contains('hidden'), name: document.getElementById('loginName').value }));
  await F.page.locator('button.jt-go').last().evaluate(el => el.click());
  const quick = await until(F.page, () => currentUser && currentUser.name === 'ฟ้า LINE', null, 8000);
  record('LINE only: the LINE name remembered on this device still allows the quick login', fSaved.banner && fSaved.name === 'ฟ้า LINE' && quick, JSON.stringify(fSaved));
  record('no page errors (LINE only form)', F.errors.length === 0, F.errors.join(' | '));

  await browser.close();
  const passed = results.filter(r => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
