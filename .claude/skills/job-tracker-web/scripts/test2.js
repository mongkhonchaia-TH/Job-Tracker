// Edge-case tests: concurrent notes, CAS fallback, offline start, session restore, appointment alert, PDF.
const { chromium } = require('playwright');
const path = require('path');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}
async function tap(page, sel) { await page.locator(sel).first().evaluate(el => el.click()); }
async function timeUntil(page, fn, arg, timeout = 8000) {
  const t0 = Date.now();
  try { await page.waitForFunction(fn, arg, { timeout, polling: 10 }); return Date.now() - t0; } catch (e) { return -1; }
}
async function device(browser, mock, label, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await mock.attach(ctx, label);
  if (opts.blockSupabaseFirst) {
    let blocked = true;
    await ctx.route(/supabase\.co\/rest\/v1\//, (route) => blocked ? route.abort('internetdisconnected') : route.fallback());
    ctx.__unblock = () => { blocked = false; };
  }
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });
  page.on('dialog', d => { errors.push('dialog: ' + d.message()); d.accept(); });
  await page.goto(mock.APP_ORIGIN + '/');
  return { ctx, page, errors, label };
}
async function login(dev, name, role) {
  await dev.page.fill('#loginName', name);
  await dev.page.selectOption('#loginRole', role);
  await tap(dev.page, 'button.jt-go');
  await dev.page.waitForSelector('#appScreen:not(.hidden)');
}

(async () => {
  const mock = createMock({ indexPath });
  const browser = await chromium.launch();
  const A = await device(browser, mock, 'A');
  const B = await device(browser, mock, 'B');
  await login(A, 'ปอน', 'กลุ่ม Counter');
  await login(B, 'ก๊อฟ', 'Electrical');
  await A.page.waitForTimeout(700);

  await A.page.evaluate(() => focusNewJobComposer()); // a popup on a computer
  await A.page.fill('#jobDetails', 'ทดสอบพร้อมกัน');
  await tap(A.page, '#submitJobBtn');
  await B.page.waitForFunction(() => jobs.length === 1);
  const id = await A.page.evaluate(() => jobs[0].id);
  await A.page.waitForTimeout(1600);

  // 1) two people send ticket notes at the same moment -> both kept
  await Promise.all([
    A.page.evaluate((id) => { document.getElementById('noteInput_' + id).value = 'จาก A'; addPostSubmitNote(id); }, id),
    B.page.evaluate((id) => { document.getElementById('noteInput_' + id).value = 'จาก B'; addPostSubmitNote(id); }, id)
  ]);
  await A.page.waitForTimeout(2500);
  const dbNotes = (mock.db.jobs.get(id).data.notes || []).map(n => n.text);
  record('concurrent notes: both saved in DB', dbNotes.includes('จาก A') && dbNotes.includes('จาก B'), JSON.stringify(dbNotes));
  const viewA = await A.page.evaluate((id) => jobs.find(j => j.id === id).notes.map(n => n.text), id);
  const viewB = await B.page.evaluate((id) => jobs.find(j => j.id === id).notes.map(n => n.text), id);
  record('concurrent notes: both screens show both', ['จาก A', 'จาก B'].every(t => viewA.includes(t) && viewB.includes(t)), `A=${viewA} B=${viewB}`);

  // 2) server rejects JSON-path filters -> fall back to plain update, action still saved
  await A.ctx.route(/supabase\.co\/rest\/v1\/jobs\?.*updatedAt/, (route, req) => {
    if (req.method() === 'PATCH') return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST100', message: 'failed to parse filter' }) });
    return route.fallback();
  });
  await A.page.evaluate((id) => { document.getElementById('noteInput_' + id).value = 'หลัง fallback'; addPostSubmitNote(id); }, id);
  await A.page.waitForTimeout(2500);
  record('CAS unsupported -> fallback write still saves', (mock.db.jobs.get(id).data.notes || []).some(n => n.text === 'หลัง fallback'));
  const toastsA = await A.page.evaluate(() => Array.from(document.querySelectorAll('#toastContainer > div')).map(d => d.textContent));
  record('no error toast on fallback', !toastsA.some(t => /ไม่สำเร็จ/.test(t)), JSON.stringify(toastsA));

  // 3) appointment reaching its time pops alert for Electrical
  const now = new Date(Date.now() + 70 * 1000);
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  await A.page.evaluate(({ hh, mm }) => {
    selectNewJobCategory('งานนัดหมาย');
    document.getElementById('jobScheduleTime').value = `${hh}:${mm}`;
    document.getElementById('jobDetails').value = 'นัดติดตั้ง';
    submitNewJob();
  }, { hh, mm });
  await B.page.waitForFunction(() => jobs.some(j => j.details === 'นัดติดตั้ง'));
  const notYet = await B.page.evaluate(() => document.getElementById('persistentAlertModal').classList.contains('hidden'));
  record('appointment: no alert before time', notYet);
  const apptMs = await timeUntil(B.page, () => !document.getElementById('persistentAlertModal').classList.contains('hidden') && /นัดหมาย/.test(document.getElementById('alertModalTitle').textContent), undefined, 80000);
  record('appointment: alert pops at time', apptMs >= 0, `${apptMs}ms`);
  await B.page.evaluate(() => acknowledgeAlert());

  // 4) PDF export opens the report inside the app (no pop-up window; test11.js checks it in detail)
  const [popup] = await Promise.all([
    A.page.waitForEvent('popup', { timeout: 1500 }).catch(() => null),
    A.page.evaluate(() => { window.print = () => {}; exportJobsPDF(); })
  ]);
  const reportOk = await A.page.evaluate(() => { const r = document.getElementById('printReport'); return !!r && r.textContent.includes('รายงานสรุปผลการดำเนินงาน'); });
  record('PDF/print report opens', !popup && reportOk);
  if (popup) await popup.close();
  await A.page.evaluate(() => closePrintReport());

  // 5) session restore after reload (stays logged in, data back)
  await B.page.reload();
  await B.page.waitForSelector('#appScreen:not(.hidden)', { timeout: 5000 }).catch(() => {});
  const restored = await timeUntil(B.page, () => currentUser?.name === 'ก๊อฟ' && jobs.length === 2);
  record('reload keeps session and data', restored >= 0, `${restored}ms`);
  const bSeen = await timeUntil(A.page, () => onlineUsers.some(u => u.name === 'ก๊อฟ'), undefined, 5000);
  record('others still see user after reload', bSeen >= 0);

  // 5a) device backup: only changed items are stored, and a reload without server shows them
  await B.page.waitForTimeout(1600);
  const idbInfo = await B.page.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('jt_offline_db');
    r.onsuccess = () => {
      const tx = r.result.transaction('kv_store', 'readonly');
      const st = tx.objectStore('kv_store');
      const k = st.getAllKeys(); const idx = st.get('jt_jobs_index');
      tx.oncomplete = () => res({ keys: k.result, idx: idx.result });
    };
  }));
  const jobKeys = idbInfo.keys.filter(k => String(k).startsWith('jt_job:'));
  record('device backup stores each job separately', jobKeys.length === 2 && (idbInfo.idx || []).length === 2 && !idbInfo.keys.includes('jt_jobs_cache'), JSON.stringify(idbInfo.keys));
  const offlineJobs = (route) => route.abort('internetdisconnected');
  await B.ctx.route(/supabase\.co\/rest\/v1\/jobs/, offlineJobs);
  await B.page.reload();
  await B.page.waitForSelector('#appScreen:not(.hidden)', { timeout: 5000 }).catch(() => {});
  const offMs = await timeUntil(B.page, () => jobs.length === 2 && document.querySelectorAll('#jobsList > [data-job-card]').length === 2, undefined, 6000);
  record('reload without server shows jobs from device backup', offMs >= 0, `${offMs}ms`);
  await B.ctx.unroute(/supabase\.co\/rest\/v1\/jobs/, offlineJobs);
  await B.page.waitForTimeout(1500);

  // 5b) reset when server refuses to delete -> nothing hidden anywhere, data intact
  mock.setRpcAvailable(false);
  await A.ctx.route(/supabase\.co\/rest\/v1\/(jobs|chat_messages|system_alerts)/, (route, req) => {
    if (req.method() === 'DELETE') return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: '42501', message: 'permission denied for table jobs' }) });
    return route.fallback();
  });
  const epochBefore = await B.page.evaluate(() => lastResetEpoch);
  const dialogsBefore = A.errors.filter(e => /dialog:/.test(e)).length;
  await A.page.evaluate(() => { document.getElementById('resetPinInput').value = '9999'; executeResetJobs(); });
  await A.page.waitForFunction(() => !isResettingInProgress, null, { timeout: 15000 });
  await A.page.waitForTimeout(800);
  const failDialog = A.errors.filter(e => /dialog:/.test(e)).slice(dialogsBefore).join(' ');
  record('failed reset: user told data is intact', /ข้อมูลยังอยู่ครบ/.test(failDialog), failDialog.slice(0, 120));
  record('failed reset: DB untouched', mock.db.jobs.size === 2);
  const aCount = await A.page.evaluate(() => jobs.length);
  const bState = await B.page.evaluate(() => ({ n: jobs.length, e: lastResetEpoch }));
  record('failed reset: both screens still show jobs', aCount === 2 && bState.n === 2 && bState.e === epochBefore, `A=${aCount} B=${bState.n}`);
  mock.setRpcAvailable(true);
  await A.page.waitForTimeout(2600);

  // 6) app opened while offline, then network returns -> connects by itself
  const D = await device(browser, mock, 'D', { blockSupabaseFirst: true });
  await D.page.waitForTimeout(12000);
  const offText = await D.page.textContent('#loginConnStatus');
  record('offline start shows retry message', /ลองใหม่/.test(offText), offText.trim());
  D.ctx.__unblock();
  const recMs = await timeUntil(D.page, () => /พร้อมใช้งาน/.test(document.getElementById('loginConnStatus').textContent), undefined, 15000);
  record('offline start recovers automatically', recMs >= 0, `${recMs}ms`);
  await login(D, 'ดี', 'ผู้เยี่ยมชม');
  const dJobs = await timeUntil(D.page, () => jobs.length === 2, undefined, 5000);
  record('viewer loads jobs after recovery', dJobs >= 0);
  await D.page.waitForTimeout(400);
  const viewerButtons = await D.page.evaluate(() => document.querySelectorAll('#jobsList button:not(.jt-rd)').length);
  const viewerInputs = await D.page.evaluate(() => document.querySelectorAll('#jobsList input[id^="noteInput_"]').length);
  record('viewer has only share buttons, no chat input', viewerInputs === 0 && viewerButtons === 2, `buttons=${viewerButtons} inputs=${viewerInputs}`);

  const errs = [...A.errors, ...B.errors, ...D.errors].filter(e => !/dialog:/.test(e) && !/internetdisconnected|Failed to fetch|ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(e));
  console.log('\nUnexpected errors:', errs.slice(0, 20));
  const fails = results.filter(r => !r.ok);
  console.log(`\n${results.length - fails.length}/${results.length} passed`);
  await browser.close();
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
