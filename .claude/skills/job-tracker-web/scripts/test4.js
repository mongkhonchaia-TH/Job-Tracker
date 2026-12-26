// Photos in Supabase Storage: new job, close, note, chat, avatar, fallbacks, share, cleanup on reset.
const { chromium } = require('playwright');
const path = require('path');
const crypto = require('crypto');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}
async function device(browser, mock, label) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await mock.attach(ctx, label);
  const page = await ctx.newPage();
  const errors = [];
  const dialogs = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });
  page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
  await page.goto(mock.APP_ORIGIN + '/');
  return { ctx, page, errors, dialogs, label };
}
async function login(d, name, role) {
  await d.page.fill('#loginName', name);
  await d.page.selectOption('#loginRole', role);
  await d.page.locator('button.jt-go').first().evaluate(el => el.click());
  await d.page.waitForSelector('#appScreen:not(.hidden)');
}
const until = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout, polling: 20 }).then(() => true, () => false);
// a real JPEG made in the page (random colour so every photo is different)
const makeJpeg = (page) => page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 64; c.height = 48;
  const g = c.getContext('2d'); g.fillStyle = '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0'); g.fillRect(0, 0, 64, 48);
  return c.toDataURL('image/jpeg', 0.8);
});
const isUrl = (v) => typeof v === 'string' && v.startsWith('https://cptxntlllvexgywlteqi.supabase.co/storage/v1/object/public/job-media/');

(async () => {
  const mock = createMock({ indexPath });
  // a legacy job with a photo stored inside the row (old format) must still show
  const legacyImg = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const legacyId = 'job_1_legacy';
  mock.db.jobs.set(legacyId, { id: legacyId, created_at: mock.nextCreatedAt(), data: { seqNumber: 1, jobLabel: 'ใบงานที่ 1', jobMode: 'photo', booth: 'L1', category: 'งานทั่วไป', details: 'งานเก่า', status: 'รอรับใบงาน', createdBy: 'เก่า', createdByRole: 'กลุ่ม Counter', createdAt: Date.now() - 3600000, updatedAt: Date.now() - 3600000, images: [legacyImg], closeImages: [], notes: [], followUpCount: 0 } });
  mock.counters.photo = 1;

  const browser = await chromium.launch();
  const A = await device(browser, mock, 'A');
  const B = await device(browser, mock, 'B');
  await login(A, 'ปอน', 'กลุ่ม Counter');
  await login(B, 'ก๊อฟ', 'Electrical');
  await A.page.waitForTimeout(1000);

  // 0) legacy photo still shows
  const legacyShown = await until(B.page, (id) => { const im = document.querySelector(`[data-job-card="${id}"] img[src^="data:image/png"]`); return im && im.complete && im.naturalWidth > 0; }, legacyId);
  record('old photos saved inside the row still show', legacyShown);

  // 1) new photo job -> file in Storage, row holds only the link
  const img1 = await makeJpeg(A.page);
  const jobId = await A.page.evaluate((img) => { setJobMode('photo'); newJobImages = [img]; document.getElementById('jobDetails').value = 'ปลั๊กเสีย'; isSubmittingJob = false; submitNewJob(); return jobs[0].id; }, img1);
  const saved = await until(A.page, () => true, undefined, 10).then(async () => {
    for (let i = 0; i < 100; i++) { if (mock.db.jobs.get(jobId)) break; await new Promise(r => setTimeout(r, 50)); }
    return mock.db.jobs.get(jobId);
  });
  const dbImgs = saved?.data?.images || [];
  record('new job: row stores a Storage link, not the picture', dbImgs.length === 1 && isUrl(dbImgs[0]), String(dbImgs[0]).slice(0, 90));
  record('new job: file is in the bucket', mock.storage.size >= 1 && [...mock.storage.keys()].some(k => /^media\/\d{4}-\d{2}-\d{2}\/.+\.jpg$/.test(k)), [...mock.storage.keys()].join(','));
  const rowKB = JSON.stringify(saved?.data || {}).length;
  record('new job: row is small', rowKB < 2000, `${rowKB} bytes`);
  // photos load when their card is near the screen: B looks at the new job
  await B.page.waitForFunction((id) => document.querySelector(`#jobsList > [data-job-card="${id}"]`), jobId, { polling: 20 });
  await B.page.evaluate((id) => { document.querySelector(`#jobsList > [data-job-card="${id}"]`).scrollIntoView({ block: 'center' }); }, jobId);
  const bShows = await until(B.page, (id) => { const im = document.querySelector(`[data-job-card="${id}"] img[src^="https://"]`); return im && im.complete && im.naturalWidth > 0; }, jobId);
  record('new job: other screen shows the photo from the link', bShows);
  await A.page.waitForTimeout(600);
  const aState = await A.page.evaluate((id) => { const j = jobs.find(x => x.id === id); const im = document.querySelector(`[data-job-card="${id}"] img`); return { stored: j.images[0].slice(0, 8), shown: im && im.getAttribute('src').slice(0, 11) }; }, jobId);
  record('new job: sender keeps link in memory but shows its own copy (no reload/flash)', aState.stored === 'https://' && aState.shown === 'data:image/', JSON.stringify(aState));

  // 2) ticket note with a photo from B
  const img2 = await makeJpeg(B.page);
  await B.page.evaluate(({ id, img }) => { notePendingImages[id] = img; document.getElementById('noteInput_' + id).value = 'รูปหน้างาน'; addPostSubmitNote(id); }, { id: jobId, img: img2 });
  await until(A.page, (id) => (jobs.find(x => x.id === id)?.notes || []).some(n => n.text === 'รูปหน้างาน'));
  await A.page.waitForTimeout(1500);
  const note = (mock.db.jobs.get(jobId).data.notes || []).find(n => n.text === 'รูปหน้างาน');
  record('note photo: stored as a link', note && isUrl(note.image), String(note?.image).slice(0, 60));
  const aNoteImg = await until(A.page, (id) => [...document.querySelectorAll(`[data-job-card="${id}"] img`)].some(im => im.src.includes('/media/') && im.naturalWidth > 0), jobId);
  record('note photo: shows on the other screen', aNoteImg);

  // 3) close the job with a photo
  const img3 = await makeJpeg(B.page);
  await B.page.waitForTimeout(1600);
  await B.page.evaluate(({ id, img }) => { acceptJob(id); }, { id: jobId, img: img3 });
  await B.page.waitForTimeout(1600);
  await B.page.evaluate(({ id, img }) => { openCloseJobModal(id); closeJobImages = [img]; isActionLocked = false; confirmCloseJob(); }, { id: jobId, img: img3 });
  await A.page.waitForTimeout(2500);
  const closeImgs = mock.db.jobs.get(jobId).data.closeImages || [];
  record('close photo: stored as a link', closeImgs.length === 1 && isUrl(closeImgs[0]), String(closeImgs[0]).slice(0, 60));
  const notesAfter = (mock.db.jobs.get(jobId).data.notes || []).map(n => n.text);
  record('close keeps earlier notes', notesAfter.includes('รูปหน้างาน'));

  // 4) team chat photo
  const img4 = await makeJpeg(A.page);
  await B.page.evaluate(() => toggleLineChat(true)); // B looks at the team chat (closed by default on a computer)
  await A.page.evaluate((img) => { pendingChatImages = [img]; document.getElementById('chatInput').value = 'ดูรูปนี้'; lastChatSentAt = 0; sendChatMessage(); }, img4);
  await A.page.waitForTimeout(1500);
  const chatRow = [...mock.db.chat_messages.values()].find(r => r.data.text === 'ดูรูปนี้');
  record('chat photo: stored as a link', chatRow && isUrl(chatRow.data.image), String(chatRow?.data?.image).slice(0, 60));
  const bChat = await until(B.page, () => { const m = chatMessages.find(x => x.text === 'ดูรูปนี้'); return m && m.image && [...document.querySelectorAll('#chatMessagesBox img')].some(im => im.getAttribute('src') === safeMediaSrc(m.image) && im.naturalWidth > 0); });
  // a reloaded screen gets the message from the database: photo comes from the link
  const B2 = await device(browser, mock, 'B2');
  await login(B2, 'บี', 'Electrical');
  await B2.page.evaluate(() => toggleLineChat(true));
  const b2Chat = await until(B2.page, () => [...document.querySelectorAll('#chatMessagesBox img')].some(im => im.src.includes('/media/') && im.naturalWidth > 0), undefined, 8000);
  record('chat photo: a fresh screen loads it from the link', b2Chat);
  await B2.ctx.close();
  record('chat photo: shows on the other screen', bChat);

  // 5) profile picture becomes a file once (same picture -> same file)
  const av = await makeJpeg(A.page);
  await A.page.evaluate(async (av) => { currentUser.avatar = av; await moveMyAvatarToStorage(); }, av);
  const avatarNow = await A.page.evaluate(() => currentUser.avatar);
  record('avatar: moved to Storage', isUrl(avatarNow) && avatarNow.includes('/avatars/'), avatarNow.slice(-30));
  const avatarCount1 = [...mock.storage.keys()].filter(k => k.startsWith('avatars/')).length;
  await A.page.evaluate(async (av) => { currentUser.avatar = av; await moveMyAvatarToStorage(); }, av);
  const avatarCount2 = [...mock.storage.keys()].filter(k => k.startsWith('avatars/')).length;
  record('avatar: same picture is not uploaded twice', avatarCount1 === 1 && avatarCount2 === 1 && isUrl(await A.page.evaluate(() => currentUser.avatar)));
  await A.page.evaluate(() => { document.getElementById('chatInput').value = 'หลังเปลี่ยนรูป'; lastChatSentAt = 0; sendChatMessage(); });
  await A.page.waitForTimeout(1200);
  const chatRow2 = [...mock.db.chat_messages.values()].find(r => r.data.text === 'หลังเปลี่ยนรูป');
  record('messages carry the avatar link (small)', chatRow2 && isUrl(chatRow2.data.avatar), `${JSON.stringify(chatRow2?.data || {}).length} bytes`);

  // 6) share: linked photos (job, close and chat) all become files
  const share = await B.page.evaluate(async (id) => {
    const job = jobs.find(j => j.id === id);
    const srcs = [...(job.images || []), ...(job.closeImages || []), ...(job.notes || []).map(n => n.image)].filter(Boolean);
    const files = await Promise.all(srcs.map((src, i) => getPhotoFile(src, `p${i}.jpg`)));
    return { n: srcs.length, ok: files.filter(f => f && f.size > 100 && f.type === 'image/jpeg').length };
  }, jobId);
  record('LINE share: every linked photo can be turned into a file', share.n === 3 && share.ok === 3, JSON.stringify(share));
  // closed job: LINE gets a drawn picture of the job ticket first, then the job's own photo + the close photo (not the chat photo), and no summary text
  const modal = await B.page.evaluate(async (id) => {
    const job = jobs.find(j => j.id === id);
    const saveShare = navigator.share; navigator.share = undefined;
    await shareJobToLine(id);
    navigator.share = saveShare;
    await new Promise(r => setTimeout(r, 500));
    const shown = [...document.querySelectorAll('#lineShareImagesBox img')].map(im => im.getAttribute('src'));
    const label = document.querySelector(`[data-job-card="${id}"] button[onclick^="shareJobToLine"]`)?.textContent.trim();
    return { open: !document.getElementById('lineShareModal').classList.contains('hidden'), imgs: shown.length,
      isJobPhoto: shown.length === 3 && shown[1] === safeMediaSrc(job.images[0]) && shown[2] === safeMediaSrc(job.closeImages[0]),
      ticket: /^data:image\/jpeg/.test(shown[0] || '') && document.querySelectorAll('#lineShareImagesBox span')[1]?.textContent === 'ใบงาน',
      ticketSrc: shown[0],
      noChatPhoto: !shown.includes(safeMediaSrc((job.notes || []).find(n => n.image).image)), label,
      noText: document.getElementById('lineShareTextPreview').value === '' && document.getElementById('lineShareTextPreview').classList.contains('hidden') && document.getElementById('lineShareTextLabel').classList.contains('hidden')
        && document.getElementById('lineShareCopyTextBtn').classList.contains('hidden') };
  }, jobId);
  const ticketSrc = modal.ticketSrc; delete modal.ticketSrc;
  record('LINE share of a closed job: ticket picture + job photo + close photo (no chat photo), no summary text', modal.open && modal.imgs === 3 && modal.ticket && modal.isJobPhoto && modal.noChatPhoto && modal.noText && modal.label === 'แชร์รูปเข้า LINE (3 รูป)', JSON.stringify(modal));
  if (ticketSrc && process.env.SHOT_DIR) require('fs').writeFileSync(require('path').join(process.env.SHOT_DIR, 'line-ticket.jpg'), Buffer.from(ticketSrc.split(',')[1], 'base64'));
  const ticketSize = await B.page.evaluate((src) => new Promise(r => { const im = new Image(); im.onload = () => r([im.naturalWidth, im.naturalHeight]); im.onerror = () => r(null); im.src = src; }), ticketSrc);
  record('ticket picture is a readable 1080-wide image', !!ticketSize && ticketSize[0] === 1080 && ticketSize[1] > 400, JSON.stringify(ticketSize));
  await B.page.evaluate(() => { document.getElementById('lineShareModal').classList.add('hidden'); });
  // a scheduled job also gets the date/time line, between category and details
  const sched = await B.page.evaluate(async (id) => {
    const job = jobs.find(j => j.id === id);
    const keep = [job.scheduledDate, job.scheduledTime, job.status];
    job.scheduledDate = '2026-12-10'; job.scheduledTime = '09:30'; job.status = 'กำลังทำ';
    const saveShare = navigator.share; navigator.share = undefined;
    await shareJobToLine(id);
    navigator.share = saveShare;
    [job.scheduledDate, job.scheduledTime, job.status] = keep;
    // the ticket picture is drawn first; a busy machine needs longer than a fixed 300 ms
    for (let i = 0; i < 50 && !document.getElementById('lineShareTextPreview').value; i++) await new Promise(r => setTimeout(r, 100));
    const t = document.getElementById('lineShareTextPreview').value.split('\n');
    document.getElementById('lineShareModal').classList.add('hidden');
    return t;
  }, jobId);
  record('LINE share: scheduled job adds the date/time line', (() => { const i = sched.indexOf('⏰ วัน/เวลานัดหมาย: 10 ธ.ค. 69 เวลา 09:30 น.');
    return i > 0 && sched.length <= 5 && sched[i - 1].startsWith('🏷️ ประเภท:') && sched[i + 1]?.startsWith('📝 รายละเอียด:'); })(), JSON.stringify(sched));
  // phone share sheet (navigator.share): ticket picture + job photo + close photo, no text
  const native = await B.page.evaluate(async (id) => {
    const save = [navigator.share, navigator.canShare];
    let got = null;
    navigator.canShare = () => true;
    navigator.share = async (d) => { got = { files: (d.files || []).length, text: !!d.text }; };
    await shareJobToLine(id);
    await new Promise(r => setTimeout(r, 300));
    [navigator.share, navigator.canShare] = save;
    return got;
  }, jobId);
  record('phone share sheet gets the ticket picture + job photo + close photo, no text', native && native.files === 3 && !native.text, JSON.stringify(native));
  // a job not closed yet: still the summary text (only label / booth / category / details) with the job photo
  const openText = await B.page.evaluate(async (id) => {
    const job = jobs.find(j => j.id === id);
    const keep = job.status; job.status = 'กำลังทำ';
    const save = [navigator.share, navigator.canShare];
    let got = null;
    navigator.canShare = () => true;
    navigator.share = async (d) => { got = { files: (d.files || []).length, text: d.text || '' }; };
    await shareJobToLine(id);
    await new Promise(r => setTimeout(r, 300));
    [navigator.share, navigator.canShare] = save;
    job.status = keep;
    const t = (got && got.text || '').split('\n');
    return { files: got && got.files, ok: t[0] === `📋 ${job.jobLabel}` && t.length <= 4 && /รายละเอียด: ปลั๊กเสีย/.test(got.text)
      && t.every(l => /^(📋|📍 บูธ:|🏷️ ประเภท:|📝 รายละเอียด:)/.test(l)) };
  }, jobId);
  record('LINE share of a job not closed yet: job photo + the summary text as before', openText.files === 1 && openText.ok, JSON.stringify(openText));
  // the same job before it was closed (still open): only the job photo, even if a close photo is there
  const openShare = await B.page.evaluate(async (id) => {
    const job = jobs.find(j => j.id === id);
    const keep = job.status; job.status = 'กำลังทำ';
    const n = collectJobSharePhotos(job).length;
    job.status = keep;
    return n;
  }, jobId);
  record('LINE share of a job not closed yet: only the job photo (no ticket picture)', openShare === 1, String(openShare));

  // 7) Storage not set up (old SQL) -> photos saved the old way, nothing lost
  mock.setStorageAvailable(false);
  const C = await device(browser, mock, 'C');
  await login(C, 'แพร', 'กลุ่ม Counter');
  await C.page.waitForTimeout(800);
  const img5 = await makeJpeg(C.page);
  const id5 = await C.page.evaluate((img) => { setJobMode('photo'); newJobImages = [img]; document.getElementById('jobDetails').value = 'ไม่มี bucket'; isSubmittingJob = false; submitNewJob(); return jobs[0].id; }, img5);
  await C.page.waitForTimeout(1500);
  const r5 = mock.db.jobs.get(id5);
  record('no bucket yet: job still saved with the photo inside', r5 && (r5.data.images || [])[0] === img5);
  await B.page.waitForFunction((id) => document.querySelector(`#jobsList > [data-job-card="${id}"]`), id5);
  await B.page.evaluate((id) => { document.querySelector(`#jobsList > [data-job-card="${id}"]`).scrollIntoView({ block: 'center' }); }, id5);
  const b5 = await until(B.page, (id) => { const im = document.querySelector(`[data-job-card="${id}"] img[src^="data:image/jpeg"]`); return im && im.naturalWidth > 0; }, id5);
  record('no bucket yet: other screen shows the photo', b5);
  mock.setStorageAvailable(true);

  // 8) upload drops mid-way -> falls back, job saved
  mock.storageFail.add('media/');
  await A.page.evaluate(() => { window.mediaUploadLimitMs = () => 800; }); // a cut upload is tried again for 20-60 s in the page
  const img6 = await makeJpeg(A.page);
  const id6 = await A.page.evaluate((img) => { setJobMode('photo'); newJobImages = [img]; document.getElementById('jobDetails').value = 'เน็ตหลุดตอนอัปโหลด'; isSubmittingJob = false; submitNewJob(); return jobs[0].id; }, img6);
  await A.page.waitForTimeout(2000);
  const r6 = mock.db.jobs.get(id6);
  record('upload fails: job still saved with the photo inside', r6 && (r6.data.images || [])[0] === img6);
  mock.storageFail.clear();
  const img7 = await makeJpeg(A.page);
  const id7 = await A.page.evaluate((img) => { setJobMode('photo'); newJobImages = [img]; document.getElementById('jobDetails').value = 'เน็ตกลับมา'; isSubmittingJob = false; submitNewJob(); return jobs[0].id; }, img7);
  await A.page.waitForTimeout(1500);
  record('after a failed upload, the next photo uses Storage again', isUrl(mock.storage && mock.db.jobs.get(id7)?.data?.images?.[0]));

  // 9) edit a job: keep old photo link, add a new photo
  const img8 = await makeJpeg(A.page);
  await A.page.waitForTimeout(1600);
  await A.page.evaluate(({ id, img }) => { openEditJobModal(id); editJobImages.push(img); isActionLocked = false; saveEditedJob(); }, { id: id7, img: img8 });
  await A.page.waitForTimeout(2000);
  const r8 = mock.db.jobs.get(id7).data.images || [];
  record('edit: old link kept, new photo uploaded', r8.length === 2 && r8.every(isUrl), r8.map(x => x.slice(-20)).join(' , '));

  // 10) reset deletes daily photo folders older than 14 days only
  const day = (n) => { const d = new Date(Date.now() - n * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const jpg = Buffer.from('ffd8ffe000', 'hex');
  mock.storage.set(`media/${day(20)}/old1.jpg`, { body: jpg, contentType: 'image/jpeg', createdAt: Date.now() - 20 * 86400000 });
  mock.storage.set(`media/${day(20)}/old2.jpg`, { body: jpg, contentType: 'image/jpeg', createdAt: Date.now() - 20 * 86400000 });
  mock.storage.set(`media/${day(10)}/mid.jpg`, { body: jpg, contentType: 'image/jpeg', createdAt: Date.now() - 10 * 86400000 });
  mock.storage.set(`avatars/old-avatar.jpg`, { body: jpg, contentType: 'image/jpeg', createdAt: Date.now() - 60 * 86400000 });
  await A.page.waitForTimeout(1600);
  await A.page.evaluate(() => { openResetModal(); document.getElementById('resetPinInput').value = '9999'; executeResetJobs('none'); });
  await until(B.page, () => jobs.length === 0, undefined, 10000);
  await A.page.waitForTimeout(2000);
  const keys = [...mock.storage.keys()];
  record('reset: photo folders older than 14 days deleted', !keys.some(k => k.includes(day(20))), keys.filter(k => k.includes(day(20))).join(','));
  record('reset: newer photos and avatars kept', keys.includes(`media/${day(10)}/mid.jpg`) && keys.includes('avatars/old-avatar.jpg') && keys.some(k => k.includes(day(0))));

  // 11) picking photos: one unreadable file among several, a very tall picture, an empty picture from the browser
  const pick = await A.page.evaluate(async () => {
    const jpg = async (w, h, c) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, w, h); return new Promise(r => cv.toBlob(b => r(new File([b], 'p.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.8)); };
    const wait = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms && !fn()) await new Promise(r => setTimeout(r, 50)); };
    const bad = new File([new TextEncoder().encode('not a picture')], 'broken.jpg', { type: 'image/jpeg' });
    setJobMode('photo'); newJobImages = []; renderImagePreviews('new');
    handleJobFiles({ target: { files: [await jpg(320, 240, '#c33'), bad, await jpg(320, 240, '#3c3')], value: 'x' } }, 'new');
    await wait(() => newJobImages.length >= 2, 6000);
    await new Promise(r => setTimeout(r, 300));
    const multi = { n: newJobImages.length, busy: activeCompressions };
    newJobImages = []; renderImagePreviews('new');
    // long screenshot narrower than the resize width: iPhone can't draw more than ~16.7 MP, so it must be made smaller
    const tall = await jpg(1080, 18000, '#eef');
    const out = await new Promise(r => compressImage(tall, 1280, 0.8, r));
    const im = new Image(); im.src = out; await im.decode();
    const tallMp = im.naturalWidth * im.naturalHeight / 1e6;
    // the browser hands back an empty picture (what iPhone does when out of canvas memory): not attached
    const orig = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function () { return 'data:,'; };
    let got = null;
    compressImage(await jpg(200, 150, '#333'), 1280, 0.8, (v) => { got = v; });
    await wait(() => activeCompressions === 0, 3000);
    HTMLCanvasElement.prototype.toDataURL = orig;
    return { multi, tallMp, tallH: im.naturalHeight, emptyGot: got, emptyBusy: activeCompressions };
  });
  record('3 photos picked, middle one unreadable: the other 2 are still attached', pick.multi.n === 2 && pick.multi.busy === 0, JSON.stringify(pick.multi));
  record('very tall picture is reduced to about 8 MP (iPhone can draw it)', pick.tallMp <= 8.05 && pick.tallH > 5000, pick.tallMp.toFixed(3) + ' MP'); // a pixel of rounding is fine: the iPhone limit is ~16.7 MP
  record('empty picture from the browser is not attached, nothing left busy', pick.emptyGot === null && pick.emptyBusy === 0, JSON.stringify(pick));

  const errs = [A, B, C].flatMap(d => d.errors).filter(e => !/Failed to load resource|ERR_CONNECTION_RESET|net::/.test(e));
  console.log('\nUnexpected errors:', errs.slice(0, 10));
  const fails = results.filter(r => !r.ok);
  console.log(`\n${results.length - fails.length}/${results.length} passed`);
  await browser.close();
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
