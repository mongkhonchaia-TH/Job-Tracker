// End-to-end multi-device test of index.html against the in-memory Supabase mock.
// Usage: node test.js <path-to-index.html> [--shots]
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const SHOTS = process.argv.includes('--shots');
const shotDir = path.join(__dirname, 'shots');
if (SHOTS) fs.mkdirSync(shotDir, { recursive: true });

const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}

async function makeDevice(browser, mock, label) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: mock.APP_ORIGIN });
  await mock.attach(ctx, label);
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

async function tap(page, sel) {
  await page.locator(sel).first().evaluate(el => el.click());
}

async function timeUntil(page, fn, arg, timeout = 8000) {
  const t0 = Date.now();
  try {
    await page.waitForFunction(fn, arg, { timeout, polling: 5 });
    return Date.now() - t0;
  } catch (e) {
    return -1;
  }
}

function makePngBuffer() {
  // 1x1 red PNG
  return Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
}

(async () => {
  const mock = createMock({ indexPath });
  const browser = await chromium.launch();
  const A = await makeDevice(browser, mock, 'A');
  const B = await makeDevice(browser, mock, 'B');

  // ---- load / connection
  const connA = await timeUntil(A.page, () => /พร้อมใช้งาน/.test(document.getElementById('loginConnStatus').textContent));
  record('A connects to Supabase on load', connA >= 0, `${connA}ms`);
  await login(A, 'ปอน', 'กลุ่ม Counter');
  await login(B, 'ก๊อฟ', 'Electrical');

  const presenceMs = await timeUntil(A.page, () => onlineUsers.some(u => u.name === 'ก๊อฟ'));
  record('A sees B online', presenceMs >= 0, `${presenceMs}ms`);
  const presenceMs2 = await timeUntil(B.page, () => onlineUsers.some(u => u.name === 'ปอน'));
  record('B sees A online', presenceMs2 >= 0, `${presenceMs2}ms`);
  await A.page.waitForTimeout(800);

  // ---- create text job (on a computer the new-job form is a popup: open it like the "ส่งใบงานใหม่" button does)
  await A.page.evaluate(() => focusNewJobComposer());
  await A.page.waitForTimeout(150); // the form moves the cursor to the details box 60 ms after opening
  await A.page.fill('#jobBooth', 'A12');
  await A.page.fill('#jobDetails', 'ปลั๊กไฟไม่ติด');
  const t0 = Date.now();
  await tap(A.page, '#submitJobBtn');
  const recvMs = await timeUntil(B.page, () => jobs.some(j => j.booth === 'A12'));
  record('B receives new job (latency)', recvMs >= 0 && recvMs < 1500, `${recvMs}ms`);
  const jobId = await A.page.evaluate(() => jobs.find(j => j.booth === 'A12')?.id);
  record('job saved to DB', mock.db.jobs.has(jobId));

  // ---- accept by B
  await B.page.evaluate((id) => acceptJob(id), jobId);
  const accMs = await timeUntil(A.page, (id) => jobs.find(j => j.id === id)?.status === 'กำลังทำ', jobId);
  record('A sees accept', accMs >= 0, `${accMs}ms`);
  await A.page.waitForTimeout(1800);
  record('accept persisted in DB', mock.db.jobs.get(jobId)?.data?.status === 'กำลังทำ' && mock.db.jobs.get(jobId)?.data?.acceptedBy === 'ก๊อฟ');

  // ---- ticket note
  await A.page.fill(`#noteInput_${jobId}`, 'รีบหน่อยนะ');
  await A.page.press(`#noteInput_${jobId}`, 'Enter');
  const noteMs = await timeUntil(B.page, (id) => (jobs.find(j => j.id === id)?.notes || []).some(n => n.text === 'รีบหน่อยนะ'), jobId);
  record('B gets ticket note', noteMs >= 0, `${noteMs}ms`);
  await A.page.waitForTimeout(1600);
  record('note persisted once in DB', (mock.db.jobs.get(jobId)?.data?.notes || []).filter(n => n.text === 'รีบหน่อยนะ').length === 1);

  // ---- team chat (opened from the side bar on a computer)
  await A.page.evaluate(() => toggleLineChat(true));
  await A.page.fill('#chatInput', 'สวัสดีทีม');
  await A.page.press('#chatInput', 'Enter');
  const chatMs = await timeUntil(B.page, () => chatMessages.some(m => m.text === 'สวัสดีทีม'));
  record('B gets team chat', chatMs >= 0, `${chatMs}ms`);

  // ---- follow-up alert -> persistent modal on electrical
  await tap(A.page, `button[onclick^="sendFollowUpAlert"]`);
  const alertMs = await timeUntil(B.page, () => !document.getElementById('persistentAlertModal').classList.contains('hidden'));
  record('B gets urgent follow-up modal', alertMs >= 0, `${alertMs}ms`);
  if (alertMs >= 0) await tap(B.page, 'button:has-text("รับทราบและหยุดเสียงเตือน")');

  // ---- photo job
  await tap(A.page, '#modePhotoBtn');
  await A.page.setInputFiles('#newPhotoAttachmentBox input[multiple]', [{ name: 'p.png', mimeType: 'image/png', buffer: makePngBuffer() }]);
  await A.page.waitForFunction(() => newJobImages.length === 1);
  await A.page.evaluate(() => focusNewJobComposer());
  await A.page.waitForTimeout(150); // the form moves the cursor to the details box 60 ms after opening
  await A.page.fill('#jobBooth', 'B05');
  await tap(A.page, '#submitJobBtn');
  const photoMs = await timeUntil(B.page, () => (jobs.find(j => j.booth === 'B05')?.images || []).length === 1);
  record('B receives photo job with image', photoMs >= 0, `${photoMs}ms`);

  // ---- close job by B with note
  await B.page.evaluate((id) => openCloseJobModal(id), jobId);
  await B.page.fill('#closeJobNote', 'เปลี่ยนปลั๊กแล้ว');
  await tap(B.page, 'button:has-text("ยืนยันปิดงานทันที")');
  const closeMs = await timeUntil(A.page, (id) => jobs.find(j => j.id === id)?.status === 'งานเสร็จแล้ว', jobId);
  record('A sees job closed', closeMs >= 0, `${closeMs}ms`);

  // ---- edit / cancel / restore on photo job by A
  const job2 = await A.page.evaluate(() => jobs.find(j => j.booth === 'B05')?.id);
  await A.page.evaluate((id) => openEditJobModal(id), job2);
  await A.page.fill('#editJobBooth', 'B06');
  await tap(A.page, 'button:has-text("บันทึกทันที")');
  const editMs = await timeUntil(B.page, (id) => jobs.find(j => j.id === id)?.booth === 'B06', job2);
  record('B sees edit', editMs >= 0, `${editMs}ms`);
  await A.page.waitForTimeout(500);
  await A.page.evaluate((id) => openCancelJobModal(id), job2);
  await A.page.fill('#cancelJobReason', 'ส่งซ้ำ');
  await tap(A.page, 'button:has-text("ยืนยันยกเลิกทันที")');
  const cancelMs = await timeUntil(B.page, (id) => jobs.find(j => j.id === id)?.status === 'ยกเลิกใบงาน', job2);
  record('B sees cancel', cancelMs >= 0, `${cancelMs}ms`);
  await A.page.waitForTimeout(500);
  await A.page.evaluate((id) => restoreCancelledJob(id), job2);
  const restoreMs = await timeUntil(B.page, (id) => jobs.find(j => j.id === id)?.status === 'รอรับใบงาน', job2);
  record('B sees restore', restoreMs >= 0, `${restoreMs}ms`);
  await A.page.waitForTimeout(1600);
  record('photo kept after edit in DB', (mock.db.jobs.get(job2)?.data?.images || []).length === 1);

  // ---- realtime channel divergence: simulate B switching apps (visibility resume) a few times
  await B.page.evaluate(() => { handleAppResume(); });
  await B.page.waitForTimeout(400);
  await B.page.evaluate(() => { handleAppResume(); });
  await B.page.waitForTimeout(1500);
  const before = mock.stats.wsBroadcastFanout.length;
  await A.page.evaluate(() => toggleLineChat(true));
  await A.page.fill('#chatInput', 'ทดสอบหลังสลับแอป');
  await A.page.press('#chatInput', 'Enter');
  await B.page.waitForTimeout(800);
  const fan = mock.stats.wsBroadcastFanout.slice(before).find(f => f.event === 'chat_sent');
  record('broadcast still reaches B after B resumed app', !!fan && fan.recipients >= 1, fan ? `recipients=${fan.recipients}` : 'no broadcast');
  const presAfter = await timeUntil(A.page, () => presenceUsers.some(u => u.name === 'ก๊อฟ'), undefined, 3000);
  record('A still sees B via realtime presence after resume', presAfter >= 0);

  // ---- summary / CSV
  await tap(A.page, 'button:has-text("สรุปใบงาน")');
  const sumOk = await A.page.locator('#summaryContent table').count();
  record('summary modal renders', sumOk === 1);
  const [dl] = await Promise.all([
    A.page.waitForEvent('download', { timeout: 3000 }).catch(() => null),
    tap(A.page, 'button:has-text("ดาวน์โหลดไฟล์ Excel (CSV)")')
  ]);
  record('CSV export downloads', !!dl);
  await tap(A.page, '#summaryModal button:has-text("ปิด")');

  // ---- sound graph check: overtone must go through its gain node
  const soundOk = await A.page.evaluate(() => {
    const src = scheduleIosTone.toString();
    return /overGain\.connect\(ctx\.destination\)/.test(src);
  });
  record('iOS chime overtone routed through gain envelope', soundOk);

  // ---- XSS hardening: malicious row pushed directly to DB
  await A.page.evaluate(() => { window.__pwned = 0; });
  await B.page.evaluate(() => { window.__pwned = 0; });
  mock.db.jobs.set('job_evil', { id: 'job_evil', created_at: mock.nextCreatedAt(), data: {
    jobLabel: 'x', jobMode: 'photo', booth: 'Z', category: 'งานทั่วไป', details: 'd', status: 'รอรับใบงาน', createdBy: 'evil', createdAt: Date.now(),
    images: ['x" onerror="window.__pwned=1'], closeImages: [], notes: [{ sender: 's', role: 'r', time: '<img src=x onerror="window.__pwned=2">', text: 't' }]
  } });
  await A.page.evaluate(() => fetchJobs(true, true));
  await A.page.waitForTimeout(600);
  const pwned = await A.page.evaluate(() => window.__pwned);
  record('malicious DB content does not execute script', pwned === 0, `__pwned=${pwned}`);
  mock.db.jobs.delete('job_evil');
  await A.page.evaluate(() => fetchJobs(true, true));

  // ---- polling bandwidth: bytes transferred by background sync over 26s with a heavy job list
  const bigImg = 'data:image/jpeg;base64,' + 'A'.repeat(150000);
  for (let i = 0; i < 40; i++) {
    const id = `job_bulk_${i}`;
    mock.db.jobs.set(id, { id, created_at: mock.nextCreatedAt(), data: {
      seqNumber: 100 + i, jobLabel: `ใบงานที่ ${100 + i}`, jobMode: 'photo', booth: 'K' + i, category: 'งานทั่วไป', details: 'bulk', status: 'งานเสร็จแล้ว',
      createdBy: 'ปอน', createdAt: Date.now() - 1000, images: [bigImg], closeImages: [], notes: [], followUpCount: 0, updatedAt: Date.now() - 1000
    } });
  }
  await A.page.evaluate(() => fetchJobs(true, true));
  await A.page.waitForTimeout(500);
  const restBefore = mock.stats.rest.length;
  await A.page.waitForTimeout(26000);
  const bytes = mock.stats.rest.slice(restBefore).filter(r => r.label === 'A').reduce((s, r) => s + r.bytes, 0);
  record('background sync bandwidth (26s, 40 photo jobs)', true, `${(bytes / 1024 / 1024).toFixed(2)} MB downloaded by A`);

  // ---- render time with heavy list
  const renderMs = await A.page.evaluate(() => {
    const t = performance.now();
    renderJobs();
    return Math.round(performance.now() - t);
  });
  record('renderJobs() with heavy list', true, `${renderMs}ms`);
  const renderMs2 = await A.page.evaluate(() => {
    const t = performance.now();
    for (let i = 0; i < 5; i++) renderJobs();
    return Math.round((performance.now() - t) / 5);
  });
  record('renderJobs() repeat avg', true, `${renderMs2}ms`);

  if (SHOTS) {
    await A.page.evaluate(() => window.scrollTo(0, 0));
    await A.page.screenshot({ path: path.join(shotDir, 'A.png') });
    await B.page.screenshot({ path: path.join(shotDir, 'B.png') });
  }

  // ---- reset (A is Counter)
  await tap(A.page, '#btnResetJobs');
  await A.page.fill('#resetPinInput', '9999');
  await tap(A.page, 'button:has-text("รีเซ็ตทันที")');
  const resetMs = await timeUntil(B.page, () => jobs.length === 0 && chatMessages.length === 0);
  record('reset clears B', resetMs >= 0, `${resetMs}ms`);
  await A.page.waitForFunction(() => !isResettingInProgress, null, { timeout: 10000 });
  record('reset clears DB', mock.db.jobs.size === 0 && mock.db.chat_messages.size === 0, JSON.stringify({ jobs: [...mock.db.jobs.values()].map(r => [r.id, r.data?.jobLabel, r.data?.booth]), chat: [...mock.db.chat_messages.keys()] }));

  // ---- new job numbering restarts at 1 after reset
  await tap(A.page, '#modeTextBtn');
  await A.page.evaluate(() => focusNewJobComposer());
  await A.page.waitForTimeout(150); // the form moves the cursor to the details box 60 ms after opening
  await A.page.fill('#jobDetails', 'งานแรกหลังรีเซ็ต');
  await A.page.waitForTimeout(2600);
  await tap(A.page, '#submitJobBtn');
  await A.page.waitForTimeout(800);
  const label = await A.page.evaluate(() => jobs[0]?.jobLabel);
  record('numbering restarts after reset', label === 'ใบงานพิมพ์ครั้งที่ 1', label);

  // ---- extra checks -------------------------------------------------------
  const extraJobId = await A.page.evaluate(() => jobs[0]?.id);
  await A.page.waitForTimeout(1600);

  // typing in a ticket chat input must survive incoming updates from others
  await B.page.waitForFunction((id) => !!document.getElementById('noteInput_' + id), extraJobId);
  await B.page.focus(`#noteInput_${extraJobId}`);
  await B.page.keyboard.type('กำลังพิมพ์');
  await A.page.evaluate(() => sendFollowUpAlert(jobs[0].id));
  await B.page.waitForFunction((id) => (jobs.find(j => j.id === id)?.followUpCount || 0) >= 1, extraJobId);
  await B.page.waitForTimeout(300);
  const typing = await B.page.evaluate((id) => ({ v: document.getElementById('noteInput_' + id)?.value, focused: document.activeElement?.id }), extraJobId);
  record('note input keeps text+focus during remote update', typing.v === 'กำลังพิมพ์' && typing.focused === 'noteInput_' + extraJobId, JSON.stringify(typing));
  await B.page.evaluate(() => { if (!document.getElementById('persistentAlertModal').classList.contains('hidden')) acknowledgeAlert(); });
  await B.page.evaluate((id) => { document.getElementById('noteInput_' + id).value = ''; document.activeElement.blur(); }, extraJobId);

  // simultaneous accept by two electricians: one wins, both screens agree
  const C = await makeDevice(browser, mock, 'C');
  await login(C, 'อ๊อฟ', 'Electrical');
  await C.page.waitForFunction((id) => jobs.some(j => j.id === id), extraJobId);
  await C.page.waitForTimeout(3500);
  const cToasts = await C.page.evaluate(() => Array.from(document.querySelectorAll('#toastContainer > div')).map(d => d.textContent.trim()));
  record('no fake "logged in" toasts for users already online', !cToasts.some(t => /เข้าสู่ระบบแล้ว/.test(t)), JSON.stringify(cToasts));
  await Promise.all([
    B.page.evaluate((id) => acceptJob(id), extraJobId),
    C.page.evaluate((id) => acceptJob(id), extraJobId)
  ]);
  await A.page.waitForTimeout(2500);
  const winnerDb = mock.db.jobs.get(extraJobId)?.data?.acceptedBy;
  const views = await Promise.all([A, B, C].map(d => d.page.evaluate((id) => jobs.find(j => j.id === id)?.acceptedBy, extraJobId)));
  record('concurrent accept: single winner, all screens agree', !!winnerDb && views.every(v => v === winnerDb), `db=${winnerDb} views=${views.join(',')}`);

  // change made in DB without any realtime event (e.g. missed while offline) is picked up by background sync
  const row = mock.db.jobs.get(extraJobId);
  mock.db.jobs.set(extraJobId, { ...row, data: { ...row.data, status: 'งานเสร็จแล้ว', completedBy: 'ระบบ', updatedAt: Date.now() } });
  const pollMs = await timeUntil(A.page, (id) => jobs.find(j => j.id === id)?.status === 'งานเสร็จแล้ว', extraJobId, 16000);
  record('background sync picks up silent DB change', pollMs >= 0, `${pollMs}ms`);

  // the background check first asks only "how many + latest"; a silent new chat message or a silently removed job
  // (no realtime event) must still be noticed
  const silentMsgId = 'msg_silent_' + Date.now();
  mock.db.chat_messages.set(silentMsgId, { id: silentMsgId, data: { sender: 'ระบบ', role: 'Electrical', text: 'ข้อความเงียบ', time: '10:00', timestamp: Date.now(), image: '', avatar: '' }, created_at: mock.nextCreatedAt() });
  const silentChatMs = await timeUntil(A.page, (id) => chatMessages.some(m => m.id === id), silentMsgId, 16000);
  record('background check picks up silent chat message', silentChatMs >= 0, `${silentChatMs}ms`);
  const goneJobId = 'job_silent_' + Date.now();
  // last edit older than the newest job's, so only the count tells the background check something changed
  const maxU = Math.max(...[...mock.db.jobs.values()].map(r => Number(r.data.updatedAt || 0)));
  mock.db.jobs.set(goneJobId, { id: goneJobId, data: { seqNumber: 99, jobLabel: 'ใบงานเงียบ', jobMode: 'text', booth: 'Z', category: 'งานทั่วไป', details: 'เงียบ', status: 'รอรับใบงาน', createdBy: 'ระบบ', createdAt: Date.now(), updatedAt: maxU - 1000, images: [], closeImages: [], notes: [], followUpCount: 0 }, created_at: mock.nextCreatedAt() });
  const silentAddMs = await timeUntil(A.page, (id) => jobs.some(j => j.id === id), goneJobId, 16000);
  record('background check picks up silent older job', silentAddMs >= 0, `${silentAddMs}ms`);
  mock.db.jobs.delete(goneJobId);
  const silentDelMs = await timeUntil(A.page, (id) => !jobs.some(j => j.id === id), goneJobId, 16000);
  record('background check notices silently removed job', silentAddMs >= 0 && silentDelMs >= 0, `${silentDelMs}ms`);
  mock.db.chat_messages.delete(silentMsgId);

  // heavy chat image (>150KB) goes out lightweight then full image arrives
  const heavy = await A.page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 1100; c.height = 900;
    const g = c.getContext('2d');
    for (let i = 0; i < 4000; i++) { g.fillStyle = `hsl(${(i * 37) % 360},70%,50%)`; g.fillRect((i * 53) % 1100, (i * 29) % 900, 17, 13); }
    return c.toDataURL('image/jpeg', 0.95);
  });
  await B.page.evaluate(() => toggleLineChat(true)); // B looks at the team chat (closed by default on a computer)
  await A.page.evaluate((img) => { pendingChatImages = [img]; document.getElementById('chatInput').value = 'รูปใหญ่'; sendChatMessage(); }, heavy);
  const heavyMs = await timeUntil(B.page, () => chatMessages.some(m => m.text === 'รูปใหญ่' && ((m.image || '').startsWith('https://') || (m.image || '').length > 150000)) && [...document.querySelectorAll('#chatMessagesBox img')].some(im => im.naturalWidth >= 1100), undefined, 6000);
  record('B gets heavy chat image', heavyMs >= 0, `${heavyMs}ms (img ${Math.round(heavy.length / 1024)}KB)`);

  // photo job / photo chat that reached B live must stay on B's screen while A is still uploading the photo
  // (B's background check runs in between and the database doesn't have them yet)
  const slowUpload = async (route) => { await new Promise(r => setTimeout(r, 12000)); return route.fallback(); };
  await A.ctx.route(/\/storage\/v1\/object\//, slowUpload);
  const heavy2 = await A.page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 1100; c.height = 900;
    const g = c.getContext('2d');
    for (let i = 0; i < 4000; i++) { g.fillStyle = `hsl(${(i * 41) % 360},65%,45%)`; g.fillRect((i * 47) % 1100, (i * 31) % 900, 19, 11); }
    return c.toDataURL('image/jpeg', 0.95);
  });
  const raceIds = await A.page.evaluate((img) => {
    setJobMode('photo'); newJobImages = [img]; document.getElementById('jobDetails').value = 'อัปโหลดช้า'; isSubmittingJob = false; submitNewJob();
    const jobId = jobs[0].id;
    pendingChatImages = [img]; document.getElementById('chatInput').value = 'รูปอัปโหลดช้า'; lastChatSentAt = 0; sendChatMessage();
    return { jobId, msgId: chatMessages[chatMessages.length - 1].id };
  }, heavy2);
  await B.page.waitForFunction(({ jobId, msgId }) => jobs.some(j => j.id === jobId) && chatMessages.some(m => m.id === msgId), raceIds, { timeout: 4000 }).catch(() => {});
  await B.page.waitForTimeout(2300); // let B's own follow-up fetches (0.45 s, 2 s) find nothing yet
  const notInDbYet = !mock.db.jobs.has(raceIds.jobId) && !mock.db.chat_messages.has(raceIds.msgId);
  const keptOnB = await B.page.evaluate(async ({ jobId, msgId }) => {
    await fetchJobs(false, false); await fetchChatMessages(false, false);
    return { job: jobs.some(j => j.id === jobId), msg: chatMessages.some(m => m.id === msgId) };
  }, raceIds);
  record('live photo job/chat not removed by background check before upload finishes', notInDbYet && keptOnB.job && keptOnB.msg, JSON.stringify({ notInDbYet, ...keptOnB }));
  await A.ctx.unroute(/\/storage\/v1\/object\//, slowUpload);
  const raceDone = await timeUntil(B.page, ({ jobId, msgId }) => (jobs.find(j => j.id === jobId)?.images?.[0] || '').startsWith('https://') && (chatMessages.find(m => m.id === msgId)?.image || '').startsWith('https://'), raceIds, 15000);
  record('...and the uploaded photos arrive afterwards', raceDone >= 0, `${raceDone}ms`);

  // offscreen ticket chat scrolls to latest message when shown
  await A.page.evaluate(() => {
    for (let i = 0; i < 30; i++) {
      const id = `job_scroll_${i}`;
      jobs.push({ id, jobLabel: `ทดสอบ ${i}`, jobMode: 'text', booth: 'S' + i, category: 'งานทั่วไป', details: 'x', status: 'รอรับใบงาน', createdBy: 'ปอน', createdAt: Date.now(), images: [], closeImages: [],
        notes: Array.from({ length: 12 }, (_, k) => ({ sender: 'ก๊อฟ', role: 'Electrical', time: '10:0' + (k % 10), text: 'ข้อความ ' + k })) });
    }
    renderJobs();
  });
  const sc = await A.page.evaluate(async () => {
    // cards off screen are not laid out yet (content-visibility), so one jump lands on an estimate;
    // re-aim each frame until the card stops moving, like a person scrolling to it
    const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const el = document.querySelector('[data-ticket-chat-id="job_scroll_29"]');
    // a computer shows one job at a time: picking it in the left list is how it comes on screen
    if (isDeskLayout()) { openDeskJob('job_scroll_29'); await frame(); await frame(); return { top: el.scrollTop, max: el.scrollHeight - el.clientHeight }; }
    for (let i = 0; i < 10; i++) {
      const before = el.getBoundingClientRect().top;
      el.scrollIntoView({ behavior: 'instant', block: 'center' });
      await frame();
      if (i > 0 && Math.abs(el.getBoundingClientRect().top - before) < 2) break;
    }
    await frame();
    return { top: el.scrollTop, max: el.scrollHeight - el.clientHeight };
  });
  record('offscreen ticket chat shows latest message', sc.max > 0 && sc.max - sc.top < 40, JSON.stringify(sc));
  // jumping to a far-away card (bot's "view job" button) lands on it even though cards between are not laid out
  const jump = await A.page.evaluate(async () => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    await new Promise(r => setTimeout(r, 100));
    focusJobCard('job_scroll_3');
    await new Promise(r => setTimeout(r, 700));
    const r = document.querySelector('#jobsList > [data-job-card="job_scroll_3"]').getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight };
  });
  record('jump to far card lands on it', jump.top < jump.vh && jump.bottom > 0, JSON.stringify(jump));
  await A.page.evaluate(() => { jobs = jobs.filter(j => !String(j.id).startsWith('job_scroll_')); renderJobs(); });

  // fullscreen + escape do not throw
  await A.page.evaluate(() => { toggleFullscreen(); });
  await A.page.keyboard.press('Escape');

  // mobile layout: chat widget must not permanently cover the composer button
  const M = await browser.newContext({ ...require('playwright').devices['iPhone 13'] });
  await mock.attach(M, 'M');
  const mp = await M.newPage();
  const mErrors = [];
  mp.on('pageerror', e => mErrors.push(e.message));
  await mp.goto(mock.APP_ORIGIN + '/');
  await mp.fill('#loginName', 'มือถือ');
  await mp.selectOption('#loginRole', 'กลุ่ม Counter');
  await mp.locator('button.jt-go').first().evaluate(el => el.click());
  await mp.waitForSelector('#appScreen:not(.hidden)');
  await mp.waitForTimeout(800);
  let clickable = false;
  try {
    await mp.locator('#submitJobBtn').click({ trial: true, timeout: 8000 }); // WebKit sometimes needs about 3 s after login
    clickable = true;
  } catch (e) {}
  record('mobile: submit button reachable with chat open', clickable);
  if (SHOTS) {
    await mp.screenshot({ path: path.join(shotDir, 'mobile-top.png') });
    await mp.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await mp.waitForTimeout(300);
    await mp.screenshot({ path: path.join(shotDir, 'mobile-bottom.png') });
  }
  record('mobile: no page errors', mErrors.length === 0, mErrors.join(' | '));

  // ---- logout
  await tap(B.page, 'button:has-text("ออกจากระบบ")');
  const goneMs = await timeUntil(A.page, () => !onlineUsers.some(u => u.name === 'ก๊อฟ'), undefined, 12000);
  record('A sees B logged out', goneMs >= 0, `${goneMs}ms`);
  await B.page.waitForTimeout(1500);
  record('B online_users row removed', !mock.db.online_users.has('user_' + encodeURIComponent('ก๊อฟ')));

  console.log('\nErrors A:', A.errors.filter(e => !/dialog: /.test(e)).slice(0, 20));
  console.log('Errors B:', B.errors.filter(e => !/dialog: /.test(e)).slice(0, 20));
  console.log('Dialogs A:', A.errors.filter(e => /dialog: /.test(e)));
  console.log('Dialogs B:', B.errors.filter(e => /dialog: /.test(e)));
  console.log('Errors C:', C.errors.slice(0, 20));
  const fails = results.filter(r => !r.ok);
  console.log(`\n${results.length - fails.length}/${results.length} passed`);
  await browser.close();
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
