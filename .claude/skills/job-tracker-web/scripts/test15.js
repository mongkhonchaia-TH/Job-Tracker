// Jobs sent in from a LINE group by the LINE bot (Edge Function "line-webhook"): they wait as drafts in table
// job_drafts until a Counter person checks them. Counter phones see a "ใบงานจาก LINE รอตรวจ" bar that updates live,
// "ใช้ใบงานนี้" fills the new-job form (photos are reused as links, not uploaded again), sending the job takes the
// draft off every Counter phone, "ไม่ใช้" drops it, other roles never load or listen to drafts, and an older database
// without the table just hides the feature. In-memory Supabase only.
const { chromium } = require('playwright');
const path = require('path');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}
const until = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function login(page, name, roleValue) {
  await page.fill('#loginName', name);
  await page.selectOption('#loginRole', roleValue);
  await page.locator('button.jt-go').first().evaluate(el => el.click());
  await page.waitForSelector('#appScreen:not(.hidden)');
}

const SB = 'https://cptxntlllvexgywlteqi.supabase.co';
const pngBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64');

(async () => {
  const mock = createMock({ indexPath });
  // photos the bot already copied into Storage
  const photo = (name) => {
    mock.storage.set(`media/2026-12-12/${name}`, { body: pngBytes, contentType: 'image/png', createdAt: Date.now() });
    return `${SB}/storage/v1/object/public/job-media/media/2026-12-12/${name}`;
  };
  const img1 = photo('line_a.png');
  const img2 = photo('line_b.png');
  const addDraft = (id, data, emit = true) => {
    const now = Date.now();
    const row = {
      id,
      data: { source: 'line', status: 'pending', chatId: 'Cgrp', lineUserId: 'U1', groupName: '', senderName: '', text: '', images: [], cmdIds: [], createdAt: now, updatedAt: now, ...data },
      created_at: now,
    };
    mock.db.job_drafts.set(id, row);
    if (emit) mock.emitPg('job_drafts', 'INSERT', row, null);
    return row;
  };
  addDraft('ld_1', { text: 'บูธ A12 ไฟดับ ด่วน', groupName: 'งาน BIG Motor', senderName: 'พี่เอ', createdAt: Date.now() - 60000 }, false);
  addDraft('ld_old', { text: 'ส่งไปแล้ว', status: 'used' }, false);

  const browser = await chromium.launch();
  const newCtx = async (label, viewport = { width: 1280, height: 900 }) => {
    const ctx = await browser.newContext({ viewport });
    await mock.attach(ctx, label);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${label}: ${e.message}`));
    page.on('dialog', d => d.accept());
    await page.goto(mock.APP_ORIGIN + '/');
    return page;
  };
  const errors = [];
  const banner = (page) => page.evaluate(() => {
    const el = document.getElementById('lineDraftBanner');
    return { shown: !el.classList.contains('hidden'), count: document.getElementById('lineDraftBannerCount').textContent, text: document.getElementById('lineDraftBannerText').textContent };
  });
  const toasts = (page) => page.evaluate(() => [...document.querySelectorAll('#toastContainer > div')].map(d => d.textContent).join(' | '));
  const clearToasts = (page) => page.evaluate(() => { document.getElementById('toastContainer').innerHTML = ''; });

  const A = await newCtx('A');
  await login(A, 'แอน', 'กลุ่ม Counter');
  const B = await newCtx('B');
  await login(B, 'บี', 'กลุ่ม Counter');
  const C = await newCtx('C');
  await login(C, 'ก๊อฟ', 'Electrical');

  // 1) Counter sees the waiting draft (the used one is not shown); Electrical never asks for drafts
  let ok = await until(A, () => !document.getElementById('lineDraftBanner').classList.contains('hidden'));
  let b = await banner(A);
  record('counter: bar shows 1 draft waiting with group and text', ok && b.count === '1' && b.text.includes('งาน BIG Motor') && b.text.includes('บูธ A12'), JSON.stringify(b));
  await sleep(600);
  const cDraftRequests = mock.stats.rest.filter(r => r.label === 'C' && r.path === 'job_drafts').length;
  record('electrical: no draft bar and never loads drafts', !(await banner(C)).shown && cDraftRequests === 0 && await C.evaluate(() => lineDraftChannel === null), String(cDraftRequests));

  // 2) a new draft arrives live on both Counter phones (with a toast), not on the Electrical phone
  const cRtBefore = mock.stats.realtimeDelivered.C || 0;
  await clearToasts(A);
  addDraft('ld_2', { text: 'เพิ่มปลั๊ก 2 จุด <b>หน้าบูธ</b>\nบูธ B07', images: [img1, img2], groupName: 'งาน BIG Motor', senderName: 'คุณบี' });
  ok = await until(A, () => document.getElementById('lineDraftBannerCount').textContent === '2')
    && await until(B, () => document.getElementById('lineDraftBannerCount').textContent === '2');
  const tA = await toasts(A);
  record('new draft shows up live on every Counter phone, with a toast', ok && tA.includes('ใบงานจาก LINE รอตรวจ: งาน BIG Motor') && tA.includes('คุณบี'), tA);
  await sleep(300);
  record('the Electrical phone gets no realtime message for it', (mock.stats.realtimeDelivered.C || 0) === cRtBefore,
    `${cRtBefore} -> ${mock.stats.realtimeDelivered.C || 0}`);

  // 3) the list: newest first, booth/category/photo chips, thumbnails, text shown as text (no HTML)
  await A.evaluate(() => openLineDraftsModal());
  const list = await A.evaluate(() => [...document.querySelectorAll('#lineDraftsList [data-line-draft]')].map(el => ({
    id: el.getAttribute('data-line-draft'),
    text: el.textContent.replace(/\s+/g, ' '),
    chips: [...el.querySelectorAll('span.rounded-full')].map(c => c.textContent),
    imgs: el.querySelectorAll('img').length,
    bold: el.querySelectorAll('b').length,
  })));
  record('list: 2 drafts, newest first', list.length === 2 && list[0].id === 'ld_2' && list[1].id === 'ld_1', JSON.stringify(list.map(x => x.id)));
  record('list: booth / category / photo chips and thumbnails', JSON.stringify(list[0].chips) === JSON.stringify(['บูธ B07', 'งานเพิ่มเติม', 'รูป 2 รูป']) && list[0].imgs === 2
    && JSON.stringify(list[1].chips) === JSON.stringify(['บูธ A12', 'งานเร่งด่วน']) && list[1].imgs === 0, JSON.stringify(list));
  record('list: LINE text is shown as plain text (no HTML from LINE)', list[0].text.includes('<b>หน้าบูธ</b>') && list[0].bold === 0);

  // 4) "ใช้ใบงานนี้" fills the form: photo mode, the 2 photos as links, booth read, popup closed
  const uploadsBefore = (mock.stats.storage || []).filter(s => s.method === 'POST' && !s.p.startsWith('object/list')).length;
  await A.evaluate(() => useLineDraft('ld_2'));
  const f = await A.evaluate(() => ({
    mode: currentJobMode, imgs: [...newJobImages], booth: document.getElementById('jobBooth').value,
    details: document.getElementById('jobDetails').value, hint: document.getElementById('parsedHint').textContent,
    modalOpen: !document.getElementById('lineDraftsModal').classList.contains('hidden'),
  }));
  record('use: form filled in photo mode with the 2 LINE photos', f.mode === 'photo' && f.imgs.length === 2 && f.imgs[0] === img1 && f.imgs[1] === img2, JSON.stringify(f));
  record('use: booth and text filled, hint says it came from LINE, popup closed',
    f.booth === 'B07' && f.details.includes('เพิ่มปลั๊ก 2 จุด') && f.hint.startsWith('กรอกจากใบงาน LINE') && !f.modalOpen, JSON.stringify(f));
  record('use: nothing is sent by itself', ![...mock.db.jobs.values()].some(j => String(j.data.details || '').includes('เพิ่มปลั๊ก')));

  // 5) sending it: job saved with the same photo links (no new upload), draft marked used, gone on both phones
  await A.evaluate(() => submitNewJob());
  ok = await until(A, () => true);
  const saved = await (async () => {
    for (let i = 0; i < 60; i++) {
      const j = [...mock.db.jobs.values()].find(x => String(x.data.details || '').includes('เพิ่มปลั๊ก'));
      if (j && mock.db.job_drafts.get('ld_2').data.status === 'used') return j;
      await sleep(100);
    }
    return null;
  })();
  const d2 = mock.db.job_drafts.get('ld_2').data;
  const uploadsAfter = (mock.stats.storage || []).filter(s => s.method === 'POST' && !s.p.startsWith('object/list')).length;
  record('send: job saved with the LINE photo links, no second upload',
    !!saved && saved.data.images.length === 2 && saved.data.images[0] === img1 && saved.data.booth === 'B07' && uploadsAfter === uploadsBefore,
    JSON.stringify({ images: saved && saved.data.images, uploadsBefore, uploadsAfter }));
  record('send: draft marked used, by whom and which job', d2.status === 'used' && d2.doneBy === 'แอน' && d2.jobId === saved?.id && /ใบงานที่/.test(d2.jobLabel), JSON.stringify(d2));
  ok = await until(B, () => document.getElementById('lineDraftBannerCount').textContent === '1')
    && await until(A, () => document.getElementById('lineDraftBannerCount').textContent === '1');
  record('send: the draft leaves the list on both Counter phones', ok, JSON.stringify([await banner(A), await banner(B)]));

  // 6) B starts on ld_1 while A drops it: B is told, and B's send does not touch the draft again
  await B.evaluate(() => useLineDraft('ld_1'));
  await clearToasts(B);
  await A.evaluate(() => dismissLineDraft('ld_1'));
  ok = await until(A, () => document.getElementById('lineDraftBanner').classList.contains('hidden'));
  const d1 = mock.db.job_drafts.get('ld_1').data;
  record('ไม่ใช้: draft dropped (after confirming), bar hidden', ok && d1.status === 'dismissed' && d1.doneBy === 'แอน', JSON.stringify(d1));
  ok = await until(B, () => document.getElementById('lineDraftBanner').classList.contains('hidden') && activeLineDraft === null);
  const tB = await toasts(B);
  record('the other Counter phone, which was filling it in, is told', ok && tB.includes('มีคนจัดการแล้ว') && tB.includes('เลือกไม่ใช้'), tB);
  const jobsBeforeB = mock.db.jobs.size;
  await B.evaluate(() => submitNewJob());
  ok = await until(B, (n) => true, null);
  for (let i = 0; i < 40 && mock.db.jobs.size === jobsBeforeB; i++) await sleep(100);
  await sleep(300);
  record('B can still send what it typed; the dropped draft stays dropped by แอน',
    mock.db.jobs.size === jobsBeforeB + 1 && mock.db.job_drafts.get('ld_1').data.status === 'dismissed' && mock.db.job_drafts.get('ld_1').data.doneBy === 'แอน');

  // 7) using a draft, then replacing everything with another job: the draft stays waiting
  addDraft('ld_3', { text: 'บูธ C33 ไฟกระพริบ', groupName: 'งาน X' });
  await until(A, () => document.getElementById('lineDraftBannerCount').textContent === '1');
  await A.evaluate(() => useLineDraft('ld_3'));
  await A.evaluate(() => {
    document.getElementById('jobBooth').value = '1A1';
    document.getElementById('jobDetails').value = 'งานอื่นที่พิมพ์เอง ไม่เกี่ยว';
    submitNewJob();
  });
  for (let i = 0; i < 40 && ![...mock.db.jobs.values()].some(j => j.data.details === 'งานอื่นที่พิมพ์เอง ไม่เกี่ยว'); i++) await sleep(100);
  await sleep(500);
  record('form replaced by another job: the LINE draft is not marked used', mock.db.job_drafts.get('ld_3').data.status === 'pending'
    && (await banner(A)).count === '1');

  // 8) tapping the push notification opens the list (Counter only)
  await A.evaluate(() => { closeModal('lineDraftsModal'); openFromNotification({ lineDraft: 'ld_3' }); });
  record('notification "ใบงานจาก LINE" opens the list', await A.evaluate(() => !document.getElementById('lineDraftsModal').classList.contains('hidden')));
  await A.evaluate(() => closeModal('lineDraftsModal'));
  await C.evaluate(() => openFromNotification({ lineDraft: 'ld_3' }));
  record('…but not on an Electrical phone', await C.evaluate(() => document.getElementById('lineDraftsModal').classList.contains('hidden')));

  // 9) after a reconnect the list is loaded again (drafts that came while offline show up)
  addDraft('ld_4', { text: 'มาระหว่างหลุด บูธ D44' }, false);
  await A.evaluate(() => setupRealtimeChannels(true));
  ok = await until(A, () => document.getElementById('lineDraftBannerCount').textContent === '2', null, 10000);
  record('after reconnecting, drafts missed meanwhile appear', ok, JSON.stringify(await banner(A)));
  const channels = await A.evaluate(() => sb.getChannels().filter(c => c.topic.startsWith('realtime:jt-line-drafts')).length);
  record('only one draft channel after reconnecting', channels === 1, String(channels));

  // 10) logout hides everything and stops listening
  await A.evaluate(() => handleLogout());
  record('logout: bar hidden, not listening', await A.evaluate(() => document.getElementById('lineDraftBanner').classList.contains('hidden') && lineDraftChannel === null && lineDrafts.length === 0));

  // 11) phone: the bar and the list fit the screen
  const P = await newCtx('P', { width: 375, height: 667 });
  await login(P, 'ปุ๊ก', 'กลุ่ม Counter');
  await until(P, () => !document.getElementById('lineDraftBanner').classList.contains('hidden'));
  const fit = await P.evaluate(() => {
    const out = [];
    const check = (el, what) => { const r = el.getBoundingClientRect(); if (r.width && (r.left < -1 || r.right > innerWidth + 1)) out.push(`${what} ${Math.round(r.left)}-${Math.round(r.right)}`); };
    check(document.getElementById('lineDraftBanner'), 'bar');
    openLineDraftsModal();
    document.querySelectorAll('#lineDraftsModal button, #lineDraftsList img').forEach((el, i) => check(el, `item${i}`));
    return out;
  });
  record('phone 375 px: bar and list buttons fit on screen', fit.length === 0, fit.join(', '));

  // 12) a database without the job_drafts table (SQL not run yet): no bar, no errors, no retries
  const saved12 = mock.db.job_drafts;
  delete mock.db.job_drafts;
  const D = await newCtx('D');
  await login(D, 'ดี', 'กลุ่ม Counter');
  ok = await until(D, () => lineDraftsUnavailable === true);
  await sleep(800);
  const dReq = mock.stats.rest.filter(r => r.label === 'D' && r.path === 'job_drafts').length;
  record('older database: feature hidden, asked only once, not listening',
    ok && !(await banner(D)).shown && await D.evaluate(() => lineDraftChannel === null) && dReq <= 2, String(dReq));
  mock.db.job_drafts = saved12;

  record('no page errors', errors.length === 0, errors.join(' | '));

  await browser.close();
  const passed = results.filter(x => x.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
