// Settings popup as an Android phone sees it (install hint + the notification button). Mock only.
const ROOT = require('path').resolve(__dirname, '../..');
const S = ROOT + '/.claude/skills/job-tracker-web/scripts/';
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { createMock } = require(S + 'mock');
const OUT = path.join(__dirname, 'shots');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch();
  const mock = createMock({ indexPath: ROOT + '/index.html' });
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 664 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'th-TH', timezoneId: 'Asia/Bangkok',
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
  });
  await mock.attach(ctx, 'A');
  const page = await ctx.newPage();
  // a fresh phone has not been asked yet (headless browsers answer "blocked")
  await page.addInitScript(() => { try { Object.defineProperty(Notification, 'permission', { get: () => 'default' }); } catch (e) {} });
  page.on('dialog', d => d.accept());
  await page.goto(mock.APP_ORIGIN + '/');
  await page.fill('#loginName', 'บอย');
  await page.selectOption('#loginRole', 'Electrical');
  await page.locator('button.jt-go').first().evaluate(el => el.click());
  await page.waitForSelector('#appScreen:not(.hidden)');
  await sleep(2500);
  await page.locator('#mobileTabBar button[data-tabfx="set"]').click();
  await sleep(1000);
  await page.locator('#installAppHint').evaluate(el => el.scrollIntoView({ block: 'start' }));
  await sleep(700);
  const box = async (sel) => { const b = await page.locator(sel).first().boundingBox(); return b && { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
  const r = { install: await box('#installAppHint'), pushText: await box('#pushStatusText'), push: await box('#pushEnableBtn'), save: await box('#settingsModal button:has-text("บันทึกและปิดหน้าต่าง")') };
  console.log(JSON.stringify(r), await page.locator('#installAppHint').innerText(), '|', await page.locator('#pushStatusText').innerText());
  await page.screenshot({ path: path.join(OUT, 'a-settings.png') });
  const all = JSON.parse(fs.readFileSync(path.join(OUT, 'rects.json'), 'utf8'));
  all['a-settings'] = r;
  fs.writeFileSync(path.join(OUT, 'rects.json'), JSON.stringify(all, null, 1));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
