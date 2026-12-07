// Soak test: a compressed "full day" on two devices, then a churn-only phase.
// Samples heap (after GC), DOM nodes, listeners, realtime channels and render speed on the receiving device.
const { chromium } = require('playwright');
const path = require('path');
const crypto = require('crypto');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const JOBS = Number(process.env.JOBS || 200);
const CHURN_MIN = Number(process.env.CHURN_MIN || 4);
const fakeJpeg = (kb) => 'data:image/jpeg;base64,' + crypto.randomBytes(Math.floor(kb * 768)).toString('base64');

async function device(browser, mock, label) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await mock.attach(ctx, label);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', d => { errors.push('dialog: ' + d.message()); d.accept(); });
  await page.goto(mock.APP_ORIGIN + '/');
  return { ctx, page, cdp, label, errors };
}
async function login(d, name, role) {
  await d.page.fill('#loginName', name);
  await d.page.selectOption('#loginRole', role);
  await d.page.locator('button:has-text("เข้าสู่ระบบ")').first().evaluate(el => el.click());
  await d.page.waitForSelector('#appScreen:not(.hidden)');
}
async function sample(d, tag) {
  await d.cdp.send('HeapProfiler.collectGarbage');
  const heap = await d.cdp.send('Runtime.getHeapUsage');
  const dom = await d.cdp.send('Memory.getDOMCounters');
  const s = await d.page.evaluate(() => {
    const t0 = performance.now();
    jobs.unshift(jobs[0]); jobs.shift(); // no-op change
    renderJobs();
    document.body.offsetHeight;
    return {
      jobs: jobs.length, chat: chatMessages.length, cards: document.querySelectorAll('#jobsList > [data-job-card]').length,
      chatNodes: document.getElementById('chatMessagesBox')?.children.length ?? -1,
      toasts: document.getElementById('toastContainer').children.length,
      channels: (sb.getChannels ? sb.getChannels().length : -1),
      maps: { processed: processedEventIds.size, seenAlerts: seenAlertIds.size, writeQ: jobWriteQueues.size, avatars: onlineAvatarCache.size, pendingW: pendingWriteOps.size },
      renderMs: Math.round(performance.now() - t0)
    };
  });
  const row = { tag, heapMB: +(heap.usedSize / 1048576).toFixed(1), nodes: dom.nodes, listeners: dom.jsEventListeners, ...s };
  console.log(JSON.stringify(row));
  return row;
}

(async () => {
  const mock = createMock({ indexPath });
  const browser = await chromium.launch();
  const A = await device(browser, mock, 'A');
  const B = await device(browser, mock, 'B');
  await login(A, 'ปอน', 'กลุ่ม Counter');
  await login(B, 'ก๊อฟ', 'Electrical');
  await B.page.evaluate(() => { const v = document.getElementById('optVoice'); if (v) v.checked = false; });
  await A.page.waitForTimeout(1500);
  const rows = [];
  rows.push(await sample(B, 'start'));

  // ---- phase 1: busy day
  const t0 = Date.now();
  for (let i = 1; i <= JOBS; i++) {
    const photo = i % 2 === 0;
    await A.page.evaluate(({ i, photo, img }) => {
      setJobMode(photo ? 'photo' : 'text');
      if (photo) newJobImages = [img];
      document.getElementById('jobDetails').value = 'งานวันนี้ ' + i;
      document.getElementById('jobBooth').value = 'C' + (i % 50);
      isSubmittingJob = false;
      submitNewJob();
    }, { i, photo, img: photo ? fakeJpeg(60) : '' });
    await A.page.waitForTimeout(250);
    // B accepts, chats in the ticket, closes some (with a photo), team chat
    await B.page.evaluate(({ i, img }) => {
      const j = jobs.find(x => x.details === 'งานวันนี้ ' + i);
      if (!j) return;
      acceptJob(j.id);
      if (i % 3 === 0) { const inp = document.getElementById('noteInput_' + j.id); if (inp) { inp.value = 'กำลังไป ' + i; addPostSubmitNote(j.id); } }
      if (i % 4 === 0) {
        setTimeout(() => { openCloseJobModal(j.id); closeJobImages = img ? [img] : []; isActionLocked = false; confirmCloseJob(); }, 600);
      }
    }, { i, img: i % 8 === 0 ? fakeJpeg(60) : '' });
    if (i % 2 === 0) await A.page.evaluate((i) => { document.getElementById('chatInput').value = 'แชท ' + i; lastChatSentAt = 0; sendChatMessage(); }, i);
    if (i % 5 === 0) await B.page.evaluate((i) => { document.getElementById('chatInput').value = 'รับทราบ ' + i; lastChatSentAt = 0; sendChatMessage(); }, i);
    if (i % 40 === 0) rows.push(await sample(B, `jobs ${i}`));
  }
  await B.page.waitForTimeout(4000);
  rows.push(await sample(B, `busy end (${Math.round((Date.now() - t0) / 1000)}s)`));

  // ---- phase 2: no new data, only network drops, app switching, people coming and going
  const churnEnd = Date.now() + CHURN_MIN * 60000;
  let k = 0;
  while (Date.now() < churnEnd) {
    k++;
    await B.ctx.setOffline(true);
    await B.page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await B.page.waitForTimeout(3000);
    await B.ctx.setOffline(false);
    await B.page.evaluate(() => { window.dispatchEvent(new Event('online')); handleAppResume(true); });
    const C = await device(browser, mock, 'C' + k);
    await login(C, 'ผู้มาเยือน' + (k % 3), 'ผู้เยี่ยมชม');
    await C.page.waitForTimeout(4000);
    await C.page.evaluate(() => handleLogout());
    await C.page.waitForTimeout(500);
    await C.ctx.close();
    await B.page.waitForTimeout(6000);
    if (k % 4 === 0) rows.push(await sample(B, `churn ${k}`));
  }
  await B.page.waitForTimeout(15000);
  rows.push(await sample(B, 'churn end'));

  // health checks at the end: everything still in sync and responsive
  const lastId = await A.page.evaluate(() => { document.getElementById('jobDetails').value = 'ปิดท้ายวัน'; setJobMode('text'); isSubmittingJob = false; submitNewJob(); return jobs[0].id; });
  const syncMs = await B.page.waitForFunction((id) => jobs.some(j => j.id === id) && document.querySelector(`[data-job-card="${id}"]`), lastId, { timeout: 10000, polling: 10 }).then(() => 'ok', () => 'FAIL');
  const dbJobs = mock.db.jobs.size;
  const bJobs = await B.page.evaluate(() => jobs.length);
  console.log(`final: new job reached B: ${syncMs}; DB jobs ${dbJobs}, B jobs ${bJobs}, DB chat ${mock.db.chat_messages.size}`);
  const errs = [...A.errors, ...B.errors].filter(e => !/internetdisconnected|ERR_INTERNET_DISCONNECTED|Failed to fetch|Failed to load resource|WebSocket/.test(e));
  console.log('unexpected errors:', errs.slice(0, 10));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
