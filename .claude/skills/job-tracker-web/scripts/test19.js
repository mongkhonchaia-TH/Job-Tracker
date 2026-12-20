// "New version" banner: a phone that keeps the app open all day learns that a newer page was published and can
// reload with one tap. The page knows its own version (<meta name="jt-build">); the site's version.txt has the latest
// one (both written by stamp-version.sh). The check asks the site itself, never Supabase. In-memory Supabase only.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}

(async () => {
  // 1) the stamp is up to date (stamp-version.sh was run after the last change to index.html)
  const html = fs.readFileSync(indexPath, 'utf8');
  const re = /<meta name="jt-build" content="([^"]*)"/;
  const stamp = (html.match(re) || [])[1] || '';
  const want = crypto.createHash('sha256').update(html.replace(re, '<meta name="jt-build" content=""')).digest('hex').slice(0, 12);
  const vFile = path.join(path.dirname(indexPath), 'version.txt');
  const onSite = fs.existsSync(vFile) ? fs.readFileSync(vFile, 'utf8').trim() : '';
  record('version stamp is up to date (else run stamp-version.sh)', stamp === want && onSite === want, `page ${stamp || '-'}, version.txt ${onSite || '-'}, expected ${want}`);

  const mock = createMock({ indexPath });
  const browser = await chromium.launch();
  const errors = [];
  const site = { version: stamp, fails: false, versionAsks: 0, pageGets: 0 };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await mock.attach(ctx, 'phone');
  // registered after the mock, so these win
  await ctx.route(mock.APP_ORIGIN + '/version.txt', (route) => {
    site.versionAsks++;
    if (site.fails) return route.abort('internetdisconnected');
    if (site.hang) return new Promise(() => {}); // never answers
    return route.fulfill({ status: 200, contentType: 'text/plain', body: site.version + '\n' });
  });
  await ctx.route(mock.APP_ORIGIN + '/', async (route) => {
    site.pageGets++;
    if (site.pageDelay && route.request().resourceType() !== 'document') await new Promise(r => setTimeout(r, site.pageDelay));
    return route.fallback();
  });
  // a chat message that is slow to save (slow hall Wi-Fi)
  await ctx.route('**/rest/v1/chat_messages*', async (route) => {
    if (site.chatDelay && route.request().method() === 'POST') await new Promise(r => setTimeout(r, site.chatDelay));
    return route.fallback();
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(mock.APP_ORIGIN + '/');
  await page.waitForSelector('#loginScreen:not(.hidden)');

  const barShown = () => page.evaluate(() => { const b = document.getElementById('jtUpdateBar'); return !!b && !b.hidden && b.classList.contains('is-on'); });
  const check = () => page.evaluate(() => checkForNewVersion(true));

  // 2) same version on the site (e.g. only the guide or SQL changed): no banner
  const r1 = await check();
  await page.waitForTimeout(500);
  record('same version on the site: no banner', r1 === false && !(await barShown()), `asks ${site.versionAsks}`);

  // 3) a newer page is published: the banner appears, on the login screen too
  site.version = 'abcdef123456';
  const r2 = await check();
  await page.waitForTimeout(600);
  record('newer version published: the banner appears', r2 === true && await barShown());
  const look = await page.evaluate(() => {
    const b = document.getElementById('jtUpdateBar'); const r = b.getBoundingClientRect();
    const go = b.querySelector('.jt-ub-go').getBoundingClientRect(); const x = b.querySelector('.jt-ub-x').getBoundingClientRect();
    const toasts = document.getElementById('toastContainer').getBoundingClientRect();
    return { text: b.textContent, left: r.left, right: r.right, bottom: r.bottom, vw: innerWidth, go: [go.width, go.height], x: [x.width, x.height], xLabel: b.querySelector('.jt-ub-x').getAttribute('aria-label'), role: b.getAttribute('role'), toastTop: toasts.top };
  });
  record('banner text is Thai and plain', /มีเวอร์ชันใหม่/.test(look.text) && /โหลดใหม่/.test(look.text), look.text);
  record('banner fits the phone screen', look.left >= 0 && look.right <= look.vw, `${Math.round(look.left)}..${Math.round(look.right)} of ${look.vw}`);
  record('banner buttons are big enough to tap (44px)', look.go[1] >= 44 && look.x[0] >= 44 && look.x[1] >= 44, `reload ${look.go.join('x')}, later ${look.x.join('x')}`);
  record('the "later" button has a name for screen readers, the banner is announced', look.xLabel === 'ไว้ทีหลัง' && look.role === 'status');
  record('pop-up notifications move below the banner instead of under it', look.toastTop >= look.bottom - 1, `toasts at ${Math.round(look.toastTop)}, banner ends ${Math.round(look.bottom)}`);

  // 4) "later" hides it for a while; it comes back when the app is opened again after the wait
  await page.tap('#jtUpdateBar .jt-ub-x');
  await page.waitForTimeout(600);
  const hiddenAfterLater = !(await barShown());
  const toastsBack = await page.evaluate(() => !document.body.classList.contains('jt-update-on'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(400);
  const staysHidden = !(await barShown());
  await page.evaluate(() => { jtUpdate.snoozeUntil = 0; document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(600);
  record('"later" hides the banner, it stays hidden for now, and comes back after the wait', hiddenAfterLater && toastsBack && staysHidden && await barShown(),
    `hidden ${hiddenAfterLater}, toasts back ${toastsBack}, stays ${staysHidden}`);

  // 5) a dropped connection while checking: no error, no banner
  // the service worker keeps the last answer for when there is no signal; forget it here so this checks the page's own handling
  await page.evaluate(async () => { snoozeUpdateBar(); jtUpdate.found = ''; jtUpdate.snoozeUntil = 0;
    for (const k of await caches.keys()) { const c = await caches.open(k); for (const r of await c.keys()) if (r.url.endsWith('/version.txt')) await c.delete(r); } });
  await page.waitForTimeout(500);
  site.fails = true;
  const r5 = await check();
  await page.waitForTimeout(500);
  record('check fails (no signal): no error, no banner', r5 === false && !(await barShown()) && errors.length === 0, `r ${r5}, shown ${await barShown()}, errors ${errors.length}`);
  site.fails = false;

  // 6) a strange answer (captive Wi-Fi login page, error page) is ignored
  site.version = '<html>login to wifi</html>';
  const r6 = await check();
  await page.waitForTimeout(400);
  record('an answer that is not a version (e.g. hotel Wi-Fi login page) is ignored', r6 === false && !(await barShown()), `r ${r6}, shown ${await barShown()}`);

  // 7) log in; a job is still being sent when "reload" is tapped: it waits, then reloads
  await page.fill('#loginName', 'ปอน');
  await page.evaluate(() => { document.getElementById('loginRole').value = 'กลุ่ม Counter'; });
  await page.locator('button.jt-go').first().evaluate(el => el.click());
  await page.waitForSelector('#appScreen:not(.hidden)');
  await page.waitForTimeout(2000);
  site.version = 'abcdef123456';
  await check();
  await page.waitForTimeout(600);
  const onTop = await page.evaluate(() => { const g = document.querySelector('#jtUpdateBar .jt-ub-go').getBoundingClientRect(); const hit = document.elementFromPoint(g.left + g.width / 2, g.top + g.height / 2); return !!hit && !!hit.closest('#jtUpdateBar'); });
  record('in the app, the banner is on top and its button can be tapped', await barShown() && onTop);

  await page.evaluate(() => pendingWriteOps.set('test-op', {}));
  await page.tap('#jtUpdateBar .jt-ub-go');
  await page.waitForTimeout(1200);
  const waiting = await page.evaluate(() => { const g = document.querySelector('#jtUpdateBar .jt-ub-go'); return { text: g.textContent, disabled: g.disabled }; });
  record('while a job is still being sent, "reload" waits and says so', /รอส่งงาน/.test(waiting.text) && waiting.disabled, waiting.text);

  // 8) when sending finishes, it fetches the new page first (so a slow signal doesn't bring back the old one) and reloads
  const getsBefore = site.pageGets;
  site.version = stamp; // after the reload the page is the latest one
  const nav = page.waitForNavigation({ waitUntil: 'load', timeout: 15000 }).then(() => true, () => false);
  await page.evaluate(() => pendingWriteOps.delete('test-op'));
  const reloaded = await nav;
  record('when sending is done, it fetches the new page first and reloads', reloaded && site.pageGets - getsBefore >= 2, `page requests ${site.pageGets - getsBefore}`);
  await page.waitForSelector('#appScreen:not(.hidden), #loginScreen:not(.hidden)');
  const r8 = await check();
  await page.waitForTimeout(400);
  record('after reloading the new version there is no banner', r8 === false && !(await barShown()));

  // 9) "stay on this page" when asked about an unsent draft: the button works again afterwards
  if (await page.locator('#appScreen:not(.hidden)').count() === 0) {
    if (await page.locator('#loginSwitchBtn').isVisible()) await page.locator('#loginSwitchBtn').click();
    await page.fill('#loginName', 'ปอน');
    await page.evaluate(() => { document.getElementById('loginRole').value = 'กลุ่ม Counter'; });
    await page.locator('button.jt-go').first().evaluate(el => el.click());
    await page.waitForSelector('#appScreen:not(.hidden)');
  }
  await page.waitForTimeout(1500);
  await page.evaluate(() => { document.getElementById('jobDetails').value = 'งานที่ยังพิมพ์ไม่เสร็จ'; });
  site.version = 'fedcba654321';
  await check();
  await page.waitForTimeout(600);
  let asked = false;
  page.once('dialog', d => { asked = d.type() === 'beforeunload'; d.dismiss().catch(() => {}); });
  await page.tap('#jtUpdateBar .jt-ub-go');
  await page.waitForTimeout(4000);
  const after = await page.evaluate(() => { const g = document.querySelector('#jtUpdateBar .jt-ub-go'); return { text: g.textContent, disabled: g.disabled, draft: document.getElementById('jobDetails').value }; });
  record('choosing to stay (unsent draft): the draft is kept and "reload" can be tapped again', after.text === 'โหลดใหม่' && !after.disabled && after.draft === 'งานที่ยังพิมพ์ไม่เสร็จ',
    `asked ${asked}, button "${after.text}" ${after.disabled ? 'disabled' : 'enabled'}`);

  // 10) cost: repeated checks within a minute send nothing; once found, no more asking
  const before = site.versionAsks;
  await page.evaluate(() => { checkForNewVersion(false); checkForNewVersion(false); checkForNewVersion(true); });
  await page.waitForTimeout(400);
  record('repeated checks, and checks after a new version was found, send nothing extra', site.versionAsks === before, `extra asks ${site.versionAsks - before}`);

  // 11) sending took longer than the 60 s wait: the button gives up, and tapping it again later still works
  await page.evaluate(() => { document.getElementById('jobDetails').value = ''; pendingWriteOps.set('slow-op', {}); });
  await page.tap('#jtUpdateBar .jt-ub-go');
  await page.waitForTimeout(1200);
  await page.evaluate(() => { window.__realNow = Date.now; const n = Date.now; Date.now = () => n() + 61000; });
  await page.waitForTimeout(1200);
  const gaveUp = await page.evaluate(() => { Date.now = window.__realNow; const g = document.querySelector('#jtUpdateBar .jt-ub-go'); return { text: g.textContent, disabled: g.disabled, busy: jtUpdate.reloading }; });
  record('after waiting 60 s for a slow send, "reload" can be tapped again', gaveUp.text === 'โหลดใหม่' && !gaveUp.disabled && gaveUp.busy === false, `"${gaveUp.text}", still reloading ${gaveUp.busy}`);

  // 12) a job is sent while it is fetching the new page (slow hall Wi-Fi): it waits for the send instead of reloading
  await page.evaluate(() => pendingWriteOps.delete('slow-op'));
  site.pageDelay = 2500;
  let navs = 0;
  const onNav = (f) => { if (f === page.mainFrame()) navs++; };
  page.on('framenavigated', onNav);
  await page.tap('#jtUpdateBar .jt-ub-go');
  await page.waitForTimeout(600);
  const fetching = await page.evaluate(() => document.querySelector('#jtUpdateBar .jt-ub-go').textContent);
  await page.evaluate(() => pendingWriteOps.set('late-op', {})).catch(() => {});
  await page.waitForTimeout(3500);
  const midway = navs === 0 ? await page.evaluate(() => document.querySelector('#jtUpdateBar .jt-ub-go').textContent).catch(() => '') : '';
  record('a job sent while it fetches the new page: no reload until it is sent', navs === 0 && /รอส่งงาน/.test(midway), `tapped "${/กำลังโหลด/.test(fetching) ? 'กำลังโหลด…' : fetching}", reloads ${navs}, button "${midway}"`);
  site.pageDelay = 0;
  const nav12 = page.waitForNavigation({ waitUntil: 'load', timeout: 15000 }).then(() => true, () => false);
  await page.evaluate(() => pendingWriteOps.delete('late-op')).catch(() => {});
  record('…and when that job is sent, it reloads', navs > 0 || await nav12);
  page.off('framenavigated', onNav);
  await page.waitForSelector('#appScreen:not(.hidden), #loginScreen:not(.hidden)');

  // 13) a check that hangs (Wi-Fi connected but no answer) gives up, so later checks can run
  site.version = stamp; site.hang = true;
  const asks13 = site.versionAsks;
  let navs13 = 0;
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) navs13++; });
  page.evaluate(() => { jtUpdate.found = ''; return checkForNewVersion(true); }).catch(() => {});
  await page.waitForTimeout(1000);
  const sent13 = site.versionAsks - asks13;
  const busy13 = await page.evaluate(() => jtUpdate.busy);
  await page.waitForTimeout(15800);
  const stuck = await page.evaluate(() => jtUpdate.busy);
  const falseBar = await barShown();
  site.hang = false;
  record('a version check with no answer gives up within 15 s, without using an old saved answer', sent13 === 1 && busy13 === true && stuck === false && navs13 === 0 && !falseBar, `banner ${falseBar}, reloads ${navs13}, asked ${sent13}, checking after 1 s: ${busy13}, after 17 s: ${stuck}`);

  // 14) a chat message is still being saved when "reload" is tapped: it waits, the message is kept, then it reloads
  await page.waitForSelector('#appScreen:not(.hidden)');
  await page.waitForTimeout(1500);
  site.chatDelay = 4000;
  await page.evaluate(() => { jtUpdate.found = 'abcdef123456'; showUpdateBar(); });
  await page.waitForTimeout(600);
  // the photo upload before the save is slow: the save starts 4 s later (as with a photo on slow Wi-Fi)
  await page.evaluate(() => {
    const real = withDbRetry;
    withDbRetry = async (fn) => { await new Promise(r => setTimeout(r, 4000)); return real(fn); };
    document.getElementById('chatInput').value = 'แชทระหว่างโหลดใหม่'; sendChatMessage();
    withDbRetry = real;
  });
  await page.waitForTimeout(200);
  let navs14 = 0;
  const onNav14 = (f) => { if (f === page.mainFrame()) navs14++; };
  page.on('framenavigated', onNav14);
  const nav14 = page.waitForNavigation({ waitUntil: 'load', timeout: 20000 }).then(() => true, () => false);
  await page.tap('#jtUpdateBar .jt-ub-go');
  await page.waitForTimeout(1500);
  const wait14 = navs14 === 0 ? await page.evaluate(() => document.querySelector('#jtUpdateBar .jt-ub-go').textContent).catch(() => '') : '';
  record('a chat message still being saved: "reload" waits for it', navs14 === 0 && /รอส่งงาน/.test(wait14), `reloads ${navs14}, button "${wait14}"`);
  const reloaded14 = await nav14;
  site.chatDelay = 0;
  page.off('framenavigated', onNav14);
  await page.waitForSelector('#appScreen:not(.hidden)');
  await page.waitForTimeout(2500);
  const kept = await page.evaluate(async () => { const { data } = await sb.from('chat_messages').select('id,data'); return (data || []).some(r => r.data && r.data.text === 'แชทระหว่างโหลดใหม่'); });
  record('…then it reloads, and the chat message was saved', reloaded14 && kept, `reloaded ${reloaded14}, message kept ${kept}`);

  record('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const passed = results.filter(r => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
