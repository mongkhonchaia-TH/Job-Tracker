// Phone layout check: nothing sticks out past the screen edge, and every button / field in the
// header and in every popup can be scrolled to and tapped (nothing covers it).
// Usage: node mobile-check.js [path/to/index.html] [screenshot-folder]
// Exit code 1 if anything is cut off or unreachable.
const { chromium, devices } = require('playwright');
const path = require('path');
const fs = require('fs');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const shotDir = process.argv[3] || '';
const DEVICES = ['iPhone SE', 'iPhone 13', 'iPhone 13 landscape', 'Galaxy S9+', 'Galaxy S9+ landscape', 'Pixel 7'];

(async () => {
  const browser = await chromium.launch();
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
  let problems = 0;
  for (const dev of DEVICES) {
    const mock = createMock({ indexPath }); // fresh data for each phone
    const d = { ...devices[dev] }; delete d.defaultBrowserType;
    const ctx = await browser.newContext({ ...d, deviceScaleFactor: 1 });
    await mock.attach(ctx, dev);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(mock.APP_ORIGIN + '/');
    await page.fill('#loginName', 'ปอน');
    await page.locator('button.jt-go').first().evaluate(el => el.click());
    await page.waitForSelector('#appScreen:not(.hidden)');
    await page.evaluate(() => {
      toggleLineChat(false);
      for (let i = 0; i < 3; i++) { setJobMode('text'); document.getElementById('jobDetails').value = 'ปลั๊กไฟไม่ติด ตรวจสอบสายไฟด้านหลังบูธ ' + i; document.getElementById('jobBooth').value = 'A' + i; isSubmittingJob = false; submitNewJob(); }
    });
    await page.waitForTimeout(1200);
    await page.evaluate(() => { acceptJob(jobs[1].id); });
    await page.waitForTimeout(600);
    // notifications float over the page for a few seconds; hide them so they don't count as "covering"
    await page.evaluate(() => { document.getElementById('toastContainer').style.display = 'none'; });
    const img = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; c.getContext('2d').fillRect(0, 0, 400, 300); return c.toDataURL('image/jpeg'); });

    const check = (scopeSel) => page.evaluate(async (scopeSel) => {
      // job cards are laid out only when near the screen (content-visibility), so wait for a redraw after scrolling
      const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const vw = innerWidth;
      const scope = scopeSel ? document.querySelector(scopeSel) : document;
      const els = [...scope.querySelectorAll('button, a, input:not([type=file]), select, textarea, label')]
        .filter(e => e.offsetParent && getComputedStyle(e).visibility !== 'hidden');
      const out = [];
      for (const e of els) {
        // inside a strip that is meant to scroll sideways (e.g. online users): fine
        let p = e.parentElement, sideScroller = false;
        while (p) { const o = getComputedStyle(p).overflowX; if ((o === 'auto' || o === 'scroll') && p.scrollWidth > p.clientWidth) { sideScroller = true; break; } p = p.parentElement; }
        e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        await frame();
        e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        await frame();
        const r = e.getBoundingClientRect();
        const name = (e.textContent || e.placeholder || e.id || e.tagName).trim().replace(/\s+/g, ' ').slice(0, 24);
        if (!sideScroller && (r.right > vw + 1 || r.left < -1)) { out.push(`"${name}" sticks out of the screen (${Math.round(r.left)}..${Math.round(r.right)} of ${vw}px)`); continue; }
        if (sideScroller) continue;
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!hit || !(hit === e || e.contains(hit) || hit.contains(e))) {
          out.push(`"${name}" is covered by ${hit ? (hit.id || hit.closest('[id]')?.id || hit.tagName) : 'nothing (off screen)'} at y=${Math.round(r.top)}..${Math.round(r.bottom)} of ${innerHeight}px, scrollY=${Math.round(scrollY)}/${document.documentElement.scrollHeight - innerHeight}`);
        }
      }
      return { count: els.length, out, pageWidth: document.documentElement.scrollWidth, vw };
    }, scopeSel);

    const report = (label, r) => {
      const extra = r.pageWidth > r.vw ? [`page is wider than the screen (${r.pageWidth} > ${r.vw}px): sideways scrolling`] : [];
      const all = [...extra, ...r.out];
      problems += all.length;
      console.log(`${all.length ? 'FAIL' : 'PASS'}  ${dev} · ${label} (${r.count} controls)${all.length ? '\n      - ' + all.join('\n      - ') : ''}`);
    };

    report('main page', await check(null));
    if (shotDir) await page.screenshot({ path: path.join(shotDir, `${dev.replace(/\s+/g, '_')}-main.png`) });

    const popups = {
      summaryModal: () => openSummaryModal(),
      boothHistoryModal: () => { openBoothHistory(); setBoothHistoryMode('all'); },
      settingsModal: () => openSettingsModal(),
      resetModal: () => openResetModal(),
      editJobModal: () => openEditJobModal(jobs[0].id),
      closeJobModal: (img) => { openCloseJobModal(jobs[1].id); closeJobImages = [img, img, img, img]; renderImagePreviews('close'); },
      cancelJobModal: () => openCancelJobModal(jobs[2].id),
      persistentAlertModal: () => document.getElementById('persistentAlertModal').classList.remove('hidden'),
      keySetupModal: () => document.getElementById('keySetupModal').classList.remove('hidden'),
      // event plan: PIN check, setup (file step, then the review step with a drawn plan), full-plan popup
      planPinModal: () => openPlanSetup(),
      planSetupModal: () => showPlanSetup(),
      'planSetupModal (review)': () => {
        showPlanSetup();
        const c = document.createElement('canvas'); c.width = 1600; c.height = 1200;
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1600, 1200);
        const dots = [], used = [];
        for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) { dots.push({ x: 200 + i * 400, y: 1100 - k * 300, r: 4 }); used.push(k === 1); }
        planReview = { canvas: c, w: 1600, h: 1200, dots, used, grid: { lines: [200, 600, 1000, 1400], rows: [1100, 800, 500, 200] }, dotR: 4,
          booths: Array.from({ length: 8 }, (_, i) => ({ n: 'HB' + (i + 1), b: [240 + (i % 4) * 400, 560 + Math.floor(i / 4) * 300, 520 + (i % 4) * 400, 760 + Math.floor(i / 4) * 300],
            m: i % 3 ? `2${'ABCD'[i % 4]}1` : null, mx: i % 3 ? [200 + (i % 4) * 400, 800] : null, mi: i % 3 ? (i % 4) * 4 + 1 : -1, near: `2${'ABCD'[i % 4]}`, guess: i === 7 })) };
        showPlanReview();
      },
      planViewModal: async () => {
        const c = document.createElement('canvas'); c.width = 800; c.height = 600;
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 800, 600); g.strokeRect(100, 100, 100, 80);
        const blob = await new Promise(r => c.toBlob(r, 'image/png'));
        setActivePlan({ id: 'mc_plan', name: 'Hall 5–6', image: { path: 'plans/mc_plan.png', w: 800, h: 600 }, dotR: 3,
          booths: [{ n: jobs[0].booth, b: [100, 100, 200, 180], m: '3A1', mx: [150, 250], near: '3A' }] }, blob);
        openPlanView(jobs[0].id);
      },
    };
    for (const [id, open] of Object.entries(popups)) {
      await page.evaluate(() => { if (typeof closePlanSetup === 'function') closePlanSetup(); document.querySelectorAll('[id$="Modal"]').forEach(x => x.classList.add('hidden')); toggleLineChat(false); });
      try { await page.evaluate(`(${open.toString()})(${JSON.stringify(img)})`); }
      catch (e) { problems++; console.log(`FAIL  ${dev} · ${id}: could not open (${e.message.split('\n')[0]})`); continue; }
      await page.waitForTimeout(250);
      report(id, await check('#' + id.split(' ')[0]));
      if (shotDir) await page.screenshot({ path: path.join(shotDir, `${dev.replace(/\s+/g, '_')}-${id.replace(/[^\w-]+/g, '_')}.png`) });
    }
    // team chat opened
    await page.evaluate(() => { document.querySelectorAll('[id$="Modal"]').forEach(x => x.classList.add('hidden')); toggleLineChat(true); });
    await page.waitForTimeout(300);
    report('team chat open', await check('#lineChatWidget'));
    if (shotDir) await page.screenshot({ path: path.join(shotDir, `${dev.replace(/\s+/g, '_')}-chat.png`) });

    if (errors.length) { problems += errors.length; console.log(`FAIL  ${dev} · page errors: ${errors.slice(0, 3).join(' | ')}`); }
    await ctx.close();
  }
  await browser.close();
  console.log(problems ? `\n${problems} problem(s) found` : '\nAll phone checks passed');
  process.exit(problems ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
