// Report for PDF / printing: opens inside the app (no new window, which on an installed iPhone app had no way back),
// shows each job's photos as pictures, closes with a button, and still works in "print PDF then reset".
// Also checks the decorative motion effects never break the list (cards, counts, removal, tab bar).
// In-memory Supabase only.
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

async function device(browser, mock, name, role, label, ctxOpts) {
  const ctx = await browser.newContext(ctxOpts);
  await mock.attach(ctx, label);
  const page = await ctx.newPage();
  const errors = [];
  const popups = [];
  page.on('pageerror', e => errors.push(e.message));
  ctx.on('page', p => { if (p !== page) popups.push(p.url()); });
  page.on('dialog', d => d.dismiss().catch(() => {}));
  await page.goto(mock.APP_ORIGIN + '/');
  await page.fill('#loginName', name);
  await page.selectOption('#loginRole', role);
  await page.locator('button:has-text("เข้าสู่ระบบ")').first().evaluate(el => el.click());
  await page.waitForSelector('#appScreen:not(.hidden)');
  // count print requests instead of opening the print dialog
  await page.evaluate(() => { window.__prints = 0; window.print = () => { window.__prints++; }; });
  return { ctx, page, errors, popups };
}

// a new picture each time (a reused picture would come from the upload cache)
async function makeImage(page, color, label) {
  return page.evaluate(([color, label]) => {
    const c = document.createElement('canvas'); c.width = 320; c.height = 240;
    const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, 320, 240);
    g.fillStyle = '#fff'; g.font = 'bold 40px sans-serif'; g.fillText(label + ' ' + Math.random().toString(36).slice(2, 6), 20, 130);
    return c.toDataURL('image/jpeg', 0.8);
  }, [color, label]);
}

async function addJob(page, mode, details, images) {
  const before = await page.evaluate(() => jobs.length);
  await page.evaluate(([mode, details, images]) => {
    setJobMode(mode);
    newJobImages = images.slice();
    document.getElementById('jobDetails').value = details;
    document.getElementById('jobBooth').value = 'R' + Math.floor(Math.random() * 90 + 10);
    isSubmittingJob = false;
    submitNewJob();
  }, [mode, details, images]);
  await until(page, (n) => jobs.length > n, before);
}

(async () => {
  const mock = createMock({ indexPath });
  const browser = await chromium.launch();
  const C = await device(browser, mock, 'แอน', 'กลุ่ม Counter', 'C', { ...devices['iPhone 13'] });

  // jobs: one photo job with 2 photos, one typed job, one photo job with 1 photo
  const img1 = await makeImage(C.page, '#c0392b', 'ONE');
  const img2 = await makeImage(C.page, '#2471a3', 'TWO');
  const img3 = await makeImage(C.page, '#1e8449', 'THREE');
  await addJob(C.page, 'photo', '', [img1, img2]);
  await addJob(C.page, 'text', 'ไฟดับหลังบูธ', []);
  await addJob(C.page, 'photo', '', [img3]);
  const uploaded = await until(C.page, () => jobs.length === 3 && jobs.every(j => (j.images || []).every(s => !String(s).startsWith('data:'))), null, 15000);
  record('setup: 3 jobs saved, photos uploaded as links', uploaded);

  // another device gets the photos as links from Storage: its report must load them too
  const E = await device(browser, mock, 'ก๊อฟ', 'Electrical', 'E', { viewport: { width: 1280, height: 900 } });
  await until(E.page, () => jobs.length === 3 && jobs.every(j => (j.images || []).every(s => /^https?:/.test(String(s)))), null, 15000);
  await E.page.evaluate(() => exportJobsPDF());
  const eOk = await until(E.page, () => {
    const imgs = [...document.querySelectorAll('#printReport img.jt-rp-img')];
    return imgs.length === 3 && imgs.every(i => i.complete && i.naturalWidth > 0 && /^https?:/.test(i.src));
  }, null, 15000);
  record('other device: report loads the 3 photos from their links', eOk,
    JSON.stringify(await E.page.evaluate(() => [...document.querySelectorAll('#printReport img.jt-rp-img')].map(i => [i.naturalWidth, i.src.slice(0, 40)]))));
  await E.page.screenshot({ path: process.env.SHOT_DIR ? path.join(process.env.SHOT_DIR, 'report-pc.png') : '/dev/null' }).catch(() => {});
  await E.page.evaluate(() => closePrintReport());
  record('other device: no page errors', E.errors.length === 0, E.errors.join(' | '));

  // the phone was in the background while the computer opened: bring it back so its animations finish
  await C.page.bringToFront();
  await until(C.page, () => !document.getElementById('mobileTabBar').style.transform, null, 5000);

  // ---- report opens inside the app ----
  await C.page.evaluate(() => exportJobsPDF());
  const opened = await until(C.page, () => !!document.getElementById('printReport'));
  record('report opens inside the app (no new window)', opened && C.popups.length === 0, `popups ${C.popups.length}`);
  const photosOk = await until(C.page, () => {
    const imgs = [...document.querySelectorAll('#printReport img.jt-rp-img')];
    return imgs.length === 3 && imgs.every(i => i.complete && i.naturalWidth > 0);
  }, null, 15000);
  const photoInfo = await C.page.evaluate(() => [...document.querySelectorAll('#printReport img.jt-rp-img')].map(i => [i.naturalWidth, i.src.slice(0, 30)]));
  record('report shows every job photo as a picture (3 of 3 loaded)', photosOk, JSON.stringify(photoInfo));
  const photoRows = await C.page.evaluate(() => [...document.querySelectorAll('#printReport tbody tr')].map(tr => tr.querySelectorAll('img.jt-rp-img').length));
  record('photos sit in their own job row', JSON.stringify(photoRows.slice().sort()) === JSON.stringify([0, 1, 2]), JSON.stringify(photoRows));
  record('print / save dialog is asked for once, after photos load', await until(C.page, () => window.__prints === 1, null, 5000),
    `prints ${await C.page.evaluate(() => window.__prints)}`);

  // the close button is on screen and not covered (phone)
  const closeBox = await C.page.evaluate(() => {
    const b = document.getElementById('printReportCloseBtn').getBoundingClientRect();
    const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return { ok: b.top >= 0 && b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight && b.height >= 44 && hit && hit.closest('#printReportCloseBtn') !== null };
  });
  record('close button is visible and tappable on the phone', closeBox.ok, JSON.stringify(closeBox));
  // still visible after scrolling the report down
  await C.page.evaluate(() => { document.getElementById('printReport').scrollTop = 99999; });
  const stillThere = await C.page.evaluate(() => {
    const b = document.getElementById('printReportCloseBtn').getBoundingClientRect();
    return b.top >= 0 && b.bottom <= innerHeight;
  });
  record('close button stays on screen after scrolling the report', stillThere);

  // print view: only the report, without the buttons
  await C.page.emulateMedia({ media: 'print' });
  const printView = await C.page.evaluate(() => ({
    app: getComputedStyle(document.getElementById('appScreen')).display,
    chat: getComputedStyle(document.getElementById('lineChatWidget')).display,
    bar: getComputedStyle(document.querySelector('#printReport .jt-rp-bar')).display,
    pos: getComputedStyle(document.getElementById('printReport')).position
  }));
  record('print view shows only the report, no buttons', printView.app === 'none' && printView.chat === 'none' && printView.bar === 'none' && printView.pos === 'static', JSON.stringify(printView));
  await C.page.emulateMedia({ media: 'screen' });

  // close returns to the app
  await C.page.click('#printReportCloseBtn');
  const closed = await until(C.page, () => !document.getElementById('printReport') && !document.body.classList.contains('jt-printing'));
  record('close button returns to the app', closed);
  const usable = await C.page.evaluate(() => {
    const t = document.querySelector('#mobileTabBar button').getBoundingClientRect();
    const hit = document.elementFromPoint(t.left + t.width / 2, t.top + t.height / 2);
    return { ok: !!(hit && hit.closest('#mobileTabBar')), tf: document.getElementById('mobileTabBar').style.transform + '/' + getComputedStyle(document.getElementById('mobileTabBar')).transform, sy: scrollY, vv: [visualViewport.offsetTop, visualViewport.height, visualViewport.scale], hit: hit ? (hit.id || hit.className || hit.tagName) + ' < ' + (hit.parentElement && (hit.parentElement.id || hit.parentElement.className)) : null, t: [t.top, t.bottom, innerHeight] };
  });
  record('app is usable again after closing (tab bar not covered)', usable.ok, JSON.stringify(usable));

  // Escape also closes (computers)
  await C.page.evaluate(() => exportJobsPDF());
  await until(C.page, () => !!document.getElementById('printReport'));
  await C.page.keyboard.press('Escape');
  record('Escape key closes the report', await until(C.page, () => !document.getElementById('printReport')));

  // ---- print PDF then reset: the report keeps the old data and photos ----
  await C.page.evaluate(() => { window.__prints = 0; openResetModal(); document.getElementById('resetPinInput').value = '9999'; executeResetJobs('pdf'); });
  const resetDone = await until(C.page, () => jobs.length === 0, null, 15000);
  record('reset with PDF still clears the data', resetDone && mock.db.jobs.size === 0, `db ${mock.db.jobs.size}`);
  const kept = await until(C.page, () => {
    const r = document.getElementById('printReport');
    if (!r) return false;
    const imgs = [...r.querySelectorAll('img.jt-rp-img')];
    return r.querySelectorAll('tbody tr').length === 3 && imgs.length === 3 && imgs.every(i => i.complete && i.naturalWidth > 0);
  }, null, 15000);
  record('report made before the reset keeps all 3 jobs and photos', kept);
  record('reset report also asks to print once', await until(C.page, () => window.__prints === 1, null, 5000));
  await C.page.click('#printReportCloseBtn');
  record('reset report closes with the button', await until(C.page, () => !document.getElementById('printReport')));

  // a missing photo does not block the report
  await C.page.evaluate(() => {
    jobs = [{ id: 'job_x', jobLabel: 'ใบงานรูปหาย', jobMode: 'photo', booth: 'Q1', category: 'งานทั่วไป', details: '(ส่งใบงานด้วยรูปภาพ)', status: 'รอรับใบงาน', createdBy: 'แอน', createdAt: Date.now(), images: ['https://jt.local/storage/v1/object/public/job-media/media/missing.jpg'], closeImages: [], notes: [] }];
    window.__prints = 0;
    window.__rp = exportJobsPDF();
  });
  record('report with a missing photo still finishes and offers printing', await until(C.page, () => window.__prints === 1, null, 17000));
  await C.page.evaluate(() => closePrintReport());

  record('no page errors', C.errors.length === 0, C.errors.join(' | '));

  // ==================== motion effects: decoration only, the list must stay correct ====================
  const M1 = await device(browser, mock, 'แอน', 'กลุ่ม Counter', 'M1', { viewport: { width: 1280, height: 900 } });
  for (let i = 0; i < 6; i++) await addJob(M1.page, 'text', 'งานเคลื่อนไหว ' + i, []);
  const P = await device(browser, mock, 'ก๊อฟ', 'Electrical', 'P', { ...devices['iPhone 13'] });
  await until(P.page, () => document.querySelectorAll('#jobsList > [data-job-card]').length === 6, null, 10000);
  await until(P.page, () => !document.getElementById('mobileTabBar').style.transform, null, 5000);
  await P.page.evaluate(() => { window.scrollTo(0, document.getElementById('jobsList').getBoundingClientRect().top + scrollY - 120); });
  await P.page.waitForTimeout(400);

  // 4) skeleton only while the first load is running
  const skel = await P.page.evaluate(async () => {
    const saved = jobs; const savedDone = jobsFirstLoadDone;
    jobs = []; jobsFirstLoadDone = false; renderJobs();
    const shown = !!document.querySelector('#jobsList > [data-skeleton]') && !document.getElementById('jobsList').textContent.includes('ไม่พบรายการ');
    jobsFirstLoadDone = true; renderJobs();
    const empty = document.getElementById('jobsList').textContent.includes('ไม่พบรายการใบงานในหมวดนี้') && !document.querySelector('[data-skeleton]');
    jobs = saved; jobsFirstLoadDone = savedDone; renderJobs();
    return { shown, empty, back: document.querySelectorAll('#jobsList > [data-job-card]').length };
  });
  record('skeleton cards show only while loading, then the normal empty message', skel.shown && skel.empty && skel.back === 6, JSON.stringify(skel));
  record('after loading, the skeleton is gone', await P.page.evaluate(() => jobsFirstLoadDone && !document.querySelector('[data-skeleton]')));

  // 1) status change on screen: the badge text is the new status at once, the slide finishes cleanly
  const ids = await P.page.evaluate(() => [...document.querySelectorAll('#jobsList > [data-job-card]')].map(e => e.getAttribute('data-job-card')));
  await P.page.evaluate((id) => acceptJob(id), ids[0]);
  const badgeNow = await until(P.page, (id) => {
    const b = document.querySelector(`#jobsList > [data-job-card="${id}"] [data-st]`);
    return b && b.textContent === 'กำลังทำ';
  }, ids[0]);
  record('status badge text changes to the new status straight away', badgeNow);
  record('a card that only changes status gets no shrinking copy', await P.page.evaluate(() => document.querySelectorAll('#jobsList > [data-leaving]').length === 0));
  await P.page.waitForTimeout(800);
  const badgeAfter = await P.page.evaluate((id) => {
    const el = document.querySelector(`#jobsList > [data-job-card="${id}"]`);
    const b = el.querySelector('[data-st]');
    const rail = el.querySelector('[data-rail]');
    return { text: b.textContent, swap: b.classList.contains('jt-st-swap'), old: b.getAttribute('data-old'), rail: rail.style.background, flows: rail.children.length };
  }, ids[0]);
  record('status slide cleans up: no leftover old text, side stripe has the new colour', badgeAfter.text === 'กำลังทำ' && !badgeAfter.swap && !badgeAfter.old && badgeAfter.rail === 'var(--tint)' && badgeAfter.flows === 0, JSON.stringify(badgeAfter));

  // 7) counts: the text is the real number right away
  const counts = await P.page.evaluate(() => {
    const t = [...document.querySelectorAll('#categoryCards .jt-count')].map(e => e.textContent.trim());
    return { all: t[0], wait: t[1], doing: t[2], real: [jobs.length, jobs.filter(j => j.status === 'รอรับใบงาน').length, jobs.filter(j => j.status === 'กำลังทำ').length].join(',') };
  });
  record('category counts show the real numbers while rolling', [counts.all, counts.wait, counts.doing].join(',') === counts.real, JSON.stringify(counts));

  // 6) a job that leaves the filtered list shrinks away as a copy; the real card is gone at once
  await P.page.evaluate(() => selectCategory('รอรับใบงาน'));
  await P.page.waitForTimeout(600);
  const leaveId = await P.page.evaluate(() => document.querySelector('#jobsList > [data-job-card]').getAttribute('data-job-card'));
  await P.page.evaluate((id) => acceptJob(id), leaveId);
  const ghostInfo = await until(P.page, (id) => !document.querySelector(`#jobsList > [data-job-card="${id}"]`), leaveId)
    ? await P.page.evaluate((id) => {
      const g = document.querySelector('#jobsList > [data-leaving]');
      const noteIds = document.querySelectorAll(`[id="noteInput_${id}"]`).length;
      return { ghost: !!g, ghostIds: g ? g.querySelectorAll('[id]').length : -1, ghostCard: g ? g.hasAttribute('data-job-card') : null, noteIds, hidden: g ? g.getAttribute('aria-hidden') : null };
    }, leaveId) : null;
  record('leaving card: real card removed at once, a copy without ids shrinks away', !!ghostInfo && ghostInfo.ghost && ghostInfo.ghostIds === 0 && ghostInfo.ghostCard === false && ghostInfo.noteIds === 0 && ghostInfo.hidden === 'true', JSON.stringify(ghostInfo));
  record('the shrinking copy is removed afterwards', await until(P.page, () => !document.querySelector('#jobsList > [data-leaving]'), null, 3000));
  const filterOk = await P.page.evaluate(() => {
    const shown = [...document.querySelectorAll('#jobsList > [data-job-card]')].map(e => e.getAttribute('data-job-card'));
    const want = jobs.filter(j => j.status === 'รอรับใบงาน').map(j => j.id);
    return shown.length === want.length && want.every(id => shown.includes(id));
  });
  record('filtered list is exactly the waiting jobs', filterOk);
  // changing the filter itself does not make copies
  await P.page.evaluate(() => selectCategory('งานทั้งหมด'));
  record('changing the filter makes no shrinking copies', await P.page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(document.querySelectorAll('#jobsList > [data-leaving]').length === 0))))));

  // 3) swipe right still accepts; swipe left opens the job's chat input
  async function swipe(page, id, dx) {
    await page.evaluate(([id, dx]) => {
      const el = document.querySelector(`#jobsList > [data-job-card="${id}"]`);
      el.scrollIntoView({ block: 'center' });
      const target = el.querySelector('.glass-ticket-card p') || el.querySelector('.glass-ticket-card');
      const r = target.getBoundingClientRect();
      const x0 = r.left + r.width / 2, y = r.top + Math.min(10, r.height / 2);
      const ev = (type, x) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0 });
      target.dispatchEvent(ev('pointerdown', x0));
      for (let k = 1; k <= 10; k++) document.dispatchEvent(ev('pointermove', x0 + dx * k / 10));
      document.dispatchEvent(ev('pointerup', x0 + dx));
    }, [id, dx]);
  }
  const waitId = await P.page.evaluate(() => jobs.find(j => j.status === 'รอรับใบงาน').id);
  await swipe(P.page, waitId, 200);
  record('swipe right still accepts the job', await until(P.page, (id) => jobs.find(j => j.id === id)?.status === 'กำลังทำ', waitId, 5000));
  const chatId = await P.page.evaluate(() => jobs.find(j => j.status === 'รอรับใบงาน').id);
  await P.page.waitForTimeout(600);
  await swipe(P.page, chatId, -200);
  record('swipe left puts the cursor in that job\'s chat box', await until(P.page, (id) => document.activeElement && document.activeElement.id === 'noteInput_' + id, chatId, 3000));
  record('swipe left does not change the job', await P.page.evaluate((id) => jobs.find(j => j.id === id).status === 'รอรับใบงาน', chatId));
  await P.page.evaluate(() => document.activeElement && document.activeElement.blur());
  await P.page.waitForTimeout(600);
  record('swiped card springs back into place', await P.page.evaluate((id) => {
    const el = document.querySelector(`#jobsList > [data-job-card="${id}"]`);
    return !el.querySelector('.glass-ticket-card').style.transform && !el.classList.contains('is-dragging') && !el.classList.contains('is-left');
  }, chatId));
  // a short or vertical drag does nothing
  await swipe(P.page, chatId, -40);
  await P.page.waitForTimeout(500);
  record('short swipe does nothing', await P.page.evaluate((id) => document.activeElement?.id !== 'noteInput_' + id && jobs.find(j => j.id === id).status === 'รอรับใบงาน', chatId));

  // 5) new job from another device while scrolled away: pill appears, tapping it shows the job
  await P.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await P.page.waitForTimeout(500);
  await addJob(M1.page, 'text', 'ใบงานใหม่ ป้ายลอย', []);
  const pillOk = await until(P.page, () => { const p = document.getElementById('newJobPill'); return p && !p.hidden && /ใบงานใหม่ 1 ใบ/.test(p.textContent); }, null, 6000);
  record('new job while scrolled away: "ใบงานใหม่" pill appears', pillOk);
  await P.page.waitForTimeout(700); // let the pill finish sliding in
  const pillBox = await P.page.evaluate(() => {
    const p = document.getElementById('newJobPill').getBoundingClientRect();
    const tab = document.getElementById('mobileTabBar').getBoundingClientRect();
    const hit = document.elementFromPoint(p.left + p.width / 2, p.top + p.height / 2);
    return { ok: p.left >= 0 && p.right <= innerWidth && p.bottom <= tab.top + 0.5 && !!hit && hit.id === 'newJobPill', p: [p.left, p.top, p.right, p.bottom], tab: [tab.top, tab.bottom], w: innerWidth, h: innerHeight, hit: hit ? (hit.id || hit.className).toString().slice(0, 60) : null };
  });
  record('pill sits above the tab bar, on screen and tappable', pillBox.ok, JSON.stringify(pillBox));
  const newestId = await P.page.evaluate(() => jobs.find(j => j.details === 'ใบงานใหม่ ป้ายลอย').id);
  record('new card has the running light', await P.page.evaluate((id) => document.querySelector(`#jobsList > [data-job-card="${id}"]`).classList.contains('jt-newglow'), newestId));
  await P.page.click('#newJobPill');
  const shownAfter = await until(P.page, (id) => {
    const el = document.querySelector(`#jobsList > [data-job-card="${id}"]`);
    const r = el.getBoundingClientRect();
    return document.getElementById('newJobPill').hidden && r.bottom > 0 && r.top < innerHeight;
  }, newestId, 4000);
  record('tapping the pill hides it and brings the new job on screen', shownAfter);
  // own jobs never show the pill
  const M1pill = await M1.page.evaluate(() => { const p = document.getElementById('newJobPill'); return !p || p.hidden; });
  record('the sender does not get a pill for its own job', M1pill);

  // 2) press ripple: added and cleaned up, button text unchanged
  const ripple = await M1.page.evaluate(async () => {
    const b = document.querySelector('#categoryCards button');
    const text = b.textContent;
    const r = b.getBoundingClientRect();
    b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: r.left + 5, clientY: r.top + 5, button: 0 }));
    const during = b.querySelectorAll('.jt-ripple-host').length;
    await new Promise(res => setTimeout(res, 900));
    return { during, after: b.querySelectorAll('.jt-ripple-host').length, same: b.textContent === text };
  });
  record('button ripple appears and is cleaned up, text unchanged', ripple.during === 1 && ripple.after === 0 && ripple.same, JSON.stringify(ripple));
  const badgeSafe = await P.page.evaluate(() => {
    const b = document.querySelector('#mobileTabBar button[data-tabfx="chat"]');
    return getComputedStyle(b).position;
  });
  record('tab bar chat button keeps its layout (badge position)', badgeSafe === 'relative');

  // 8) tab bar icons animate and the buttons still work
  await P.page.tap('#mobileTabBar button[data-tabfx="sum"]');
  const sumOk = await until(P.page, () => !document.getElementById('summaryModal').classList.contains('hidden'));
  const sumAnim = await P.page.evaluate(() => [...document.querySelectorAll('#mobileTabBar .jt-tab-bar')].some(p => p.getAnimations().length > 0));
  record('tab "สรุป" bars animate and the summary still opens', sumOk && sumAnim, `open ${sumOk} anim ${sumAnim}`);
  await P.page.evaluate(() => closeModal('summaryModal'));
  await P.page.tap('#mobileTabBar button[data-tabfx="set"]');
  record('tab "ตั้งค่า" still opens settings', await until(P.page, () => !document.getElementById('settingsModal').classList.contains('hidden')));
  await P.page.evaluate(() => closeModal('settingsModal'));

  record('motion devices: no page errors', M1.errors.length === 0 && P.errors.length === 0, [...M1.errors, ...P.errors].join(' | '));

  // reduced motion: none of the effects run, everything still works
  const R = await device(browser, mock, 'ลด', 'Electrical', 'R', { ...devices['iPhone 13'], reducedMotion: 'reduce' });
  await until(R.page, () => document.querySelectorAll('#jobsList > [data-job-card]').length >= 6, null, 10000);
  await R.page.evaluate(() => selectCategory('รอรับใบงาน'));
  await R.page.waitForTimeout(300);
  const rId = await R.page.evaluate(() => document.querySelector('#jobsList > [data-job-card]').getAttribute('data-job-card'));
  await R.page.evaluate((id) => acceptJob(id), rId);
  const reduced = await until(R.page, (id) => !document.querySelector(`#jobsList > [data-job-card="${id}"]`), rId)
    ? await R.page.evaluate(() => {
      const b = document.querySelector('#categoryCards button');
      const r = b.getBoundingClientRect();
      b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: r.left + 5, clientY: r.top + 5, button: 0 }));
      return { ghosts: document.querySelectorAll('[data-leaving]').length, ripple: document.querySelectorAll('.jt-ripple-host').length, rolls: document.querySelectorAll('.jt-roll').length };
    }) : null;
  record('reduced motion: no copies, ripples or rolling numbers, list still updates', !!reduced && reduced.ghosts === 0 && reduced.ripple === 0 && reduced.rolls === 0, JSON.stringify(reduced));
  record('reduced motion: no page errors', R.errors.length === 0, R.errors.join(' | '));

  await browser.close();
  const failed = results.filter(r => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
