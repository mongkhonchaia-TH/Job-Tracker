// Report for PDF / printing: opens inside the app (no new window, which on an installed iPhone app had no way back),
// shows each job's photos as pictures, closes with a button, and still works in "print PDF then reset".
// Also checks the decorative motion effects never break the list (cards, counts, removal, tab bar).
// In-memory Supabase only.
const { chromium, devices } = require('playwright');
const path = require('path');
const { createMock } = require('./mock');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');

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
  await page.locator('button.jt-go').first().evaluate(el => el.click());
  await page.waitForSelector('#appScreen:not(.hidden)');
  // count print requests instead of opening the print dialog
  await page.evaluate(() => { window.__prints = 0; window.print = () => { window.__prints++; }; });
  // catch the file handed to the share menu (the phone's "save to Files / send to LINE")
  await page.evaluate(() => {
    window.__shared = [];
    navigator.canShare = (d) => !!(d && d.files && d.files.length);
    navigator.share = (d) => new Promise((resolve) => {
      const f = d.files[0];
      const r = new FileReader();
      r.onload = () => { window.__shared.push({ name: f.name, type: f.type, size: f.size, b64: String(r.result).split(',')[1] }); resolve(); };
      r.readAsDataURL(f);
    });
  });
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

// check a PDF file: real PDF, page count, and (optionally) that the photo colours are drawn in it
function inspectPdf(buf, tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jtpdf-'));
  const file = path.join(dir, tag + '.pdf');
  fs.writeFileSync(file, buf);
  if (process.env.SHOT_DIR) fs.copyFileSync(file, path.join(process.env.SHOT_DIR, tag + '.pdf'));
  const info = execFileSync('pdfinfo', [file]).toString();
  const pages = Number((info.match(/Pages:\s+(\d+)/) || [])[1] || 0);
  const size = (info.match(/Page size:\s+([\d.]+) x ([\d.]+)/) || []).slice(1).map(Number);
  // pictures inside the file: one full-page picture per page, then the job photos at their own size
  const images = execFileSync('pdfimages', ['-list', file]).toString().split('\n').slice(2).filter(l => l.trim())
    .map(l => l.trim().split(/\s+/)).map(c => ({ page: Number(c[0]), w: Number(c[3]), h: Number(c[4]), color: c[5], enc: c[8] }));
  const isPage = (im) => im.w >= 1684 && Math.abs(im.w / im.h - 842 / 595) < 0.01;
  const photos = images.filter(im => !isPage(im)).map(({ page, w, h }) => ({ page, w, h }));
  const pageImages = images.filter(isPage);
  execFileSync('pdftoppm', ['-r', '40', file, path.join(dir, 'p')]);
  const colours = { red: 0, blue: 0, green: 0, dark: 0 };
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.ppm'))) {
    const b = fs.readFileSync(path.join(dir, f));
    // P6 header: magic, width, height, max, then RGB bytes
    let i = 0, fields = 0;
    while (fields < 4) { while (/\s/.test(String.fromCharCode(b[i]))) i++; while (!/\s/.test(String.fromCharCode(b[i]))) i++; fields++; }
    i++;
    for (; i + 2 < b.length; i += 3) {
      const [r, g, bl] = [b[i], b[i + 1], b[i + 2]];
      if (r > 150 && g < 90 && bl < 90) colours.red++;
      else if (bl > 120 && r < 80 && g > 80 && g < 150) colours.blue++;
      else if (g > 100 && r < 70 && bl < 110) colours.green++;
      else if (r < 60 && g < 60 && bl < 60) colours.dark++;
    }
  }
  fs.rmSync(dir, { recursive: true, force: true });
  return { head: buf.slice(0, 5).toString(), pages, size, colours, photos, pageImages };
}

async function takeShared(page) {
  const got = await until(page, () => window.__shared.length > 0, null, 8000);
  if (!got) return null;
  const f = await page.evaluate(() => window.__shared.shift());
  return { ...f, buf: Buffer.from(f.b64, 'base64') };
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
  record('computer: print page still opens by itself once', await until(E.page, () => window.__prints === 1, null, 5000));
  record('computer: PDF file gets ready', await until(E.page, () => document.getElementById('printReportStatus').textContent === 'พร้อมบันทึก', null, 15000),
    await E.page.evaluate(() => document.getElementById('printReportStatus').textContent));
  const [dl] = await Promise.all([E.page.waitForEvent('download', { timeout: 8000 }).catch(() => null), E.page.click('#printReportSaveBtn')]);
  const dlPath = dl && await dl.path().catch(() => null);
  const dlInfo = dlPath ? inspectPdf(fs.readFileSync(dlPath), 'report-pc') : null;
  record('computer: "บันทึก PDF" downloads a real PDF file with the photos', !!dlInfo && /^job-report-\d{4}-\d\d-\d\d-\d{4}\.pdf$/.test(dl.suggestedFilename())
    && dlInfo.head === '%PDF-' && dlInfo.pages === 1 && dlInfo.colours.red > 20 && dlInfo.colours.blue > 20 && dlInfo.colours.green > 20,
    JSON.stringify({ name: dl && dl.suggestedFilename(), ...dlInfo }));
  record('computer: the 3 photos are inside the PDF at their own size (not shrunk into the page)', !!dlInfo && dlInfo.photos.length === 3 && dlInfo.photos.every(p => p.w === 320 && p.h === 240),
    JSON.stringify(dlInfo && dlInfo.photos));
  record('computer: page text is drawn at 5x (360 dpi) and stored without JPEG blur, so it stays sharp when zoomed',
    !!dlInfo && dlInfo.pageImages.length === 1 && dlInfo.pageImages.every(im => im.w === 4210 && im.h === 2975 && im.color === 'gray' && im.enc === 'image'),
    JSON.stringify(dlInfo && dlInfo.pageImages));
  record('computer: download did not use the share menu', await E.page.evaluate(() => window.__shared.length === 0));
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
  // iPhone: printing from the installed app does nothing, so the page makes a PDF file instead
  record('iPhone: PDF file gets ready (status says ready)', await until(C.page, () => document.getElementById('printReportStatus').textContent === 'พร้อมบันทึก', null, 15000),
    await C.page.evaluate(() => document.getElementById('printReportStatus').textContent));
  await C.page.waitForTimeout(200);
  record('iPhone: does not call print by itself', await C.page.evaluate(() => window.__prints === 0));
  const saveBox = await C.page.evaluate(() => {
    const b = document.getElementById('printReportSaveBtn').getBoundingClientRect();
    const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return { ok: b.left >= 0 && b.right <= innerWidth && b.height >= 44 && !!hit && !!hit.closest('#printReportSaveBtn'), w: [b.left, b.right, innerWidth] };
  });
  record('iPhone: "บันทึก PDF" button is on screen and tappable', saveBox.ok, JSON.stringify(saveBox));
  await C.page.click('#printReportSaveBtn');
  const shared = await takeShared(C.page);
  const sharedInfo = shared && inspectPdf(shared.buf, 'report-iphone');
  record('iPhone: tapping "บันทึก PDF" opens the share menu with a PDF file', !!shared && shared.type === 'application/pdf'
    && /^job-report-\d{4}-\d\d-\d\d-\d{4}\.pdf$/.test(shared.name) && shared.size === shared.buf.length,
    shared ? JSON.stringify({ name: shared.name, type: shared.type, size: shared.size }) : 'nothing shared');
  record('iPhone: the PDF opens, is A4 landscape and has the 3 photos drawn in it', !!sharedInfo && sharedInfo.head === '%PDF-' && sharedInfo.pages === 1
    && sharedInfo.size[0] === 842 && sharedInfo.size[1] === 595 && sharedInfo.colours.red > 20 && sharedInfo.colours.blue > 20 && sharedInfo.colours.green > 20 && sharedInfo.colours.dark > 50,
    JSON.stringify(sharedInfo));
  record('iPhone: the report stays open after sharing (can still close it)', await C.page.evaluate(() => !!document.getElementById('printReportCloseBtn')));
  // cancelling the share menu is not an error and does not download
  await C.page.evaluate(() => { window.__origShare = navigator.share; navigator.share = () => Promise.reject(new DOMException('cancel', 'AbortError')); });
  await C.page.click('#printReportSaveBtn');
  await C.page.waitForTimeout(300);
  record('iPhone: cancelling the share menu is quiet', C.errors.length === 0 && await C.page.evaluate(() => !!document.getElementById('printReport')));
  await C.page.evaluate(() => { navigator.share = window.__origShare; });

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
  record('reset report: PDF file still gets ready after the data is cleared', await until(C.page, () => document.getElementById('printReportStatus').textContent === 'พร้อมบันทึก', null, 15000));
  await C.page.click('#printReportSaveBtn');
  const resetShared = await takeShared(C.page);
  const resetInfo = resetShared && inspectPdf(resetShared.buf, 'report-reset');
  record('reset report: shared PDF still has the 3 photos', !!resetInfo && resetInfo.pages === 1 && resetInfo.colours.red > 20 && resetInfo.colours.blue > 20 && resetInfo.colours.green > 20,
    JSON.stringify(resetInfo));
  await C.page.click('#printReportCloseBtn');
  record('reset report closes with the button', await until(C.page, () => !document.getElementById('printReport')));

  // a missing photo does not block the report
  await C.page.evaluate(() => {
    jobs = [{ id: 'job_x', jobLabel: 'ใบงานรูปหาย', jobMode: 'photo', booth: 'Q1', category: 'งานทั่วไป', details: '(ส่งใบงานด้วยรูปภาพ)', status: 'รอรับใบงาน', createdBy: 'แอน', createdAt: Date.now(), images: ['https://jt.local/storage/v1/object/public/job-media/media/missing.jpg'], closeImages: [], notes: [] }];
    window.__prints = 0;
    window.__rp = exportJobsPDF();
  });
  record('report with a missing photo still finishes and makes the PDF', await until(C.page, () => document.getElementById('printReportStatus').textContent === 'พร้อมบันทึก', null, 17000),
    await C.page.evaluate(() => document.getElementById('printReportStatus').textContent));
  await C.page.evaluate(() => closePrintReport());

  // many jobs: the PDF goes onto several pages
  await C.page.evaluate(() => {
    jobs = Array.from({ length: 60 }, (_, i) => ({ id: 'job_m' + i, jobLabel: 'ใบงาน ' + (i + 1), jobMode: 'text', booth: 'B' + i, category: 'งานทั่วไป',
      details: 'ติดตั้งปลั๊กไฟเพิ่มสามจุดบริเวณหลังบูธและตรวจสอบเบรกเกอร์ที่ตู้ควบคุมหลัก '.repeat(1 + (i % 3)), status: i % 4 ? 'งานเสร็จแล้ว' : 'ยกเลิกใบงาน',
      cancelReason: 'ลูกค้ายกเลิก', closeNote: 'เรียบร้อย', createdBy: 'แอน', acceptedBy: 'ก๊อฟ', createdAt: Date.now(), images: [], closeImages: [], notes: [] }));
    exportJobsPDF();
  });
  await until(C.page, () => document.getElementById('printReportStatus').textContent === 'พร้อมบันทึก', null, 15000);
  await C.page.click('#printReportSaveBtn');
  const many = await takeShared(C.page);
  const manyInfo = many && inspectPdf(many.buf, 'report-many');
  record('60 jobs: PDF has several pages', !!manyInfo && manyInfo.pages >= 3, JSON.stringify(manyInfo && { pages: manyInfo.pages, size: many.size }));
  record('60 jobs: every page sharp, file stays small enough to send (under 5 MB)', !!manyInfo && manyInfo.pageImages.length === manyInfo.pages
    && manyInfo.pageImages.every(im => im.w === 4210) && many.size < 5 * 1024 * 1024, JSON.stringify(manyInfo && { pages: manyInfo.pages, mb: +(many.size / 1048576).toFixed(2) }));
  await C.page.evaluate(() => closePrintReport());

  // one job taller than a page (very long text + 8 photos): cut at the page edge, at most 6 photos drawn
  await C.page.evaluate(([a, b]) => {
    jobs = [{ id: 'job_tall', jobLabel: 'ใบงานยาว', jobMode: 'photo', booth: 'T1', category: 'งานทั่วไป', details: 'รายละเอียดยาวมาก '.repeat(400),
      status: 'รอรับใบงาน', createdBy: 'แอน', createdAt: Date.now(), images: [a, b, a, b, a, b, a, b], closeImages: [], notes: [] }];
    exportJobsPDF();
  }, [img1, img2]);
  await until(C.page, () => document.getElementById('printReportStatus').textContent === 'พร้อมบันทึก', null, 15000);
  await C.page.click('#printReportSaveBtn');
  const tall = await takeShared(C.page);
  const tallInfo = tall && inspectPdf(tall.buf, 'report-tall');
  record('a job taller than a page still makes a 1-page PDF', !!tallInfo && tallInfo.pages === 1, JSON.stringify(tallInfo));
  record('a job with 8 photos: at most 6 photos in the PDF', !!tallInfo && tallInfo.photos.length === 6, JSON.stringify(tallInfo && tallInfo.photos.length));
  await C.page.evaluate(() => closePrintReport());

  // a sharp phone photo (1280 x 960 with fine detail): kept at full size in the PDF, so zooming in stays sharp
  const big = await C.page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 1280; c.height = 960;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1280, 960);
    g.fillStyle = '#c0392b'; for (let x = 0; x < 1280; x += 8) g.fillRect(x, 0, 2, 960);
    g.fillStyle = '#111'; g.font = '14px sans-serif'; for (let y = 20; y < 960; y += 24) g.fillText('ทดสอบความคมชัด 0123456789 ' + y, 10, y);
    return c.toDataURL('image/jpeg', 0.92);
  });
  await C.page.evaluate((a) => {
    jobs = [{ id: 'job_sharp', jobLabel: 'ใบงานรูปคม', jobMode: 'photo', booth: 'S1', category: 'งานทั่วไป', details: '(ส่งใบงานด้วยรูปภาพ)',
      status: 'รอรับใบงาน', createdBy: 'แอน', createdAt: Date.now(), images: [a], closeImages: [], notes: [] }];
    exportJobsPDF();
  }, big);
  await until(C.page, () => document.getElementById('printReportStatus').textContent === 'พร้อมบันทึก', null, 15000);
  await C.page.click('#printReportSaveBtn');
  const sharp = await takeShared(C.page);
  const sharpInfo = sharp && inspectPdf(sharp.buf, 'report-sharp');
  record('sharp photo: kept at its full 1280 x 960 in the PDF', !!sharpInfo && sharpInfo.photos.length === 1 && sharpInfo.photos[0].w === 1280 && sharpInfo.photos[0].h === 960,
    JSON.stringify(sharpInfo && { photos: sharpInfo.photos, size: sharp.size }));
  if (sharp && process.env.SHOT_DIR) {
    // zoomed view of the photo (as when zooming in on a phone): 600 dpi crop around the photo
    const f = path.join(process.env.SHOT_DIR, 'report-sharp.pdf');
    execFileSync('pdftoppm', ['-r', '600', '-png', '-x', '1300', '-y', '850', '-W', '1100', '-H', '700', '-singlefile', f, path.join(process.env.SHOT_DIR, 'report-sharp-zoom')]);
    // zoomed view of the title and table text
    execFileSync('pdftoppm', ['-r', '600', '-png', '-x', '150', '-y', '150', '-W', '1400', '-H', '800', '-singlefile', f, path.join(process.env.SHOT_DIR, 'report-text-zoom')]);
  }
  await C.page.evaluate(() => { closePrintReport(); jobs = []; });

  // closed job: the closing note and closing photos go into the report (note column); the job's chat text/photo do not
  const closeA = await makeImage(C.page, '#f1c40f', 'CLOSE');
  const closeB = await makeImage(C.page, '#8e44ad', 'CLOSE');
  const chatImg = await makeImage(C.page, '#e67e22', 'CHAT');
  await C.page.evaluate(([a, ca, cb, chat]) => {
    jobs = [{ id: 'job_closed', jobLabel: 'ใบงานปิดแล้ว', jobMode: 'photo', booth: 'K9', category: 'งานทั่วไป', details: '(ส่งใบงานด้วยรูปภาพ)',
      status: 'งานเสร็จแล้ว', createdBy: 'แอน', acceptedBy: 'ก๊อฟ', completedBy: 'ก๊อฟ', completedAt: new Date(2026, 11, 11, 10, 30).getTime(), closeNote: 'เปลี่ยนปลั๊กใหม่เรียบร้อย', createdAt: Date.now(),
      images: [a], closeImages: [ca, cb], notes: [{ sender: 'ก๊อฟ', role: 'Electrical', time: '10:00', text: 'ข้อความแชทในใบงาน', image: chat }] },
    { id: 'job_open_ci', jobLabel: 'ใบงานยังไม่ปิด', jobMode: 'text', booth: 'K8', category: 'งานทั่วไป', details: 'ยังทำอยู่',
      status: 'กำลังทำ', createdBy: 'แอน', acceptedBy: 'ก๊อฟ', createdAt: Date.now(), images: [], closeImages: [cb], notes: [] }];
    exportJobsPDF();
  }, [img1, closeA, closeB, chatImg]);
  await until(C.page, () => document.getElementById('printReportStatus').textContent === 'พร้อมบันทึก', null, 15000);
  const closedHtml = await C.page.evaluate((chat) => {
    const tr = document.querySelectorAll('#printReport tbody tr');
    const noteCell = tr[0].querySelectorAll('td')[7];
    return {
      note: /เปลี่ยนปลั๊กใหม่เรียบร้อย/.test(noteCell.textContent),
      closeImgs: noteCell.querySelectorAll('img.jt-rp-img[data-col="note"]').length,
      jobImgs: tr[0].querySelectorAll('td')[3].querySelectorAll('img.jt-rp-img').length,
      openRowImgs: tr[1].querySelectorAll('img').length,
      status: tr[0].querySelectorAll('td')[6].innerText.split('\n').map(x => x.trim()),
      openStatus: tr[1].querySelectorAll('td')[6].innerText.trim(),
      head: document.querySelectorAll('#printReport thead th')[6].textContent,
      noChatText: !/ข้อความแชทในใบงาน/.test(document.getElementById('printReport').textContent),
      noChatImg: ![...document.querySelectorAll('#printReport img')].some(i => i.getAttribute('src') === safeMediaSrc(chat))
    };
  }, chatImg);
  record('report of a closed job: closing note + 2 closing photos in the note column, job photo stays in details',
    closedHtml.note && closedHtml.closeImgs === 2 && closedHtml.jobImgs === 1 && closedHtml.openRowImgs === 0, JSON.stringify(closedHtml));
  record('report of a closed job: closer name and close date/time under the status',
    JSON.stringify(closedHtml.status) === JSON.stringify(['งานเสร็จแล้ว', 'ปิดโดย: ก๊อฟ', '11 ธ.ค. 69', 'เวลา 10:30 น.']) && closedHtml.openStatus === 'กำลังทำ'
    && closedHtml.head === 'สถานะ', JSON.stringify({ s: closedHtml.status, o: closedHtml.openStatus, h: closedHtml.head }));
  record('report leaves out the job chat (its text and photo)', closedHtml.noChatText && closedHtml.noChatImg, JSON.stringify(closedHtml));
  await C.page.click('#printReportSaveBtn');
  const closedPdf = await takeShared(C.page);
  const closedInfo = closedPdf && inspectPdf(closedPdf.buf, 'report-closed');
  record('PDF of a closed job has the job photo + the 2 closing photos (3 photos, full size), not the chat photo',
    !!closedInfo && closedInfo.pages === 1 && closedInfo.photos.length === 3 && closedInfo.photos.every(p => p.w === 320 && p.h === 240),
    JSON.stringify(closedInfo && { photos: closedInfo.photos, pages: closedInfo.pages }));
  await C.page.evaluate(() => { closePrintReport(); jobs = []; });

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
  // the spark flies to the card (about 0.5 s), then the stripe fills with the new colour (0.65 s); before the spark lands
  // the card still shows the old colour. A busy computer can finish late, so wait for the final state (up to 6 s)
  await until(P.page, (id) => {
    const el = document.querySelector(`#jobsList > [data-job-card="${id}"]`);
    const rail = el && el.querySelector('[data-rail]');
    return rail && rail.children.length === 0 && rail.style.background === 'var(--tint)' && !el.querySelector('.jt-st-swap');
  }, ids[0], 6000);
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
  // caught the moment the copy appears: on a slow machine it can be gone again before the next look
  await P.page.evaluate((id) => {
    window.__ghost = null;
    const list = document.getElementById('jobsList'), seen = new MutationObserver(() => {
      const g = list.querySelector(':scope > [data-leaving]');
      if (!g || window.__ghost || list.querySelector(`:scope > [data-job-card="${id}"]`)) return;
      window.__ghost = { ghost: true, ghostIds: g.querySelectorAll('[id]').length, ghostCard: g.hasAttribute('data-job-card'), noteIds: document.querySelectorAll(`[id="noteInput_${id}"]`).length, hidden: g.getAttribute('aria-hidden') };
    });
    seen.observe(list, { childList: true });
    acceptJob(id);
  }, leaveId);
  await until(P.page, () => window.__ghost);
  const ghostInfo = await P.page.evaluate(() => window.__ghost);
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
  await until(P.page, () => document.getElementById('newJobPill').getAnimations().every(a => a.playState === 'finished'), null, 8000); // let the pill finish sliding in (slow machines need longer)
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
    // normally gone after about 0.7 s; a busy computer may need longer
    for (let i = 0; i < 50 && b.querySelector('.jt-ripple-host'); i++) await new Promise(res => setTimeout(res, 100));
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
