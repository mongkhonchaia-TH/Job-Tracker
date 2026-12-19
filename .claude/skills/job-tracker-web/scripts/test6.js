// Push notifications (the page and service worker side): enable button and banner, saving the device
// with the current name/role, re-saving after another login, logout and turning off, an old database
// without the functions, iPhone guidance, and the service worker showing / opening notifications.
// The browser's push subscription is faked (no real push service here); the in-memory Supabase records saves.
const { chromium, devices } = require('playwright');
const path = require('path');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}
const until = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);

// fake PushManager: remembers the subscription in localStorage like a real browser keeps it
function fakePush() {
  // a real phone starts at "not asked yet" (headless Chromium says "blocked"); the answer is kept like a browser does
  Object.defineProperty(Notification, 'permission', { configurable: true, get: () => localStorage.getItem('__fakePerm') || 'default' });
  Notification.requestPermission = async () => { const a = window.__permAnswer || 'granted'; if (a !== 'default') localStorage.setItem('__fakePerm', a); return a; };
  const make = (endpoint) => ({
    endpoint,
    toJSON() { return { endpoint, keys: { p256dh: 'B' + 'x'.repeat(86), auth: 'a'.repeat(22) } }; },
    async unsubscribe() { localStorage.removeItem('__fakePushEp'); window.__unsubscribed = (window.__unsubscribed || 0) + 1; return true; }
  });
  PushManager.prototype.subscribe = async function (opts) {
    window.__subOpts = { userVisibleOnly: opts.userVisibleOnly, keyLen: new Uint8Array(opts.applicationServerKey).length };
    const ep = 'https://fcm.googleapis.com/fcm/send/dev-' + Math.random().toString(36).slice(2);
    localStorage.setItem('__fakePushEp', ep);
    return make(ep);
  };
  PushManager.prototype.getSubscription = async function () {
    const ep = localStorage.getItem('__fakePushEp');
    return ep ? make(ep) : null;
  };
}

async function login(page, name, roleValue) {
  // after a logout the page shows "welcome back" with the remembered person; tap "ไม่ใช่ฉัน" to type a name
  if (await page.locator('#loginSwitchBtn').isVisible()) await page.locator('#loginSwitchBtn').click();
  await page.fill('#loginName', name);
  await page.selectOption('#loginRole', roleValue);
  await page.locator('button.jt-go').first().evaluate(el => el.click());
  await page.waitForSelector('#appScreen:not(.hidden)');
}
const saves = (mock) => mock.stats.rest.filter(r => r.path === 'rpc/save_push_subscription').length;
const lastToast = (page) => page.evaluate(() => [...document.querySelectorAll('#toastContainer > div')].map(d => d.textContent).join(' | '));

(async () => {
  const mock = createMock({ indexPath });
  const browser = await chromium.launch({ channel: 'chromium' }); // full Chromium: the light headless shell can't show notifications

  // ---------- Android / computer ----------
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await mock.attach(ctx, 'A');
  await ctx.grantPermissions(['notifications'], { origin: mock.APP_ORIGIN }); // lets the service worker show notifications
  await ctx.addInitScript(fakePush);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(mock.APP_ORIGIN + '/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await login(page, 'แอน', 'กลุ่ม Counter');

  // 1) banner asks to turn notifications on
  const bannerShown = await until(page, () => !document.getElementById('pushBanner').classList.contains('hidden'));
  const bannerBtn = await page.textContent('#pushBannerBtn');
  record('banner offers to turn on notifications', bannerShown && bannerBtn.trim() === 'เปิด', bannerBtn);

  // 2) not allowed -> nothing saved, still off
  await page.evaluate(() => { window.__permAnswer = 'default'; });
  await page.click('#pushBannerBtn');
  await page.waitForTimeout(400);
  record('asked but not allowed: nothing saved, banner stays', saves(mock) === 0 && mock.pushSubs.size === 0
    && !(await page.evaluate(() => document.getElementById('pushBanner').classList.contains('hidden'))), await lastToast(page));

  // 3) allowed -> device saved with name and role
  await page.evaluate(() => { window.__permAnswer = 'granted'; });
  await page.click('#pushBannerBtn');
  const saved = await until(page, () => localStorage.getItem('jt_push_endpoint'));
  const sub = [...mock.pushSubs.values()][0];
  const opts = await page.evaluate(() => window.__subOpts);
  record('allowed: device saved with name and role', saved && mock.pushSubs.size === 1 && sub.name === 'แอน' && sub.role === 'กลุ่ม Counter', JSON.stringify(sub));
  record('subscribes with the public key and visible-only', opts && opts.userVisibleOnly === true && opts.keyLen === 65, JSON.stringify(opts));
  const hidden = await until(page, () => document.getElementById('pushBanner').classList.contains('hidden'));
  await page.evaluate(() => openSettingsModal());
  await page.waitForTimeout(300);
  const st = await page.evaluate(() => ({ text: document.getElementById('pushStatusText').textContent, enable: !document.getElementById('pushEnableBtn').classList.contains('hidden'), on: !document.getElementById('pushOnBtns').classList.contains('hidden') }));
  record('banner gone; settings say it is on with test/turn-off buttons', hidden && st.text.startsWith('เปิดอยู่') && !st.enable && st.on, JSON.stringify(st));
  await page.evaluate(() => closeModal('settingsModal'));

  // 4) reopening the app confirms the device once (so a device the database lost comes back by itself)
  let before = saves(mock);
  mock.pushSubs.clear(); // the database lost this device
  await page.reload();
  await page.waitForSelector('#appScreen:not(.hidden)');
  await page.waitForTimeout(1500);
  record('reopening the app saves the device again once (lost device comes back)', saves(mock) === before + 1 && mock.pushSubs.size === 1, `${saves(mock) - before} writes, ${mock.pushSubs.size} saved`);
  before = saves(mock);
  await page.evaluate(() => syncPushOnEnter());
  await page.waitForTimeout(500);
  record('no repeat write within 10 minutes', saves(mock) === before, `${saves(mock) - before} extra`);
  // back after more than 30 minutes in the background: confirmed again
  mock.pushSubs.clear();
  await page.evaluate(() => { hiddenSinceAt = Date.now() - 31 * 60000; pushLastSave.at = 0; document.dispatchEvent(new Event('visibilitychange')); });
  record('back after 30+ minutes away: device saved again', await (async () => { for (let i = 0; i < 40 && mock.pushSubs.size !== 1; i++) await page.waitForTimeout(100); return mock.pushSubs.size === 1; })());

  // 5) logout removes the device; next person's login re-saves it without asking
  await page.evaluate(() => handleLogout());
  await until(page, () => true);
  await page.waitForTimeout(500);
  const afterLogout = mock.pushSubs.size;
  await login(page, 'ก๊อฟ', 'Electrical');
  const resaved = await until(page, () => true).then(async () => {
    for (let i = 0; i < 40 && !(mock.pushSubs.size === 1 && [...mock.pushSubs.values()][0].name === 'ก๊อฟ'); i++) await page.waitForTimeout(100);
    return mock.pushSubs.size === 1 && [...mock.pushSubs.values()][0];
  });
  record('logout stops this device; next login saves it under the new name', afterLogout === 0 && resaved && resaved.name === 'ก๊อฟ' && resaved.role === 'Electrical', `${afterLogout} ${JSON.stringify(resaved)}`);

  // 5b) slow network: logout's "remove" arrives late, the quick login after it must still end up saved
  await page.context().route(/rpc\/delete_push_subscription/, async (route) => { await new Promise(r => setTimeout(r, 1500)); await route.fallback(); });
  await page.evaluate(() => handleLogout());
  await login(page, 'แอน', 'กลุ่ม Counter');
  await page.waitForTimeout(3000);
  const afterRace = [...mock.pushSubs.values()];
  record('fast logout then login on a slow network: device stays saved', afterRace.length === 1 && afterRace[0].name === 'แอน', JSON.stringify(afterRace));
  await page.context().unroute(/rpc\/delete_push_subscription/);

  // 6) service worker shows a pushed notification
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const push = (payload) => sw.evaluate(async (p) => {
    const before = (await self.registration.getNotifications()).length;
    self.dispatchEvent(new PushEvent('push', { data: JSON.stringify(p) }));
    await new Promise(r => setTimeout(r, 500));
    return (await self.registration.getNotifications()).map(n => ({ title: n.title, body: n.body, tag: n.tag, data: n.data })).slice(before ? 0 : 0);
  }, payload);
  await page.evaluate(() => document.querySelectorAll('#toastContainer > div').forEach(d => d.remove()));
  let shown = await push({ title: 'อีก 15 นาทีถึงเวลานัดหมาย: ใบงานพิมพ์ครั้งที่ 5', body: 'บูธ A12', tag: 'job-x', data: { jobId: 'x' } });
  record('push shows a notification with Thai title and body', shown.some(n => n.title === 'อีก 15 นาทีถึงเวลานัดหมาย: ใบงานพิมพ์ครั้งที่ 5' && n.body === 'บูธ A12' && n.tag === 'job-x'), JSON.stringify(shown));

  // 7) app open on screen: a notification the app already shows is cleared; with the app closed it stays
  const focused = await sw.evaluate(async () => (await self.clients.matchAll({ type: 'window' })).map(w => [w.visibilityState, w.focused]));
  shown = await push({ title: 'แชททีม: บิ๊ก', body: 'สวัสดี', tag: 'chat-1', data: { chat: true, quietIfOpen: true } });
  const quietWhenOpen = !shown.some(n => n.tag === 'chat-1');
  record('app open on screen: duplicate of an in-app alert is cleared', quietWhenOpen || !focused.some(f => f[0] === 'visible' && f[1]), JSON.stringify({ focused, shown: shown.map(n => n.tag) }));

  // 8) tapping a notification with the app open goes to the chat
  await page.evaluate(() => toggleLineChat(false));
  await sw.evaluate(async () => {
    await self.registration.showNotification('แชททีม: บิ๊ก', { body: 'x', tag: 'chat-2', data: { chat: true } });
    const n = (await self.registration.getNotifications({ tag: 'chat-2' }))[0];
    self.dispatchEvent(new NotificationEvent('notificationclick', { notification: n }));
  });
  record('tapping a chat notification opens the team chat', await until(page, () => isChatExpanded === true));

  // 9) opened from a notification while the app was closed (?open=chat)
  await page.evaluate(() => toggleLineChat(false));
  await page.goto(mock.APP_ORIGIN + '/?open=chat');
  await page.waitForSelector('#appScreen:not(.hidden)');
  const viaParam = await until(page, () => isChatExpanded === true && !location.search.includes('open='));
  record('opening the app from a notification goes to the chat and cleans the link', viaParam);

  // with every window closed the notification stays in the tray
  const page2 = await ctx.newPage();
  await page.close();
  shown = await push({ title: 'แชททีม: บิ๊ก', body: 'ปิดแอปอยู่', tag: 'chat-3', data: { chat: true, quietIfOpen: true } });
  record('app swiped away: the notification stays', shown.some(n => n.tag === 'chat-3'), JSON.stringify(shown.map(n => n.tag)));
  await page2.goto(mock.APP_ORIGIN + '/');
  await page2.waitForSelector('#appScreen:not(.hidden)');

  // 10) turn off on this device
  await page2.evaluate(() => disablePushNotifications());
  await page2.waitForTimeout(500);
  const off = await page2.evaluate(() => ({ ep: localStorage.getItem('jt_push_endpoint'), unsub: window.__unsubscribed || 0, banner: !document.getElementById('pushBanner').classList.contains('hidden') }));
  record('turn off: unsubscribed, removed from the database, banner offers it again', mock.pushSubs.size === 0 && !off.ep && off.unsub === 1 && off.banner, JSON.stringify(off));

  // 11) banner can be hidden, and stays hidden after reopening
  await page2.click('#pushBanner button[aria-label="ซ่อนแถบนี้"]');
  await page2.reload();
  await page2.waitForSelector('#appScreen:not(.hidden)');
  await page2.waitForTimeout(800);
  record('hidden banner stays hidden', await page2.evaluate(() => document.getElementById('pushBanner').classList.contains('hidden')));

  // 12) database without the push functions: clear message, nothing breaks
  mock.setRpcAvailable(false);
  await page2.evaluate(() => { localStorage.removeItem('jt_push_banner_hidden'); document.querySelectorAll('#toastContainer > div').forEach(d => d.remove()); enablePushNotifications(); });
  await page2.waitForTimeout(800);
  const t = await lastToast(page2);
  record('old database: says it is not set up yet, stays off', /ฐานข้อมูลยังไม่ได้ตั้งค่าการแจ้งเตือน/.test(t) && !(await page2.evaluate(() => localStorage.getItem('jt_push_endpoint'))), t);
  mock.setRpcAvailable(true);
  record('no page errors (Android/computer)', errors.length === 0, errors.join(' | '));
  await ctx.close();

  // ---------- iPhone in Safari (not added to the home screen) ----------
  const ictx = await browser.newContext({ ...devices['iPhone 13'] });
  await mock.attach(ictx, 'I');
  const ipage = await ictx.newPage();
  const ierrors = [];
  ipage.on('pageerror', e => ierrors.push(e.message));
  await ipage.goto(mock.APP_ORIGIN + '/');
  await login(ipage, 'บิ๊ก', 'Electrical');
  await until(ipage, () => !document.getElementById('pushBanner').classList.contains('hidden'));
  const ib = await ipage.evaluate(() => ({ text: document.getElementById('pushBannerText').textContent, btn: document.getElementById('pushBannerBtn').textContent }));
  await ipage.click('#pushBannerBtn');
  const iset = await until(ipage, () => !document.getElementById('settingsModal').classList.contains('hidden') && /เพิ่มแอปไว้บนหน้าจอโฮม/.test(document.getElementById('pushStatusText').textContent) && document.getElementById('pushEnableBtn').classList.contains('hidden'));
  record('iPhone in Safari: banner explains adding to the home screen, opens the steps', /หน้าจอโฮม/.test(ib.text) && ib.btn === 'วิธีทำ' && iset, JSON.stringify(ib));
  record('no page errors (iPhone)', ierrors.length === 0, ierrors.join(' | '));
  await ictx.close();

  await browser.close();
  await mock.close?.();
  const passed = results.filter(r => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
