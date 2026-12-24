// Weak signal, lost answers and resets while something is still being saved (reviews of 24 Dec 2026).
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
const JOBS = /\/rest\/v1\/jobs/, J = JSON.stringify;

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  async function setup() {
    const mock = createMock({ indexPath }); mock.setResetPin('2468');
    async function open(name, role) {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      await mock.attach(ctx, name);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
      await page.goto(mock.APP_ORIGIN + '/');
      await page.fill('#loginName', name); await page.selectOption('#loginRole', role);
      await login(page);
      await page.evaluate(() => {
        window.__alerts = []; window.alert = (m) => { __alerts.push(m); };
        window.__toasts = []; const o = showToast; showToast = (...a) => { __toasts.push(a.slice(0, 2).join(' | ')); return o(...a); };
      });
      return page;
    }
    const A = await open('แอน', 'กลุ่ม Counter'), B = await open('ก๊อฟ', 'Electrical');
    const db = (id) => mock.db.jobs.get(id)?.data;
    const seed = async (id, more = {}) => {
      const t = Date.now() - 60000;
      await A.evaluate(({ id, t, more }) => sb.from('jobs').insert({ id, data: { seqNumber: 9, jobLabel: 'ใบงานพิมพ์ครั้งที่ ' + id, jobMode: 'text', booth: 'C08.1', category: 'งานเพิ่มเติม', details: 'งาน ' + id, scheduledDate: '', scheduledTime: '', status: 'รอรับใบงาน', createdBy: 'แอน', createdByRole: 'กลุ่ม Counter', createdAt: t, updatedAt: t, images: [], closeImages: [], notes: [], followUpCount: 0, ...more } }).then(() => {}), { id, t, more });
      await until(A, (id) => jobs.some((j) => j.id === id), id); await until(B, (id) => jobs.some((j) => j.id === id), id);
    };
    const toasts = (page) => page.evaluate(() => __toasts.join('\n'));
    return { mock, A, B, db, seed, toasts };
  }
  async function login(page) {
    await page.locator('button.jt-go').first().evaluate((el) => el.click());
    await page.waitForSelector('#appScreen:not(.hidden)');
    await until(page, () => isBusSubscribed && isDbSyncSubscribed);
  }
  const send = (page, booth, details) => page.evaluate(([booth, details]) => {
    setJobMode('text'); newJobImages = []; document.getElementById('jobBooth').value = booth; document.getElementById('jobDetails').value = details; isSubmittingJob = false; submitNewJob(); return jobs[0].id;
  }, [booth, details]);
  const note = (page, id, text) => page.evaluate(([id, text]) => {
    optimisticUpdateJob(id, (d) => { d.notes = [...(d.notes || []), { sender: currentUser.name, role: currentUser.role, text, time: '10:00', image: '' }]; return d; }, 'note');
  }, [id, text]);
  // every request for jobs of one device fails, as with no signal, until .on() is called
  async function noSignal(page, only) {
    let off = true;
    await page.context().route(JOBS, (route) => off && (!only || route.request().method() === only) ? route.abort('internetdisconnected') : route.fallback());
    return { on: () => { off = false; } };
  }

  // ---- 1) no signal: accepting, closing and cancelling wait for the signal like a new job does ----
  async function weak() {
    const { A, B, db, seed, toasts } = await setup();
    await seed('w1');
    const b = await noSignal(B), a = await noSignal(A);
    await B.evaluate(() => acceptJob('w1'));
    const id = await send(A, 'E29.5', 'ส่งแล้วยกเลิกตอนไม่มีสัญญาณ');
    await sleep(400);
    await A.evaluate((id) => { openCancelJobModal(id); document.getElementById('cancelJobReason').value = 'พิมพ์ผิดบูธ'; confirmCancelJob(); }, id);
    await sleep(34000); // longer than the four reads the page used to make (32 s)
    const during = { b: await B.evaluate(() => jobs.find((j) => j.id === 'w1').status), a: await A.evaluate((id) => jobs.find((j) => j.id === id)?.status, id), failed: /ไม่สำเร็จ/.test(await toasts(B) + await toasts(A)) };
    b.on(); a.on();
    const accepted = await waitFor(() => db('w1')?.acceptedBy === 'ก๊อฟ', 12000);
    const cancelled = await waitFor(() => db(id)?.status === 'ยกเลิกใบงาน', 12000);
    record('no signal for 34 s: accept and cancel stay on the screen, nobody is told it failed', during.b === 'กำลังทำ' && during.a === 'ยกเลิกใบงาน' && !during.failed, J(during));
    record('...the person is told it is being tried again', /กำลังลอง/.test(await toasts(B)) && /กำลังลอง/.test(await toasts(A)));
    record('...saved by itself when the signal is back', accepted, J(db('w1')?.status));
    record('...a job cancelled before it could be sent does not come back as a live job', cancelled, J(db(id)?.status));
  }

  // ---- 2) one lost request: nobody's words are overwritten, nothing is written twice ----
  async function lost() {
    const { mock, A, B, db, seed } = await setup();
    await seed('p1');
    let cut = 0;
    await B.context().route(JOBS, async (route) => {
      if (route.request().method() !== 'PATCH' || cut++) return route.fallback();
      const d = db('p1'); mock.db.jobs.get('p1').data = { ...d, notes: [...d.notes, { sender: 'แอน', role: 'กลุ่ม Counter', text: 'ลูกค้ารออยู่', time: '10:00', image: '' }], updatedAt: d.updatedAt + 5 }; // Ann's note gets there first
      return route.abort('connectionreset');
    });
    await B.evaluate(() => { recentJobArrivals.clear(); acceptJob('p1'); });
    const ok = await waitFor(() => db('p1')?.acceptedBy === 'ก๊อฟ', 9000);
    record('one save is cut off: the retry keeps what someone else wrote meanwhile', ok && db('p1').notes.some((n) => n.text === 'ลูกค้ารออยู่'), J({ by: db('p1').acceptedBy, notes: db('p1').notes.map((n) => n.text) }));
    record('...and later saves are still protected', await B.evaluate(() => conditionalWriteDisabled === false));

    // the note is saved but the answer is lost; the second time someone else writes before we look again
    for (const [id, more] of [['p2', false], ['p3', true]]) {
      await seed(id);
      let first = true;
      await A.context().route(JOBS, async (route) => {
        const r = route.request();
        if (r.method() !== 'PATCH' || !r.url().includes(id) || !first) return route.fallback();
        first = false;
        mock.db.jobs.get(id).data = JSON.parse(r.postData()).data;
        if (more) { const d = db(id); mock.db.jobs.get(id).data = { ...d, notes: [...d.notes.map((n) => ({ time: n.time, text: n.text, sender: n.sender, role: n.role, image: n.image })), { sender: 'ก๊อฟ', role: 'Electrical', text: 'กำลังไป', time: '10:01', image: '' }], updatedAt: d.updatedAt + 5 }; }
        return route.abort('connectionreset');
      });
      await note(A, id, 'ขอเพิ่มอีกจุด');
      await waitFor(() => !first); await until(A, (id) => !pendingWriteOps.has(id), id, 9000);
      const mine = db(id).notes.filter((n) => n.text === 'ขอเพิ่มอีกจุด').length;
      record(`a note that did arrive is not written twice${more ? ' (someone else wrote right after it)' : ''}`, mine === 1 && db(id).notes.length === (more ? 2 : 1), J(db(id).notes.map((n) => n.text)));
    }
  }

  // ---- 3) resets ----
  async function resets() {
    const { mock, A, B, db } = await setup();
    const a = await noSignal(A, 'POST');
    await send(A, 'C02.2', 'ค้างส่งอยู่ตอนรีเซ็ต');
    await sleep(2500);
    await B.evaluate(() => { openResetModal(); document.getElementById('resetPinInput').value = '2468'; executeResetJobs('none'); });
    await until(A, () => jobs.length === 0, null, 6000);
    a.on();
    await sleep(6500);
    const after = await A.evaluate(() => ({ alerts: __alerts, toasts: __toasts.filter((t) => /ไม่สำเร็จ|ไม่บันทึก/.test(t)) }));
    record('a job still being sent when everything is reset does not come back', mock.db.jobs.size === 0, J([...mock.db.jobs.values()].map((r) => r.data.details)));
    record('...and nobody gets a "not saved" warning for it', after.alerts.length === 0 && after.toasts.length === 0, J(after));
    // a new job, corrected at once, while the page is still in the quiet seconds after a reset
    await A.evaluate(() => { resetLockUntil = Date.now() + 3000; });
    const id = await send(A, 'HA11', 'งานแรกหลังรีเซ็ต');
    await note(A, id, 'แก้ทันที');
    const saved = await waitFor(() => db(id)?.notes?.length === 1, 9000);
    await sleep(1800);
    record('changed right after a reset: saved', saved, J(db(id)?.notes));
    record('...and the background check is not left switched off', await A.evaluate(() => pendingWriteOps.size) === 0, 'marks: ' + await A.evaluate(() => pendingWriteOps.size));
  }

  // ---- 4) several changes to a job that never arrives: the wait is counted once, not once per change ----
  async function never() {
    const { A, B, toasts } = await setup();
    await A.evaluate(() => { const t = Date.now(); broadcastEvent('job_created', { job: { id: 'n1', jobLabel: 'ใบงานพิมพ์ครั้งที่ 7', jobMode: 'text', booth: 'C08.1', category: 'งานเพิ่มเติม', details: 'ไม่เคยถึงระบบ', scheduledDate: '', scheduledTime: '', status: 'รอรับใบงาน', createdBy: 'แอน', createdByRole: 'กลุ่ม Counter', createdAt: t, updatedAt: t, images: [], closeImages: [], notes: [], followUpCount: 0 } }); });
    await until(B, () => jobs.some((j) => j.id === 'n1'));
    await B.evaluate(() => { JOB_ROW_WAIT_MS = 6000; acceptJob('n1'); });
    await note(B, 'n1', 'หนึ่ง'); await note(B, 'n1', 'สอง');
    const t0 = Date.now();
    await until(B, () => pendingWriteOps.size === 0, null, 20000);
    const secs = (Date.now() - t0) / 1000;
    record('three changes to a job that never arrives: given up together (6 s, not 18)', secs < 14, `${secs.toFixed(1)} s`);
    record('...and the technician is told', /ไม่สำเร็จ/.test(await toasts(B)));
  }

  // ---- 5) logged out while things arrive ----
  async function loggedOut() {
    const { mock, A, B, db, toasts } = await setup();
    let hold; const gate = new Promise((r) => { hold = r; });
    await A.context().route(JOBS, async (route) => { if (route.request().method() === 'POST') await gate; return route.fallback(); });
    const id = await send(A, 'C06.2', 'รับแล้วออกเลย');
    await until(B, (id) => jobs.some((j) => j.id === id), id);
    await B.evaluate((id) => { unreadChatCount = 0; acceptJob(id); handleLogout(); __toasts.length = 0; }, id);
    await sleep(700);
    await A.evaluate(() => { document.getElementById('chatInput').value = 'มีใครว่างไหม'; lastChatSentAt = 0; sendChatMessage(); });
    await sleep(700); hold();
    const saved = await waitFor(() => db(id)?.acceptedBy === 'ก๊อฟ', 9000);
    await sleep(700);
    record('accepted, then logged out: saved, and the login page does not say someone else took it', saved && !/มีผู้รับงานแล้ว/.test(await toasts(B)), await toasts(B));
    await login(B); await sleep(1200);
    record('team chat that came in while logged out is counted as unread after logging in', await B.evaluate(() => unreadChatCount) >= 1, 'unread: ' + await B.evaluate(() => unreadChatCount));
  }

  // ---- 6) photos taken where there is no signal: sent as files when it is back, not put inside the database row ----
  const picture = (page, hue) => page.evaluate((h) => {
    const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const g = c.getContext('2d');
    for (let i = 0; i < 2500; i++) { g.fillStyle = `hsl(${(h + i * 7) % 360},60%,45%)`; g.fillRect((i * 47) % 1200, (i * 31) % 900, 23, 17); }
    return c.toDataURL('image/jpeg', 0.9);
  }, hue);
  async function photos() {
    const { mock, A, B, db, seed } = await setup();
    await seed('f1', { status: 'กำลังทำ', acceptedBy: 'ก๊อฟ', acceptedAt: Date.now() - 50000 });
    const link = (v) => String(v || '').startsWith('https://'), about = (v) => String(v || '').slice(0, 22) + ' (' + String(v || '').length + ')';
    const chatPhoto = () => [...mock.db.chat_messages.values()].map((r) => r.data).find((m) => m.image && m.text === 'รูปในแชท')?.image;
    for (const [label, hue, limit, gap] of [['short gap', 20, 0, 4500], ['a gap longer than the time an upload may take', 200, 1500, 9000]]) {
      let off = true;
      const cut = (route) => off ? route.abort('internetdisconnected') : route.fallback();
      for (const p of [A, B]) { await p.context().route(/\/(rest|storage)\/v1\//, cut); await p.evaluate((limit) => { if (limit) window.mediaUploadLimitMs = () => limit; }, limit); }
      const [p1, p2, p3] = [await picture(A, hue), await picture(A, hue + 40), await picture(B, hue + 80)];
      const id = await A.evaluate((img) => { setJobMode('photo'); newJobImages = [img]; document.getElementById('jobBooth').value = 'C02.2'; document.getElementById('jobDetails').value = 'รูปตอนไม่มีสัญญาณ'; isSubmittingJob = false; submitNewJob(); return jobs[0].id; }, p1);
      await A.evaluate((img) => { pendingChatImages = [img]; document.getElementById('chatInput').value = 'รูปในแชท'; lastChatSentAt = 0; sendChatMessage(); }, p2);
      await B.evaluate((img) => { optimisticUpdateJob('f1', (d) => { d.closeImages = [img]; return d; }, 'note'); }, p3);
      await sleep(gap); off = false;
      const all = await waitFor(() => db(id) && chatPhoto() && db('f1').closeImages.length, 15000);
      record(`photos sent without a signal (${label}): all three are saved as links`, all && link(db(id)?.images[0]) && link(chatPhoto()) && link(db('f1').closeImages[0]), J([about(db(id)?.images[0]), about(chatPhoto()), about(db('f1').closeImages[0])]));
      await sleep(600);
      mock.db.chat_messages.clear(); mock.db.jobs.get('f1').data.closeImages = [];
      await A.context().unroute(/\/(rest|storage)\/v1\//, cut); await B.context().unroute(/\/(rest|storage)\/v1\//, cut);
    }
    // files can't be sent at all, but the database answers: the job is not held up, a smaller copy goes into the row
    await A.context().route(/\/storage\/v1\//, (route) => route.abort('connectionreset'));
    const img = await picture(A, 300), t0 = Date.now();
    const id = await A.evaluate((img) => { setJobMode('photo'); newJobImages = [img]; document.getElementById('jobBooth').value = 'C02.2'; document.getElementById('jobDetails').value = 'ส่งไฟล์ไม่ได้'; isSubmittingJob = false; submitNewJob(); return jobs[0].id; }, img);
    const saved = await waitFor(() => db(id), 9000);
    record('files cannot be sent but the database works: the job is saved with a smaller copy', saved && String(db(id).images[0]).startsWith('data:image/') && db(id).images[0].length < img.length, `${((Date.now() - t0) / 1000).toFixed(1)} s, ${img.length} -> ${String(db(id)?.images[0]).length}`);
  }

  // ---- 7) the phone is locked right after pressing: the request is cut and the time is up, but the signal is fine ----
  async function locked() {
    const { B, A, db, seed } = await setup();
    await seed('k1'); await seed('k2');
    let n = 0;
    await B.context().route(JOBS, async (route) => {
      if (route.request().method() !== 'PATCH' || n++) return route.fallback();
      await sleep(1500); return route.abort('connectionreset');
    });
    await B.evaluate(() => { JOB_ROW_WAIT_MS = 1000; acceptJob('k1'); });
    record('one cut request after the time is up: tried again, not given up', await waitFor(() => db('k1')?.acceptedBy === 'ก๊อฟ', 9000), J(db('k1')?.status));
    // accept, then a note at once; the note's own save is slow: it stays on the card meanwhile
    let slow = 0;
    await B.context().route(JOBS, async (route) => { const r = route.request(); if (r.method() === 'PATCH' && r.url().includes('k2') && slow++ === 1) await sleep(2500); return route.fallback(); });
    await sleep(400);
    await B.evaluate(() => { JOB_ROW_WAIT_MS = 90000; acceptJob('k2'); });
    await note(B, 'k2', 'ถึงแล้ว');
    await waitFor(() => slow === 2); await sleep(1000);
    record('a second change stays on the card while it is being saved', await B.evaluate(() => (jobs.find((j) => j.id === 'k2').notes || []).length) === 1);
    record('...and is saved', await waitFor(() => db('k2')?.notes?.length === 1 && db('k2').acceptedBy === 'ก๊อฟ', 6000));
  }

  await Promise.all([weak().then(locked), lost().then(never), resets().then(loggedOut), photos()]);
  record('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
