// In-app notifications: banner (toast) + sound on the other device for a new job, team chat, accept, close,
// cancel and chat inside a job; the big alert box for "ตามงาน" and for a job late over 30 minutes;
// join/leave banners. The banner must be visible on top (not covered). In-memory Supabase only.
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

async function device(browser, mock, name, role, label, opts) {
  const ctx = await browser.newContext(opts);
  await mock.attach(ctx, label);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.dismiss().catch(() => {}));
  await page.goto(mock.APP_ORIGIN + '/');
  await page.fill('#loginName', name);
  await page.selectOption('#loginRole', role);
  // count banners and sounds from before login (join banners come right after)
  await page.evaluate(() => {
    window.__toasts = []; window.__sounds = 0;
    const st = showToast; showToast = function (t) { window.__toasts.push(t); return st.apply(this, arguments); };
    const ps = playConfiguredSound; playConfiguredSound = function () { window.__sounds++; return ps.apply(this, arguments); };
  });
  await page.locator('button.jt-go').first().evaluate(el => el.click());
  await page.waitForSelector('#appScreen:not(.hidden)');
  return { ctx, page, errors };
}
const hasToast = (page, prefix) => until(page, (p) => window.__toasts.some(t => t.startsWith(p)), prefix);
// the newest banner is shown, fully opaque and not covered by anything
const bannerOnTop = (page) => page.evaluate(() => {
  const el = document.querySelector('#toastContainer > div:last-child');
  if (!el) return { ok: false, why: 'no banner' };
  const r = el.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  const ok = r.top >= 0 && r.bottom <= innerHeight && r.height > 30 && getComputedStyle(el).opacity === '1' && !!hit && el.contains(hit);
  return { ok, top: Math.round(r.top), h: Math.round(r.height), op: getComputedStyle(el).opacity, hit: hit && (hit.id || String(hit.className).slice(0, 30)) };
});
// the banner slides in: give it up to 3 s (a server without a graphics card draws only a few frames a second)
const bannerShown = async (page) => { let b; for (let i = 0; i < 30; i++) { b = await bannerOnTop(page); if (b.ok) break; await page.waitForTimeout(100); } return b; };

(async () => {
  const mock = createMock({ indexPath });
  const browser = await chromium.launch();
  const A = await device(browser, mock, 'แอน', 'กลุ่ม Counter', 'A', { viewport: { width: 1280, height: 900 } });
  await A.page.waitForTimeout(2500);
  const B = await device(browser, mock, 'ก๊อฟ', 'Electrical', 'B', { ...devices['iPhone 13'] });
  await B.page.bringToFront();

  record('A sees "ก๊อฟ เข้าสู่ระบบแล้ว"', await until(A.page, () => window.__toasts.some(t => t.includes('ก๊อฟ เข้าสู่ระบบแล้ว')), null, 12000));

  // new job from A
  await A.page.evaluate(() => { setJobMode('text'); document.getElementById('jobDetails').value = 'ทดสอบแจ้งเตือน'; document.getElementById('jobBooth').value = 'N1'; isSubmittingJob = false; submitNewJob(); });
  record('phone: new job banner + sound', await hasToast(B.page, 'ใบงานใหม่') && await B.page.evaluate(() => window.__sounds >= 1), JSON.stringify(await B.page.evaluate(() => [window.__toasts, window.__sounds])));
  const top1 = await bannerShown(B.page);
  record('phone: banner is visible on top of the screen', top1.ok, JSON.stringify(top1));
  record('sender does not get its own "new job" banner', !(await A.page.evaluate(() => window.__toasts.some(t => t.startsWith('ใบงานใหม่')))));

  // team chat from A
  await A.page.evaluate(() => { document.getElementById('chatInput').value = 'สวัสดีทีม'; lastChatSentAt = 0; sendChatMessage(); });
  record('phone: team chat banner', await hasToast(B.page, 'แอน'));

  // chat inside a job from B
  await B.page.evaluate(() => { const id = jobs[0].id; const inp = document.getElementById('noteInput_' + id); inp.value = 'ถึงหน้างานแล้ว'; });
  await B.page.evaluate(() => addPostSubmitNote(jobs[0].id));
  record('computer: chat inside a job banner', await hasToast(A.page, 'แชทใน'));

  // accept and close by B -> A (who created it)
  await B.page.evaluate(() => acceptJob(jobs[0].id));
  record('computer: "รับใบงานแล้ว" banner + sound for the creator', await hasToast(A.page, 'รับใบงานแล้ว:') && await A.page.evaluate(() => window.__sounds >= 1));
  const top2 = await bannerShown(A.page);
  record('computer: banner is visible on top', top2.ok, JSON.stringify(top2));
  await B.page.waitForTimeout(1200); // past the double-tap guard
  await B.page.evaluate(() => { openCloseJobModal(jobs[0].id); document.getElementById('closeJobNote').value = 'เรียบร้อย'; confirmCloseJob(); });
  record('computer: "ปิดงานเรียบร้อย" banner', await hasToast(A.page, 'ปิดงานเรียบร้อย:'));

  // a second job, cancelled by A -> B
  await A.page.evaluate(() => { setJobMode('text'); document.getElementById('jobDetails').value = 'งานที่จะยกเลิก'; document.getElementById('jobBooth').value = 'N2'; isSubmittingJob = false; submitNewJob(); });
  await until(B.page, () => jobs.length === 2);
  await A.page.waitForTimeout(1200);
  await A.page.evaluate(() => { openCancelJobModal(jobs.find(x => x.details === 'งานที่จะยกเลิก').id); document.getElementById('cancelJobReason').value = 'ลูกค้ายกเลิก'; confirmCancelJob(); });
  record('phone: "ยกเลิกใบงาน" banner', await hasToast(B.page, 'ยกเลิกใบงาน:'));

  // "ตามงาน" from A -> big alert box on the Electrical phone, with repeating sound
  await A.page.evaluate(() => { setJobMode('text'); document.getElementById('jobDetails').value = 'ตามงานนี้'; document.getElementById('jobBooth').value = 'N3'; isSubmittingJob = false; submitNewJob(); });
  await until(B.page, () => jobs.some(j => j.details === 'ตามงานนี้'));
  await B.page.evaluate(() => { window.__sounds = 0; });
  await A.page.evaluate(() => sendFollowUpAlert(jobs.find(j => j.details === 'ตามงานนี้').id));
  const fuOpen = await until(B.page, () => !document.getElementById('persistentAlertModal').classList.contains('hidden'));
  await B.page.waitForTimeout(3300);
  const fu = await B.page.evaluate(() => {
    const m = document.getElementById('persistentAlertModal'); const r = m.querySelector('.glass-panel').getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + 20);
    return { title: document.getElementById('alertModalTitle').textContent, onTop: !!(hit && m.contains(hit)), sounds: window.__sounds };
  });
  record('phone: "ตามงาน" opens the alert box on top, sound repeats', fuOpen && /ตามงาน/.test(fu.title) && fu.onTop && fu.sounds >= 2, JSON.stringify(fu));
  await B.page.evaluate(() => acknowledgeAlert());
  await B.page.evaluate(() => { window.__sounds = 0; });
  await B.page.waitForTimeout(3300);
  record('acknowledging stops the alert and its sound', await B.page.evaluate(() => document.getElementById('persistentAlertModal').classList.contains('hidden') && window.__sounds === 0));

  // a job waiting over 30 minutes (in the database, reaches the phone by the background check): alert box opens by itself
  mock.db.jobs.set('job_late', { id: 'job_late', data: { jobLabel: 'ใบงานค้าง', jobMode: 'text', booth: 'L1', category: 'งานทั่วไป', details: 'ค้างนาน', status: 'รอรับใบงาน', createdBy: 'แอน', createdAt: Date.now() - 31 * 60000, updatedAt: Date.now(), images: [], closeImages: [], notes: [], followUpCount: 0 }, created_at: mock.nextCreatedAt() });
  record('phone: job late over 30 minutes opens the alert box by itself', await until(B.page, () => !document.getElementById('persistentAlertModal').classList.contains('hidden') && document.getElementById('alertModalTitle').textContent.includes('ใบงานค้าง'), null, 40000),
    JSON.stringify(await B.page.evaluate(() => ({ has: jobs.some(j => j.id === 'job_late'), title: document.getElementById('alertModalTitle').textContent }))));
  await B.page.evaluate(() => acknowledgeAlert());
  record('counter staff do not get the late-job alert box', await A.page.evaluate(() => { jobs.push({ id: 'job_late2', jobLabel: 'ค้าง2', jobMode: 'text', booth: 'L2', category: 'งานทั่วไป', details: 'x', status: 'รอรับใบงาน', createdBy: 'แอน', createdAt: Date.now() - 31 * 60000, images: [], closeImages: [], notes: [] }); checkOverdueAndScheduledJobs(); return document.getElementById('persistentAlertModal').classList.contains('hidden'); }));

  // sound off in settings: banner still shows, no sound
  await B.page.evaluate(() => { document.getElementById('optSound').checked = false; window.__sounds = 0; window.__realSounds = 0; const ctxProto = (window.AudioContext || window.webkitAudioContext).prototype; const orig = ctxProto.createOscillator; ctxProto.createOscillator = function () { window.__realSounds++; return orig.apply(this, arguments); }; });
  const nNew = await B.page.evaluate(() => window.__toasts.filter(t => t.startsWith('ใบงานใหม่')).length);
  await A.page.evaluate(() => { setJobMode('text'); document.getElementById('jobDetails').value = 'เงียบ'; document.getElementById('jobBooth').value = 'N4'; isSubmittingJob = false; submitNewJob(); });
  const quietBanner = await until(B.page, (n) => window.__toasts.filter(t => t.startsWith('ใบงานใหม่')).length > n, nNew);
  await B.page.waitForTimeout(300);
  record('sound turned off: banner still shows, no tone played', quietBanner && await B.page.evaluate(() => window.__realSounds === 0), JSON.stringify(await B.page.evaluate(() => window.__realSounds)));
  await B.page.evaluate(() => { document.getElementById('optSound').checked = true; });

  // leave
  await B.page.evaluate(() => handleLogout());
  record('A sees "ก๊อฟ ออกจากระบบแล้ว"', await until(A.page, () => window.__toasts.some(t => t.includes('ก๊อฟ ออกจากระบบแล้ว')), null, 12000));

  record('no page errors', A.errors.length === 0 && B.errors.length === 0, [...A.errors, ...B.errors].join(' | '));
  await browser.close();
  const passed = results.filter(r => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
