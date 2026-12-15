// The app works without outside CDNs (the Supabase library is part of the site), and the installed app's colours
// match the page (no grey flash before the dark login screen). In-memory Supabase only.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const repo = path.dirname(indexPath);
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}

(async () => {
  // 1) installed-app colours match the page
  const manifest = JSON.parse(fs.readFileSync(path.join(repo, 'manifest.webmanifest'), 'utf8'));
  const html = fs.readFileSync(indexPath, 'utf8');
  const metaTheme = (html.match(/<meta name="theme-color" content="([^"]+)"/) || [])[1];
  const night = (html.match(/--night:\s*(#[0-9A-Fa-f]{6})/) || [])[1];
  record('app colour (manifest theme_color) matches the page', !!metaTheme && String(manifest.theme_color).toLowerCase() === metaTheme.toLowerCase(),
    `manifest ${manifest.theme_color}, page ${metaTheme}`);
  record('app opening screen (manifest background_color) is the login screen colour', !!night && String(manifest.background_color).toLowerCase() === night.toLowerCase(),
    `manifest ${manifest.background_color}, login ${night}`);

  // 2) the Supabase library is in the site, and offline-cached by the service worker
  const sw = fs.readFileSync(path.join(repo, 'sw.js'), 'utf8');
  record('Supabase library file is part of the site', fs.existsSync(path.join(repo, 'vendor/supabase.js')) && /<script[^>]+src="vendor\/supabase\.js"/.test(html));
  record('service worker keeps a copy of it for offline use', /SHELL_FILES[\s\S]*?'vendor\/supabase\.js'/.test(sw));

  // 3) with every outside CDN unreachable, the app still connects, sends a job and gets it to a second device
  const mock = createMock({ indexPath });
  const browser = await chromium.launch();
  const errors = [];
  const cdnHits = [];
  async function open(name, role) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await mock.attach(ctx, name);
    // registered after the mock, so it wins: no CDN answers
    await ctx.route(/cdn\.jsdelivr\.net|cdn\.tailwindcss\.com|fonts\.googleapis\.com|fonts\.gstatic\.com/, (route) => { cdnHits.push(route.request().url()); return route.abort(); });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    page.on('dialog', d => d.accept());
    await page.goto(mock.APP_ORIGIN + '/');
    await page.fill('#loginName', name);
    await page.selectOption('#loginRole', role);
    await page.locator('button.jt-go').first().evaluate(el => el.click());
    await page.waitForSelector('#appScreen:not(.hidden)');
    return page;
  }
  const A = await open('แอน', 'กลุ่ม Counter');
  const B = await open('ก๊อฟ', 'Electrical');
  const connected = await A.waitForFunction(() => !!window.supabase && typeof sb !== 'undefined' && !!sb, null, { timeout: 15000 }).then(() => true, () => false);
  record('app connects with no CDN reachable', connected);
  await A.evaluate(() => {
    document.getElementById('jobBooth').value = 'Z9';
    document.getElementById('jobDetails').value = 'ทดสอบไม่มี CDN';
    isSubmittingJob = false;
    submitNewJob();
  });
  const reachedB = await B.waitForFunction(() => jobs.some(j => j.booth === 'Z9'), null, { timeout: 15000 }).then(() => true, () => false);
  const inDb = [...mock.db.jobs.values()].some(r => r.data && r.data.booth === 'Z9');
  record('a new job reaches the other device and the database', reachedB && inDb, `other device ${reachedB}, database ${inDb}`);
  record('the Supabase library was not fetched from a CDN', !cdnHits.some(u => u.includes('supabase-js')), cdnHits.filter(u => u.includes('supabase-js')).join(' '));

  record('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const passed = results.filter(r => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
