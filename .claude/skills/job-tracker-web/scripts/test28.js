// Saves that overlap (24 Dec 2026): accepting, closing or editing a job whose photo is still being sent (the row is not
// in the database yet), closing with a photo right after accepting, and a device that is logged out while others work.
// In-memory Supabase only.
const { chromium } = require('playwright');
const path = require('path');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}
const until = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout = 8000) { for (let t = 0; t < timeout; t += 100) { if (fn()) return true; await sleep(100); } return Boolean(fn()); }
const UPLOAD = /\/storage\/v1\/object\//;

(async () => {
  const browser = await chromium.launch();
  const mock = createMock({ indexPath });
  const errors = [];
  async function open(name, role) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await mock.attach(ctx, name);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    page.on('dialog', (d) => d.accept().catch(() => {}));
    await page.goto(mock.APP_ORIGIN + '/');
    await login(page, name, role);
    return page;
  }
  async function login(page, name, role) {
    if (await page.isVisible('#loginName')) { // a device that was used before greets its owner by name instead
      await page.fill('#loginName', name);
      await page.selectOption('#loginRole', role);
    }
    await page.locator('button.jt-go').first().evaluate((el) => el.click());
    await page.waitForSelector('#appScreen:not(.hidden)');
    await until(page, () => isBusSubscribed && isDbSyncSubscribed);
  }
  // photo uploads of one device wait until release() is called
  async function holdUploads(page) {
    let release; const gate = new Promise((r) => { release = r; });
    const handler = async (route) => { await gate; return route.fallback(); };
    await page.context().route(UPLOAD, handler);
    return async () => { release(); await page.context().unroute(UPLOAD, handler); };
  }
  // a new picture every time (an uploaded picture is reused from a cache)
  const picture = (page, hue) => page.evaluate((h) => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 480;
    const g = c.getContext('2d');
    for (let i = 0; i < 900; i++) { g.fillStyle = `hsl(${(h + i * 7) % 360},60%,45%)`; g.fillRect((i * 47) % 640, (i * 31) % 480, 23, 17); }
    return c.toDataURL('image/jpeg', 0.9);
  }, hue);
  const sendPhotoJob = async (page, details, hue) => {
    const img = await picture(page, hue);
    return page.evaluate(({ img, details }) => {
      setJobMode('photo'); newJobImages = [img]; document.getElementById('jobBooth').value = 'C08.1'; document.getElementById('jobDetails').value = details;
      isSubmittingJob = false; submitNewJob(); return jobs[0].id;
    }, { img, details });
  };
  const db = (id) => mock.db.jobs.get(id)?.data;
  const card = (page, id) => page.evaluate((id) => { const j = jobs.find((x) => x.id === id); return j && { st: j.status, by: j.acceptedBy || '', notes: (j.notes || []).map((n) => n.text), details: j.details, img: String(j.images?.[0] || '').slice(0, 8) }; }, id);

  const A = await open('แอน', 'กลุ่ม Counter'), B = await open('ก๊อฟ', 'Electrical');

  // ---- 1) the technician accepts and writes while the counter's photo is still being sent ----
  {
    const release = await holdUploads(A);
    const id = await sendPhotoJob(A, 'รับตอนรูปยังไม่ขึ้น', 10);
    await until(B, (id) => jobs.some((j) => j.id === id), id);
    await B.evaluate((id) => { acceptJob(id); }, id);
    await sleep(300);
    await B.evaluate((id) => { optimisticUpdateJob(id, (d) => { d.notes = [...(d.notes || []), { sender: 'ก๊อฟ', role: 'Electrical', text: 'ถึงหน้างานแล้ว', time: Date.now(), image: '' }]; return d; }, 'note'); }, id);
    await sleep(3500);
    const early = !db(id), onB = await card(B, id);
    await release();
    const saved = await waitFor(() => db(id)?.acceptedBy === 'ก๊อฟ' && db(id)?.notes?.length === 1, 12000);
    await sleep(1500);
    record('accepted while the photo was still uploading: saved, not lost', early && saved, JSON.stringify({ early, st: db(id)?.status, by: db(id)?.acceptedBy, notes: db(id)?.notes?.length }));
    record('...the photo is there too', String(db(id)?.images?.[0] || '').startsWith('https://'));
    const a = await card(A, id), b = await card(B, id);
    record('...the technician\'s own card stayed "accepted" all the time', onB?.st === 'กำลังทำ' && b?.st === 'กำลังทำ' && b.by === 'ก๊อฟ' && b.notes.length === 1, JSON.stringify(b));
    record('...and the counter sees it accepted', a?.st === 'กำลังทำ' && a.by === 'ก๊อฟ' && a.notes.length === 1, JSON.stringify(a));
  }

  // ---- 2) the counter corrects the job right after sending it ----
  {
    const release = await holdUploads(A);
    const id = await sendPhotoJob(A, 'พิมพ์ผิด', 80);
    await A.evaluate((id) => { optimisticUpdateJob(id, (d) => { d.details = 'แก้ข้อความแล้ว'; d.editedAt = Date.now(); return d; }, 'edit'); }, id);
    await sleep(2500);
    await release();
    const saved = await waitFor(() => db(id)?.details === 'แก้ข้อความแล้ว', 12000);
    await sleep(1200);
    const a = await card(A, id), b = await card(B, id);
    record('edited while its own photo was still uploading: saved', saved && String(db(id)?.images?.[0] || '').startsWith('https://'), JSON.stringify({ details: db(id)?.details, img: String(db(id)?.images?.[0] || '').slice(0, 8) }));
    record('...and shown on both devices', a?.details === 'แก้ข้อความแล้ว' && b?.details === 'แก้ข้อความแล้ว', JSON.stringify([a?.details, b?.details]));
  }

  // the same through the edit window, which copies the photo that is still only on this device
  {
    const release = await holdUploads(A);
    const id = await sendPhotoJob(A, 'แก้ผ่านหน้าต่างแก้ไข', 110);
    await A.evaluate((id) => { openEditJobModal(id); document.getElementById('editJobDetails').value = 'แก้ในหน้าต่างแล้ว'; actionLockUntil = 0; saveEditedJob(); }, id);
    await sleep(1500);
    await release();
    const saved = await waitFor(() => db(id)?.details === 'แก้ในหน้าต่างแล้ว', 12000);
    const img = String(db(id)?.images?.[0] || '');
    record('edited in the edit window while the photo uploads: the database gets a link, not the photo itself', saved && img.startsWith('https://'), JSON.stringify({ saved, img: img.slice(0, 24), chars: img.length }));
  }

  // ---- 3) accept, then close with a photo within a second; the background check runs while the photo uploads ----
  {
    const id = 'x3', t = Date.now() - 60000;
    await A.evaluate(({ id, t }) => sb.from('jobs').insert({ id, data: { seqNumber: 9, jobLabel: 'ใบงานพิมพ์ครั้งที่ 9', jobMode: 'text', booth: 'TV05', category: 'งานเพิ่มเติม', details: 'ปิดทันที', scheduledDate: '', scheduledTime: '', status: 'รอรับใบงาน', createdBy: 'แอน', createdByRole: 'Counter', createdAt: t, updatedAt: t, images: [], closeImages: [], notes: [], followUpCount: 0 } }).then(() => {}), { id, t });
    await until(B, (id) => jobs.some((j) => j.id === id), id);
    await B.evaluate((id) => { recentJobArrivals.clear(); acceptJob(id); }, id);
    await waitFor(() => db(id)?.status === 'กำลังทำ');
    await sleep(300); // the double-tap lock (0.26 s)
    const release = await holdUploads(B);
    const img = await picture(B, 150);
    await B.evaluate(({ id, img }) => { openCloseJobModal(id); closeJobImages = [img]; setCloseUsedNone(true); document.getElementById('closeJobNote').value = 'เรียบร้อย'; confirmCloseJob(); }, { id, img });
    const closedNow = (await card(B, id))?.st;
    await sleep(2600);
    const kept = await B.evaluate(async (id) => { recentJobArrivals.clear(); await pollJobsIfChanged?.(); if (pendingWriteOps.size === 0) await fetchJobs(false, false); return jobs.find((j) => j.id === id).status; }, id);
    await release();
    const saved = await waitFor(() => db(id)?.status === 'งานเสร็จแล้ว' && String(db(id)?.closeImages?.[0] || '').startsWith('https://'), 12000);
    record('closed with a photo right after accepting: the card stays closed while the photo uploads', closedNow === 'งานเสร็จแล้ว' && kept === 'งานเสร็จแล้ว', JSON.stringify({ closedNow, kept }));
    record('...and it is saved with its photo', saved);
  }

  // ---- 4) the sender's device goes away before the photo is up: the technician is told, nothing stays half-saved ----
  {
    const C = await open('บี', 'กลุ่ม Counter');
    let dead = false; const waiting = [];
    await C.context().route(UPLOAD, (route) => { if (dead) return route.abort('internetdisconnected'); waiting.push(route); });
    const id = await sendPhotoJob(C, 'เครื่องผู้ส่งดับ', 220);
    await until(B, (id) => jobs.some((j) => j.id === id), id);
    await B.evaluate((id) => { if (typeof JOB_ROW_WAIT_MS !== 'undefined') JOB_ROW_WAIT_MS = 2500; document.getElementById('toastContainer').innerHTML = ''; acceptJob(id); }, id);
    // a phone that dies sends nothing more: no goodbye, and the waiting photo is cut (WebKit would let it go, past the mock, when the page closes)
    await C.evaluate(() => { currentUser = null; });
    dead = true; await Promise.all(waiting.map((route) => route.abort('internetdisconnected').catch(() => {})));
    await C.goto('about:blank'); // the page stops here, so no new try is on its way while the browser closes it
    await C.context().close();
    const told = await until(B, () => /ไม่สำเร็จ/.test(document.getElementById('toastContainer').textContent), null, 9000);
    record('the job never reaches the database: the technician is told it was not saved', told && !db(id));
    await B.evaluate(() => { if (typeof JOB_ROW_WAIT_MS !== 'undefined') JOB_ROW_WAIT_MS = 90000; });
  }

  // ---- 5) weak signal: a new job and a chat message keep trying instead of giving up after two seconds ----
  {
    const DB = /\/rest\/v1\/(jobs|chat_messages)/; let gone = true, lostReply = 0;
    await A.context().route(DB, async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      if (gone) return route.abort('internetdisconnected');
      return route.fallback();
    });
    const id = await A.evaluate(() => {
      document.getElementById('toastContainer').innerHTML = ''; window.__alerts = []; window.alert = (m) => __alerts.push(m);
      setJobMode('text'); document.getElementById('jobBooth').value = 'E29.5'; document.getElementById('jobDetails').value = 'ส่งตอนสัญญาณหลุด'; isSubmittingJob = false; submitNewJob();
      document.getElementById('chatInput').value = 'แชทตอนสัญญาณหลุด'; lastChatSentAt = 0; sendChatMessage();
      return jobs[0].id;
    });
    const told = await until(A, () => /กำลังลองส่งใบงานให้ใหม่/.test(document.getElementById('toastContainer').textContent) && /กำลังลองส่งแชทให้ใหม่/.test(document.getElementById('toastContainer').textContent), null, 6000);
    await sleep(1500);
    const still = await A.evaluate((id) => ({ job: jobs.some((j) => j.id === id), chat: chatMessages.some((m) => m.text === 'แชทตอนสัญญาณหลุด'), alerts: __alerts.length }), id);
    gone = false;
    const inChat = () => [...mock.db.chat_messages.values()].filter((r) => r.data.text === 'แชทตอนสัญญาณหลุด').length;
    const saved = await waitFor(() => db(id) && inChat() === 1, 9000);
    record('weak signal: the sender is told, and the job and message stay on the screen', told && still.job && still.chat && still.alerts === 0, JSON.stringify({ told, ...still }));
    record('...and both are saved by themselves once the signal is back', saved, JSON.stringify({ job: Boolean(db(id)), chat: inChat() }));
    // the message is saved but the answer is lost on the way back: no "not saved" warning, no second copy
    await A.context().route(/\/rest\/v1\/chat_messages/, async (route) => {
      if (route.request().method() !== 'POST' || lostReply++) return route.fallback();
      const body = JSON.parse(route.request().postData()); const row = Array.isArray(body) ? body[0] : body;
      mock.db.chat_messages.set(row.id, { ...row, created_at: new Date().toISOString() });
      return route.abort('connectionreset');
    });
    await A.evaluate(() => { document.getElementById('toastContainer').innerHTML = ''; document.getElementById('chatInput').value = 'คำตอบหายกลางทาง'; lastChatSentAt = 0; sendChatMessage(); });
    await sleep(2500);
    const after = await A.evaluate(() => ({ warn: /ไม่บันทึก/.test(document.getElementById('toastContainer').textContent), n: chatMessages.filter((m) => m.text === 'คำตอบหายกลางทาง').length }));
    record('a chat message that did arrive is not reported as lost', lostReply >= 2 && !after.warn && after.n === 1, JSON.stringify({ tries: lostReply, ...after }));
  }

  // ---- 6) shared tablet: close with a photo, log out at once: saved under the name of the person who pressed it ----
  {
    const id = 'x6', t = Date.now() - 60000;
    await A.evaluate(({ id, t }) => sb.from('jobs').insert({ id, data: { seqNumber: 12, jobLabel: 'ใบงานพิมพ์ครั้งที่ 12', jobMode: 'text', booth: 'TV06', category: 'งานเพิ่มเติม', details: 'ปิดแล้วออกเลย', scheduledDate: '', scheduledTime: '', status: 'กำลังทำ', acceptedBy: 'ก๊อฟ', acceptedAt: t, createdBy: 'แอน', createdByRole: 'กลุ่ม Counter', createdAt: t, updatedAt: t, images: [], closeImages: [], notes: [], followUpCount: 0 } }).then(() => {}), { id, t });
    await until(B, (id) => jobs.some((j) => j.id === id), id);
    const release = await holdUploads(B);
    const img = await picture(B, 300);
    await B.evaluate(({ id, img }) => { openCloseJobModal(id); closeJobImages = [img]; setCloseUsedNone(true); confirmCloseJob(); handleLogout(); }, { id, img });
    await sleep(1200);
    await release();
    const saved = await waitFor(() => db(id)?.status === 'งานเสร็จแล้ว', 9000);
    record('closed with a photo, then logged out at once: saved under the right name', saved && db(id)?.completedBy === 'ก๊อฟ' && String(db(id)?.closeImages?.[0] || '').startsWith('https://'), JSON.stringify({ st: db(id)?.status, by: db(id)?.completedBy }));
    await login(B, 'ก๊อฟ', 'Electrical');
  }

  // ---- 7) logged out: no job details and no sound on the login page; everything is back after logging in ----
  {
    await B.evaluate(() => { window.__snd = 0; const o = runWithActiveAudio; runWithActiveAudio = (...a) => { window.__snd++; return o(...a); }; handleLogout(); });
    await sleep(1200);
    await B.evaluate(() => { window.__snd = 0; document.getElementById('toastContainer').innerHTML = ''; });
    await A.evaluate(() => { setJobMode('text'); document.getElementById('jobBooth').value = 'C02.2'; document.getElementById('jobDetails').value = 'งานตอนออกจากระบบ'; isSubmittingJob = false; submitNewJob(); });
    await sleep(400);
    await A.evaluate(() => { document.getElementById('chatInput').value = 'ข้อความตอนออกจากระบบ'; lastChatSentAt = 0; sendChatMessage(); });
    await sleep(1500);
    const quiet = await B.evaluate(() => ({ toast: document.getElementById('toastContainer').textContent.trim().slice(0, 80), snd: window.__snd }));
    record('logged out: no job or chat text and no sound on the login page', quiet.toast === '' && quiet.snd === 0, JSON.stringify(quiet));
    await login(B, 'ก๊อฟ', 'Electrical');
    const has = await until(B, () => jobs.some((j) => j.details === 'งานตอนออกจากระบบ') && chatMessages.some((m) => m.text === 'ข้อความตอนออกจากระบบ'), null, 8000);
    await B.evaluate(() => { document.getElementById('toastContainer').innerHTML = ''; });
    await sleep(500);
    await A.evaluate(() => { document.getElementById('jobBooth').value = 'C02.2'; document.getElementById('jobDetails').value = 'งานหลังเข้าใหม่'; isSubmittingJob = false; submitNewJob(); });
    const alerted = await until(B, () => /งานหลังเข้าใหม่/.test(document.getElementById('toastContainer').textContent), null, 5000);
    record('logged in again: the missed job and message are there, new ones alert as usual', has && alerted, JSON.stringify({ has, alerted }));
  }

  record('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
