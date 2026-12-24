// Photos on job sheets stay sharp: enough pixels are kept for wide, tall and very long pictures, a tiny preview picture is
// pointed out to the sender, and the photo viewer can be zoomed. In-memory Supabase only.
const { chromium } = require('playwright');
const path = require('path');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
const J = JSON.stringify;
function record(name, ok, info = '') {
  results.push({ name, ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}
const until = (page, fn, arg = null, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);

(async () => {
  const mock = createMock({ indexPath });
  const browser = await chromium.launch();
  const errors = [];
  async function open(name, role, size, touch) {
    const ctx = await browser.newContext({ viewport: size, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 3 : 1, serviceWorkers: 'block' });
    await mock.attach(ctx, name);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    page.on('dialog', d => d.accept());
    await page.goto(mock.APP_ORIGIN + '/');
    await page.fill('#loginName', name);
    await page.selectOption('#loginRole', role);
    await page.locator('button.jt-go').first().evaluate(el => el.click());
    await page.waitForSelector('#appScreen:not(.hidden)');
    await page.evaluate(() => {
      // a camera-like picture: soft colours, and in the middle thin lines like the print on a breaker (4 px dark, 4 px light)
      window.makePhoto = (w, h, name = 'photo.jpg', q = 0.95) => new Promise((done) => {
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const g = c.getContext('2d'), grad = g.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, '#8FA3B8'); grad.addColorStop(.5, '#D9C7A5'); grad.addColorStop(1, '#4C5B52');
        g.fillStyle = grad; g.fillRect(0, 0, w, h);
        for (let i = 0; i < 500; i++) { g.fillStyle = `hsla(${(i * 37) % 360},30%,${30 + i % 40}%,.5)`; g.fillRect((i * 531) % w, (i * 293) % h, 20 + i % 90, 14 + i % 60); }
        const bx = Math.round(w * .4), by = Math.round(h * .4), bw = Math.round(w * .2), bh = Math.round(h * .2);
        g.fillStyle = '#F2F2F2'; g.fillRect(bx, by, bw, bh);
        g.fillStyle = '#101010'; for (let x = bx; x < bx + bw; x += 8) g.fillRect(x, by, 4, bh);
        c.toBlob((b) => { c.width = 0; done(new File([b], name, { type: 'image/jpeg' })); }, 'image/jpeg', q);
      });
      // size, and how clearly the thin lines still show where they were in the original (0 = grey mush, 1 = black and white)
      window.readPhoto = (src, W) => new Promise((done, bad) => {
        const i = new Image(); i.crossOrigin = 'anonymous'; i.onerror = () => bad(new Error('photo did not load')); i.onload = () => {
          const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d'); g.drawImage(i, 0, 0);
          W = W || c.width; const k = c.width / W, bx = Math.round(W * .4), bw = Math.round(W * .2), row = g.getImageData(0, Math.round(c.height * .5), c.width, 1).data;
          const at = (x) => { const p = x * k - .5, i = Math.max(0, Math.floor(p)), f = p - i; return row[i * 4 + 1] * (1 - f) + row[Math.min(c.width - 1, i + 1) * 4 + 1] * f; };
          let dark = 0, light = 0, n = 0; for (let x = bx + 80; x < bx + bw - 80; x += 8) { dark += at(x + 2); light += at(x + 6); n++; }
          done({ w: c.width, h: c.height, lines: +((light - dark) / n / 226).toFixed(2) });
        }; i.src = src;
      });
      window.toasts = () => [...document.querySelectorAll('#toastContainer > *')].map(t => t.textContent.replace(/\s+/g, ' ')).join(' | ');
      window.attach = (files, target = 'new') => handleJobFiles({ target: { files, value: '' } }, target);
    });
    return page;
  }
  const [A, B] = await Promise.all([open('แอน', 'กลุ่ม Counter', { width: 1280, height: 900 }, false), open('ก๊อฟ', 'Electrical', { width: 360, height: 740 }, true)]);

  // ---------- 1) what is kept of a picture ----------
  const keep = async (w, h) => A.evaluate(async ([w, h]) => {
    setJobMode('photo'); newJobImages = [];
    attach([await makePhoto(w, h)]);
    for (let i = 0; i < 100 && !newJobImages.length; i++) await new Promise(r => setTimeout(r, 100));
    const r = await readPhoto(newJobImages[0], w); r.kb = Math.round(newJobImages[0].length * .75 / 1024); return r;
  }, [w, h]);
  const wide = await keep(4000, 2250);
  record('wide phone photo (4000x2250): at least 2000 px kept, thin lines still readable', wide.w >= 2000 && wide.lines >= .6, J(wide));
  const land = await keep(4000, 3000);
  record('landscape photo (4000x3000): at least 1900 px kept, thin lines still readable', land.w >= 1900 && land.lines >= .5, J(land));
  const tall = await keep(3000, 4000);
  record('upright photo (3000x4000): at least 1900 px high, thin lines still readable', tall.h >= 1900 && tall.lines >= .5, J(tall));
  const shot = await keep(1080, 5000);
  record('long screenshot (1080x5000): not shrunk at all', shot.w === 1080 && shot.h === 5000, J(shot));
  const pano = await keep(9000, 1800);
  record('panorama (9000x1800): more than the old 1280 px, within the iPhone drawing limit', pano.w >= 2500 && pano.w * pano.h <= 8000000, J(pano));
  const small = await keep(900, 700);
  record('a picture that is already small keeps its size', small.w === 900 && small.h === 700, J(small));
  // pictures LINE has already shrunk (about 1706 x 960): the old page made them smaller once more
  const line = await A.evaluate(async () => { const f = await makePhoto(1706, 960, 'line.jpg', .8); newJobImages = []; attach([f]); for (let i = 0; i < 100 && !newJobImages.length; i++) await new Promise(r => setTimeout(r, 100)); const read = async (u) => { const b = await createImageBitmap(await (await fetch(u)).blob()), c = document.createElement('canvas'); c.width = b.width; c.height = b.height; const g = c.getContext('2d'); g.drawImage(b, 0, 0); return { w: b.width, d: g.getImageData(0, 0, b.width, b.height).data }; }; const a = await read(URL.createObjectURL(f)), z = await read(newJobImages[0]); let e = 0; if (a.w !== z.w) return { w: z.w, off: null }; for (let i = 0; i < a.d.length; i += 4) e += (a.d[i + 1] - z.d[i + 1]) ** 2; return { w: z.w, off: +Math.sqrt(e / (a.d.length / 4)).toFixed(2) }; });
  record('a picture from LINE (1706x960) keeps its size and looks the same as what was picked', line.w === 1706 && line.off < 2.2, J(line));
  record('photos stay light enough for a weak signal and the free plan (under 1.2 MB each here)', [wide, land, tall].every(p => p.kb < 1200), J([wide.kb, land.kb, tall.kb]));

  // ---------- 2) a tiny preview picture is pointed out ----------
  const warn = async (page, w, h, how) => page.evaluate(async ([w, h, how]) => {
    document.getElementById('toastContainer').innerHTML = ''; newJobImages = []; pendingChatImages = [];
    if (typeof smallPhotoNoteAt !== 'undefined') smallPhotoNoteAt = 0; // each case starts fresh (the note is shown once per batch)
    const f = [await makePhoto(w, h), await makePhoto(w, h + 1)];
    if (how === 'job') attach(f); else handleChatImage({ target: { files: f, value: '' } });
    const list = () => how === 'job' ? newJobImages : pendingChatImages;
    for (let i = 0; i < 100 && list().length < 2; i++) await new Promise(r => setTimeout(r, 100));
    await new Promise(r => setTimeout(r, 500));
    const n = list().length; pendingChatImages = []; newJobImages = [];
    return { n, count: (toasts().match(/รูปเล็ก/g) || []).length, text: toasts() };
  }, [w, h, how]);
  const t1 = await warn(A, 500, 281, 'job');
  record('two 500x281 pictures: attached, with one note that they are small, naming the size', t1.n === 2 && t1.count === 1 && /500\s?×\s?28[12]/.test(t1.text), J(t1));
  const t2 = await warn(A, 1600, 1200, 'job');
  record('a normal photo gives no such note', t2.n === 2 && t2.count === 0, J(t2));
  const t3 = await warn(A, 281, 500, 'chat');
  record('team chat: the same note', t3.n === 2 && t3.count === 1, J(t3));

  // ---------- 3) the other phone gets the sharp file ----------
  await A.evaluate(async () => { setJobMode('photo'); newJobImages = []; attach([await makePhoto(4000, 2250)]); });
  await until(A, () => newJobImages.length === 1);
  await A.evaluate(() => { document.getElementById('jobBooth').value = 'K7'; document.getElementById('jobDetails').value = 'ป้ายเบรกเกอร์'; isSubmittingJob = false; submitNewJob(); });
  const got = await until(B, () => (jobs.find(j => j.booth === 'K7')?.images || [])[0]?.startsWith('https://'));
  const far = got ? await B.evaluate(async () => readPhoto(jobs.find(j => j.booth === 'K7').images[0], 4000)) : null;
  record('the electrician\'s phone gets the same sharp file as a link', !!far && far.w === wide.w && far.lines >= .6, J(far));
  await B.evaluate(async () => { const j = jobs.find(j => j.booth === 'K7'); handleNoteImageSelect({ target: { files: [await makePhoto(3000, 4000)], value: '' } }, j.id); });
  await until(B, () => getNotePendingImages(jobs.find(j => j.booth === 'K7').id).length === 1);
  const note = await B.evaluate(async () => readPhoto(getNotePendingImages(jobs.find(j => j.booth === 'K7').id)[0], 3000));
  record('a photo in the job\'s chat is kept as sharp as one on the job', note.h >= 1900 && note.lines >= .5, J(note));
  const wait = await A.evaluate(() => typeof mediaUploadLimitMs === 'function' ? { ms: [100 * 1024, 300 * 1024, 5 * 1024 * 1024].map(mediaUploadLimitMs), grace: LIVE_ARRIVAL_GRACE_MS } : null);
  record('bigger photos get more time to upload on a weak signal, and other phones keep the job at least 30 s longer than that', !!wait && wait.ms[0] === 20000 && wait.ms[1] >= 30000 && wait.ms[2] <= wait.grace - 30000, J(wait));

  // closing with a photo while the upload is slow: the other phone must not fall back to "in progress" meanwhile
  let hold = 5000;
  await B.context().route(/\/storage\/v1\/object\//, async (route) => { if (route.request().method() === 'POST') await new Promise(r => setTimeout(r, hold)); return route.fallback(); });
  await B.evaluate(() => acceptJob(jobs.find(j => j.booth === 'K7').id));
  await until(A, () => jobs.find(j => j.booth === 'K7').acceptedBy === 'ก๊อฟ');
  await A.waitForTimeout(2500);
  await A.evaluate(() => { window.seen = []; setInterval(() => { const s = jobs.find(j => j.booth === 'K7')?.status || 'missing'; if (seen[seen.length - 1] !== s) seen.push(s); }, 40); });
  await B.evaluate(async () => { const j = jobs.find(j => j.booth === 'K7'); openCloseJobModal(j.id); attach([await makePhoto(3000, 2000)], 'close'); });
  await until(B, () => closeJobImages.length === 1);
  await B.evaluate(() => confirmCloseJob());
  const linked = await until(A, () => (jobs.find(j => j.booth === 'K7')?.closeImages || [])[0]?.startsWith('https://'), null, 20000);
  const seen = await A.evaluate(() => seen);
  record('closed with a photo that uploads slowly: the other phone goes to "closed" once and stays there', linked && seen.length === 2 && seen[1] === 'งานเสร็จแล้ว', J(seen));
  hold = 0;

  // several chat photos at once share the signal, so each one gets the time all of them need
  const limits = await A.evaluate(async () => {
    const real = mediaUploadLimitMs, asked = []; window.mediaUploadLimitMs = (b) => { asked.push(Math.round(b)); return real(b); };
    pendingChatImages = [];
    handleChatImage({ target: { files: [await makePhoto(2400, 1800), await makePhoto(2300, 1700), await makePhoto(2200, 1600)], value: '' } });
    for (let i = 0; i < 100 && pendingChatImages.length < 3; i++) await new Promise(r => setTimeout(r, 50));
    const all = pendingChatImages.reduce((n, v) => n + v.length * .75, 0); sendChatMessage(); await new Promise(r => setTimeout(r, 1200)); window.mediaUploadLimitMs = real; return { asked, all: Math.round(all) };
  });
  record('three chat photos sent together: each upload may take the time all three need', limits.asked.length >= 3 && limits.asked.slice(-3).every(b => b >= limits.all * .98), J(limits));

  // accepting a job that has just arrived, and the save fails: the card must go back, or the electrician believes they have it
  await A.evaluate(() => { setJobMode('text'); newJobImages = []; document.getElementById('jobBooth').value = 'F1'; document.getElementById('jobDetails').value = 'ไฟดับ'; isSubmittingJob = false; submitNewJob(); });
  await until(B, () => jobs.some(j => j.booth === 'F1')); await B.waitForTimeout(1500);
  let broken = true;
  await B.context().route(/\/rest\/v1\/jobs/, (route) => broken && route.request().method() === 'PATCH' ? route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"code":"42501","message":"test"}' }) : route.fallback());
  await B.evaluate(() => acceptJob(jobs.find(j => j.booth === 'F1').id));
  const tried = await B.evaluate(() => jobs.find(j => j.booth === 'F1').status);
  const undone = await until(B, () => jobs.find(j => j.booth === 'F1').status === 'รอรับใบงาน' && /รอรับใบงาน/.test(document.querySelector(`#jobsList > [data-job-card="${jobs.find(j => j.booth === 'F1').id}"]`)?.textContent || ''), null, 12000);
  record('accepting fails to save: the card goes back to "waiting" within seconds', tried === 'กำลังทำ' && undone, J([tried, undone]));
  const told = await until(A, () => jobs.find(j => j.booth === 'F1').status === 'รอรับใบงาน', null, 6000);
  record('...and so does the card on Counter\'s screen, so nobody waits for an electrician who has no job', told);
  // the same with no signal at all when the page tries to undo it: as soon as the signal is back, both screens are right again
  broken = false; await B.waitForTimeout(1500);
  await A.evaluate(() => { setJobMode('text'); newJobImages = []; document.getElementById('jobBooth').value = 'F2'; document.getElementById('jobDetails').value = 'ไฟดับ'; isSubmittingJob = false; submitNewJob(); });
  await until(B, () => jobs.some(j => j.booth === 'F2')); await B.waitForTimeout(1500);
  let gone = true;
  await B.context().route(/\/rest\/v1\/jobs/, (route) => gone ? route.abort('internetdisconnected') : route.fallback());
  await B.evaluate(() => { document.getElementById('toastContainer').innerHTML = ''; JOB_ROW_WAIT_MS = 3000; /* 90 s in the page */ acceptJob(jobs.find(j => j.booth === 'F2').id); });
  const said = await until(B, () => /ไม่สำเร็จ/.test(toasts()), null, 40000); await B.waitForTimeout(12000); // longer than the database library keeps trying by itself
  const still = await B.evaluate(() => jobs.find(j => j.booth === 'F2').status);
  gone = false; const waiting = () => jobs.find(j => j.booth === 'F2').status === 'รอรับใบงาน';
  const [mine, theirs] = await Promise.all([until(B, waiting, null, 8000), until(A, waiting, null, 8000)]);
  record('no signal while a failed save is undone: both screens are right again soon after the signal is back', said && still === 'กำลังทำ' && mine && theirs, J([said, still, mine, theirs]));
  broken = false;

  // the file can't be uploaded (weak signal): the photo goes into the database row, and must be made smaller for that
  let refuse = true;
  await A.context().route(/\/storage\/v1\/object\//, (route) => refuse && route.request().method() === 'POST' ? route.fulfill({ status: 503, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"test"}' }) : route.fallback());
  await A.evaluate(async () => { setJobMode('photo'); newJobImages = []; attach([await makePhoto(3900, 2900)]); });
  await until(A, () => newJobImages.length === 1);
  const heavy = await A.evaluate(() => { const n = newJobImages[0].length; document.getElementById('jobBooth').value = 'W5'; isSubmittingJob = false; submitNewJob(); return n; });
  const row = () => [...mock.db.jobs.values()].find(r => r.data.booth === 'W5')?.data.images[0] || '';
  for (let i = 0; i < 100 && !row(); i++) await new Promise(r => setTimeout(r, 100));
  const kept = await A.evaluate(async (src) => src ? readPhoto(src) : null, row());
  record('no upload possible: the row keeps a lighter copy (1280 wide), not the full file', row().startsWith('data:image/jpeg') && kept.w === 1280 && row().length < heavy * .7, J([heavy, row().length, kept]));
  refuse = false;

  // a see-through picture (a cut-out plan or logo) gets a white background, not a black one
  const clear = await A.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 1600; c.height = 900; const g = c.getContext('2d'); g.fillStyle = '#101010'; g.fillRect(700, 400, 200, 100);
    const f = await new Promise(r => c.toBlob(b => r(new File([b], 'plan.png', { type: 'image/png' })), 'image/png'));
    const src = await new Promise(r => compressPhoto(f, r)), i = new Image(); await new Promise(r => { i.onload = r; i.src = src; });
    const d = document.createElement('canvas'); d.width = i.naturalWidth; d.height = i.naturalHeight; const q = d.getContext('2d'); q.drawImage(i, 0, 0); return [q.getImageData(20, 20, 1, 1).data[0], q.getImageData(800, 450, 1, 1).data[0]];
  });
  record('see-through picture: white behind it, so dark lines stay readable', clear[0] > 245 && clear[1] < 40, J(clear));
  const table = await A.evaluate(async () => { openSummaryModal(); await new Promise(r => setTimeout(r, 400)); const l = [...document.querySelectorAll('#summaryModal td img')].map(i => i.loading); closeModal('summaryModal'); return l; });
  record('summary table: photos load only when they scroll into view (they are bigger files now)', table.length > 0 && table.every(x => x === 'lazy'), J(table));

  // ---------- 4) the photo viewer zooms ----------
  await B.evaluate(() => { for (let k = 0; k < 9; k++) { const a = document.querySelector('#persistentAlertModal:not(.hidden) button'); if (a) a.click(); } document.getElementById('toastContainer').innerHTML = ''; });
  // wait until the photo has really stopped moving (the iPhone engine is slow on a server without a graphics card)
  const settle = (page) => page.evaluate(async () => { const i = document.getElementById('lightboxImg'), at = () => { const r = i.getBoundingClientRect(); return [r.left, r.top, r.width].map(Math.round).join(); }; let last = '', same = 0; for (let n = 0; n < 400 && same < 6; n++) { await new Promise(r => setTimeout(r, 40)); const a = at(); same = a === last && !i.getAnimations().length ? same + 1 : 0; last = a; } });
  // the sender's own page still shows its local copy of the photo, so look the picture up by its caption, among the ones on screen
  const openIt = async (page) => {
    const found = await page.evaluate(() => { const j = jobs.find(j => j.booth === 'K7'); const i = [...document.querySelectorAll('img[data-caption]')].find(i => i.dataset.caption.startsWith(j.jobLabel) && i.offsetWidth > 0); if (i) openLightboxFromEl(i); return !!i; });
    if (!found) throw new Error('no picture of the job on screen');
    await until(page, () => { const i = document.getElementById('lightboxImg'); return i.complete && i.naturalWidth > 0; });
    await settle(page);
  };
  const box = (page) => page.evaluate(() => { const r = document.getElementById('lightboxImg').getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), open: !document.getElementById('lightboxModal').classList.contains('hidden') }; });
  const touch = (page, type, pts) => page.evaluate(([type, pts]) => { const el = document.getElementById('lightboxImg'); pts.forEach((p, i) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 11 + (p[2] ?? i), pointerType: 'touch', isPrimary: i === 0, clientX: p[0], clientY: p[1], button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1 }))); }, [type, pts]);
  await openIt(B);
  const z0 = await box(B), mid = [(z0.l + z0.r) / 2, (z0.t + z0.b) / 2];
  await touch(B, 'pointerdown', [[mid[0] - 30, mid[1]], [mid[0] + 30, mid[1]]]);
  for (const k of [45, 65, 90]) await touch(B, 'pointermove', [[mid[0] - k, mid[1]], [mid[0] + k, mid[1]]]);
  await touch(B, 'pointerup', [[mid[0] - 90, mid[1]], [mid[0] + 90, mid[1]]]);
  await B.waitForTimeout(400);
  await settle(B);
  const z1 = await box(B);
  record('viewer: two fingers apart makes the photo bigger, around the fingers', z1.w > z0.w * 2.5 && Math.abs((z1.l + z1.r) / 2 - mid[0]) < 12, J([z0, z1]));
  await touch(B, 'pointerdown', [[180, 300]]);
  for (const x of [220, 300, 340]) await touch(B, 'pointermove', [[x, 300]]);
  await touch(B, 'pointerup', [[340, 300]]);
  await B.waitForTimeout(400);
  await settle(B);
  const z2 = await box(B);
  record('viewer: one finger moves the enlarged photo', z2.l - z1.l > 100 && z2.open, J([z1, z2]));
  await touch(B, 'pointerdown', [[20, 300]]);
  for (const x of [200, 900, 3000]) await touch(B, 'pointermove', [[x, 300]]);
  await touch(B, 'pointerup', [[3000, 300]]);
  await B.waitForTimeout(400);
  await settle(B);
  const z3 = await box(B);
  record('viewer: the photo can\'t be pushed off the screen', z3.l <= 180 && z3.r >= 180 && z3.open, J(z3));
  const save = await B.evaluate(() => { const b = document.querySelector('#lightboxModal button'), r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return b === e || b.contains(e); });
  // the buttons lie on top of the photo then, so they need a background of their own (white words on a white label can't be read)
  const solid = await B.evaluate(() => [...document.querySelectorAll('#lightboxModal a, #lightboxModal button')].map(e => { const c = getComputedStyle(e), n = (v) => (v.match(/[\d.]+/g) || []).map(Number), b = n(c.backgroundColor), t = n(c.color); return { alpha: b.length > 3 ? b[3] : 1, gap: Math.abs((t[0] + t[1] + t[2]) - (b[0] + b[1] + b[2])) / 3 }; }));
  record('viewer: the close button stays on top of an enlarged photo, and both buttons can be read there', save && solid.length === 2 && solid.every(x => x.alpha >= .9 && x.gap > 120), J([save, solid]));
  await B.evaluate(() => closeModal('lightboxModal'));
  await B.waitForTimeout(400);
  await openIt(B);
  const z4 = await box(B);
  record('viewer: opening a photo again starts at normal size', Math.abs(z4.w - z0.w) <= 2, J([z0.w, z4.w]));
  const tapAt = async () => { await touch(B, 'pointerdown', [[mid[0] + 40, mid[1]]]); await touch(B, 'pointerup', [[mid[0] + 40, mid[1]]]); };
  await tapAt(); await B.waitForTimeout(80); await tapAt(); await B.waitForTimeout(500);
  await settle(B);
  const z5 = await box(B);
  await B.waitForTimeout(400);
  await tapAt(); await B.waitForTimeout(80); await tapAt(); await B.waitForTimeout(500);
  await settle(B);
  const z6 = await box(B);
  record('viewer: double tap zooms in, double tap again goes back', z5.w > z0.w * 2 && Math.abs(z6.w - z0.w) <= 2, J([z5.w, z6.w]));
  const lay = await B.evaluate(() => { const s = getComputedStyle(document.getElementById('lightboxImg')); return { ta: s.touchAction, say: /ซูม|ขยาย/.test(document.getElementById('lightboxModal').textContent) }; });
  record('viewer: the browser leaves the fingers to the photo, and the page says it can be enlarged', lay.ta === 'none' && lay.say, J(lay));
  // a phone on its side: the photo and both buttons fit without scrolling (a finger on the photo moves the photo, not the page)
  await B.evaluate(() => closeModal('lightboxModal'));
  await B.setViewportSize({ width: 740, height: 360 });
  await openIt(B);
  const side = await B.evaluate(() => { const m = document.getElementById('lightboxModal'); const b = [...m.querySelectorAll('a,button')].map(e => e.getBoundingClientRect()); setPhotoZoom(4, 0, 0); return { top: Math.round(Math.min(...b.map(r => r.top))), bottom: Math.round(Math.max(...b.map(r => r.bottom))), h: innerHeight, scrolls: m.scrollHeight > m.clientHeight + 1 && getComputedStyle(m).overflowY !== 'hidden' }; });
  record('viewer on a phone turned sideways: both buttons are on screen, and an enlarged photo adds no scrollbars', side.bottom <= side.h && !side.scrolls, J(side));
  // a second zoom step while the double-tap zoom is still moving ends where it would have ended after it
  const steps = await B.evaluate(async () => {
    const run = async (gap) => { setPhotoZoom(1, 0, 0); await new Promise(r => setTimeout(r, 60)); zoomPhotoAt(3, 500, 120, true); await new Promise(r => setTimeout(r, gap)); zoomPhotoAt(4, 300, 200); return [photoZoom.x, photoZoom.y].map(Math.round); };
    return [await run(700), await run(40)];
  });
  record('viewer: zooming again during the double-tap movement does not make the photo jump', Math.abs(steps[0][0] - steps[1][0]) <= 3 && Math.abs(steps[0][1] - steps[1][1]) <= 3, J(steps));
  // turning the phone while the photo is enlarged and pushed aside: the whole photo is back in view
  await B.evaluate(() => { closeModal('lightboxModal'); }); await B.setViewportSize({ width: 360, height: 740 }); await openIt(B);
  await B.evaluate(() => setPhotoZoom(4, -9999, 9999)); await B.setViewportSize({ width: 740, height: 360 }); await B.waitForTimeout(500); await settle(B);
  const turned = await box(B);
  record('viewer: turning the phone while zoomed shows the whole photo again', turned.t >= 0 && turned.b <= 360 && turned.l >= 0 && turned.r <= 740 && turned.w > 100, J(turned));
  await B.setViewportSize({ width: 360, height: 740 });
  // the phone never says that a finger was lifted (a notification, switching apps): the next single finger must still move the photo
  await B.evaluate(() => closeModal('lightboxModal')); await B.waitForTimeout(300); await openIt(B);
  await touch(B, 'pointerdown', [[mid[0], mid[1], 40]]);
  await B.evaluate(() => closeModal('lightboxModal')); await B.waitForTimeout(300); await openIt(B);
  await B.evaluate(([x, y]) => zoomPhotoAt(3, x, y), mid); await settle(B);
  const g0 = await box(B);
  await touch(B, 'pointerdown', [[180, 300, 41]]); for (const x of [200, 230, 260]) await touch(B, 'pointermove', [[x, 300, 41]]); await touch(B, 'pointerup', [[260, 300, 41]]); await settle(B);
  const g1 = await box(B);
  record('viewer: a finger the phone lost track of does not turn the next drag into a zoom', Math.abs(g1.w - g0.w) < 3 && Math.abs(g1.l - g0.l - 80) < 6, J([g0, g1]));
  await B.evaluate(() => closeModal('lightboxModal')); await B.waitForTimeout(300); await openIt(B);
  // a flat photo is a thin strip on an upright phone: fingers land beside it
  await B.evaluate(async () => { closeModal('lightboxModal'); const f = await makePhoto(3600, 700); openLightbox(URL.createObjectURL(f), 'แถบ'); }); await B.waitForTimeout(600); await settle(B);
  const fl = await box(B), fy = fl.b + 60;
  const beside = (type, pts) => B.evaluate(([type, pts]) => pts.forEach((p, i) => { const el = window.__held?.[i] || document.elementFromPoint(p[0], p[1]); (window.__held ||= [])[i] = el; el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 31 + i, pointerType: 'touch', isPrimary: i === 0, clientX: p[0], clientY: p[1], button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1 })); if (type === 'pointerup') window.__held = null; }), [type, pts]);
  await beside('pointerdown', [[150, fy], [210, fy]]); for (const k of [50, 80, 110]) await beside('pointermove', [[180 - k, fy], [180 + k, fy]]); await beside('pointerup', [[70, fy], [290, fy]]);
  await B.waitForTimeout(300); await settle(B);
  const fl2 = await box(B), free = await B.evaluate(() => getComputedStyle(document.getElementById('lightboxModal')).touchAction);
  record('viewer: two fingers beside a thin photo enlarge it too', fl2.open && fl2.w > fl.w * 2 && free === 'none', J([fl, fl2, free]));
  await B.evaluate(() => closeModal('lightboxModal'));
  await A.evaluate(() => { if (isDeskLayout()) openDeskJob(jobs.find(j => j.booth === "K7").id); }); await openIt(A);
  const p0 = await box(A);
  await A.mouse.move((p0.l + p0.r) / 2, (p0.t + p0.b) / 2);
  for (let i = 0; i < 6; i++) await A.mouse.wheel(0, -240);
  await A.waitForTimeout(500);
  await settle(A);
  const p1 = await box(A);
  record('viewer on a computer: the mouse wheel enlarges the photo', p1.w > p0.w * 1.5 && p1.open, J([p0.w, p1.w]));
  await A.mouse.down(); await A.mouse.move(p0.l + 60, p0.t + 40, { steps: 5 }); await A.mouse.up(); await A.waitForTimeout(300);
  await settle(A);
  const p2 = await box(A);
  record('viewer on a computer: dragging moves it and does not close the viewer', p2.open && (Math.abs(p2.l - p1.l) > 20 || Math.abs(p2.t - p1.t) > 20), J([p1, p2]));
  const hints = await Promise.all([A, B].map(p => p.evaluate(() => { document.getElementById('lightboxModal').classList.remove('hidden'); return document.querySelector('#lightboxModal .lb-hint').innerText.trim(); })));
  record('viewer: the hint speaks of the mouse on a computer and of fingers on a phone', /เมาส์/.test(hints[0]) && !/นิ้ว/.test(hints[0]) && /นิ้ว/.test(hints[1]) && !/เมาส์/.test(hints[1]), J(hints));
  await A.evaluate(() => closeModal('lightboxModal')); await A.waitForTimeout(300); await openIt(A);
  const wasOpen = (await box(A)).open;
  await A.mouse.click(6, 450); await A.waitForTimeout(400);
  record('viewer: a click beside the photo still closes it', wasOpen && !(await box(A)).open);

  // ---------- 5) profile pictures stay small ----------
  const av = await A.evaluate(async () => { const f = await makePhoto(3000, 3000); return new Promise(r => compressImage(f, 180, 0.8, async (b) => r(await readPhoto(b)))); });
  record('profile pictures stay 180 px (they are shown tiny)', av.w === 180, J(av));

  record('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  const ok = results.filter(r => r.ok).length;
  console.log(`\n${ok}/${results.length} passed`);
  process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
