// PWA: manifest + icons, service worker control, offline open, fresh page when online, Supabase never cached.
const { chromium } = require('playwright');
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

(async () => {
  const mock = createMock({ indexPath });
  mock.db.event_plans.set('plan', { id: 'plan', data: { id: 'plan_t', name: 'งานเก็บไว้', ev: { v: 1, w: 30, h: 20, booths: [{ n: 'A01', x: 5, y: 5, w: 3, d: 3, k: 0 }], grid: null, dots: [], off: [] }, recheck: {} } });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await mock.attach(ctx, 'P');
  let marker = '';
  await ctx.route(mock.APP_ORIGIN + '/', async (route) => {
    const html = mock.pageHtml().replace('<title>', marker ? `<meta name="jt-marker" content="${marker}"><title>` : '<title>');
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(mock.APP_ORIGIN + '/');

  // 1) manifest and icons
  const man = await page.evaluate(async () => {
    const href = document.querySelector('link[rel="manifest"]')?.href;
    const m = await (await fetch(href)).json();
    const icons = await Promise.all(m.icons.map(async i => { const r = await fetch(new URL(i.src, href)); const b = await r.blob(); return r.ok && b.type === 'image/png' && b.size > 500; }));
    const apple = await fetch(document.querySelector('link[rel="apple-touch-icon"]').href);
    return { name: m.name, display: m.display, start: m.start_url, icons, apple: apple.ok };
  });
  record('manifest valid, all icons load', man.display === 'standalone' && man.start === './' && man.icons.every(Boolean) && man.apple, JSON.stringify(man));

  // 2) service worker installs and controls the page
  const ready = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return !!r.active; });
  await page.reload();
  const controlled = await until(page, () => !!navigator.serviceWorker.controller);
  record('service worker installed and controls the page', ready && controlled);

  // log in and create a job so the device backup has data
  await page.fill('#loginName', 'ปอน');
  await page.locator('button.jt-go').first().evaluate(el => el.click());
  await page.waitForSelector('#appScreen:not(.hidden)');
  await page.evaluate(() => { setJobMode('text'); document.getElementById('jobDetails').value = 'ก่อนเน็ตหลุด'; isSubmittingJob = false; submitNewJob(); });
  await page.waitForTimeout(2500);

  // 3) Supabase data is never put in the service worker cache
  const cached = await page.evaluate(async () => { const out = []; for (const k of await caches.keys()) { const c = await caches.open(k); (await c.keys()).forEach(r => out.push(r.url)); } return out; });
  record('nothing from Supabase is cached', cached.length > 0 && !cached.some(u => u.includes('supabase.co/rest') || u.includes('supabase.co/realtime') || u.includes('/storage/')), cached.map(u => u.replace(mock.APP_ORIGIN, '')).join(' '));
  record('page, styles and icons cached for offline', ['/', '/tailwind.css', '/icons/icon-192.png'].every(p => cached.includes(mock.APP_ORIGIN + p)));

  // 3b) the 3D hall's files are kept by version; copies of older versions are thrown away
  const hallOpens = async () => { await page.evaluate(() => openHall()); const f = await page.waitForSelector('#hallView iframe', { state: 'attached', timeout: 8000 }).then(e => e.contentFrame(), () => null); return !!f && f.waitForSelector('body.ready', { timeout: 15000 }).then(() => f.evaluate(() => Hall.BOOTHS.length), () => -1); };
  const old = mock.APP_ORIGIN + '/hall/app.js?v=old1';
  await page.evaluate(async (u) => { const k = (await caches.keys()).find(x => /shell/.test(x)); await (await caches.open(k)).put(u, new Response('// old')); }, old);
  const online1 = await hallOpens(); await page.waitForTimeout(800); await page.evaluate(() => closeHall());
  const kept = await page.evaluate(async () => { const out = []; for (const k of await caches.keys()) (await (await caches.open(k)).keys()).forEach(r => out.push(r.url)); return out; });
  const v = await page.evaluate(() => document.querySelector('meta[name="jt-build"]').content);
  record('hall files are kept by version, older ones removed', online1 === 1 && kept.includes(`${mock.APP_ORIGIN}/hall/app.js?v=${v}`) && kept.includes(`${mock.APP_ORIGIN}/vendor/three.js?v=187`) && !kept.includes(old), `${online1} ` + kept.filter(u => /hall|three/.test(u)).join(' '));

  // 3c) the site gets a new release while this page stays open: the kept files must stay one matching set
  { const site = { on: true }; await ctx.route(mock.APP_ORIGIN + '/version.txt', r => site.on ? r.fulfill({ status: 200, contentType: 'text/plain', body: 'abcdef012345' }) : r.fallback());
    await ctx.route(/\/hall\/.*\.js\?/, r => site.on ? r.fulfill({ status: 200, contentType: 'text/javascript', body: '// NEW RELEASE' }) : r.fallback());
    const again = await hallOpens(); await page.waitForTimeout(3600); await page.evaluate(() => closeHall()); const again2 = await hallOpens(); await page.evaluate(() => closeHall());
    await page.evaluate(u => fetch(u).then(r => r.text()), `${mock.APP_ORIGIN}/hall/setup/kind.js?v=${v}&x`); await page.waitForTimeout(400);
    const bad = await page.evaluate(async () => { const out = []; for (const k of await caches.keys()) { const c = await caches.open(k); for (const r of await c.keys()) if (/\/hall\//.test(r.url) && /NEW RELEASE/.test(await (await c.match(r)).text())) out.push(r.url); } return out; });
    record('a new release on the site never mixes into the kept hall files', again === 1 && again2 === 1 && !bad.length, `${again} ${again2} ${bad.join(' ')}`); site.on = false; }

  // 4) open with no internet: page still opens with styles and the saved jobs
  await ctx.setOffline(true);
  await page.reload().catch(() => {});
  const offline = await until(page, () => !document.getElementById('appScreen').classList.contains('hidden') && jobs.some(j => j.details === 'ก่อนเน็ตหลุด') && getComputedStyle(document.getElementById('loginScreen')).display === 'none', undefined, 10000);
  const styled = await page.evaluate(() => getComputedStyle(document.querySelector('#appScreen header, #appScreen') ).display !== 'inline');
  record('opens without internet (styles + saved jobs)', offline && styled);
  record('the hall opens without internet with the last plan', await hallOpens() === 1); await page.evaluate(() => closeHall());
  await ctx.setOffline(false);

  // 5) when online, a new version of the page is used right away (not a stale copy)
  marker = 'v2';
  await page.reload();
  const fresh = await page.evaluate(() => document.querySelector('meta[name="jt-marker"]')?.content || '');
  record('online: always gets the newest page', fresh === 'v2', fresh);
  const live = await until(page, () => (document.getElementById('liveBadge')?.textContent || '').trim() === 'ออนไลน์' && typeof sb !== 'undefined' && sb !== null, undefined, 8000);
  record('online again: app reconnects', live);

  // 6) install section in settings
  const hint = await page.evaluate(() => { openSettingsModal(); return document.getElementById('installAppHint').textContent; });
  record('settings shows how to install', hint.length > 10, hint);

  console.log('\nUnexpected errors:', errors.slice(0, 10));
  const fails = results.filter(r => !r.ok);
  console.log(`\n${results.length - fails.length}/${results.length} passed`);
  await browser.close();
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
