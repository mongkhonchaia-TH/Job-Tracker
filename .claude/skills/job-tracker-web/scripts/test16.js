// Event plan. Part A: the head sets up the plan (PIN, PDF or picture, reading, review, save) and other devices get it.
// Part B: every device shows the plan zoomed on the job's booth with its main pit and nearest
// pit, a full-plan popup, a booth hint in the new-job form; a new plan reaches other devices; reset removes it.
// In-memory Supabase only (no real data touched).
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
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();

// ---------- Part A: plan setup ----------
// A drawn plan, 800 x 600 CSS px: pits on lines A–C (x 150, 400, 650) and rows 1–4 from the bottom (y 520, 380, 240, 100),
// each pit 4 orange dots (sub-pit 1 left-bottom, 2 left-top, 3 right-bottom, 4 right-top), walls, booth names,
// used pits ringed in blue with a cable into their booth. Expected mains: HB1 3A3, HB2 3B3, HA1 2A3, HA2 2B3, HC1 none.
const PLAN_SVG = (() => {
  const dots = [];
  for (const x of [150, 400, 650]) for (const y of [520, 380, 240, 100]) {
    for (const [dx, dy] of [[-6, 5], [-6, -5], [6, 5], [6, -5]]) dots.push(`<circle cx="${x + dx}" cy="${y + dy}" r="1.6" fill="#FF6A00"/>`);
  }
  const box = (x0, y0, x1, y1, name) => `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="none" stroke="#000" stroke-width="1"/>` +
    `<text x="${x0 + 10}" y="${y0 + 18}" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="8" fill="#000">${name}</text>`;
  const ring = (x, y, path) => `<circle cx="${x}" cy="${y}" r="2.7" fill="none" stroke="#0000FF" stroke-width="0.8"/>` +
    `<polyline points="${path}" fill="none" stroke="#0000FF" stroke-width="0.8"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600"><rect width="800" height="600" fill="#fff"/>` +
    box(170, 270, 270, 350, 'HB1') + box(420, 270, 520, 350, 'HB2') + box(170, 410, 270, 490, 'HA1') + box(420, 410, 520, 490, 'HA2') +
    box(670, 130, 770, 210, 'HC1') + `<rect x="420" y="130" width="100" height="80" fill="none" stroke="#000" stroke-width="1"/>` +
    dots.join('') +
    ring(156, 245, '158.7,245 240,245 240,320') + ring(406, 245, '408.7,245 490,245 490,320') +
    ring(156, 385, '158.7,385 240,385 240,460') + ring(406, 385, '408.7,385 490,385 490,460') + '</svg>';
})();

async function partA(browser, errors) {
  const fs = require('fs');
  const os = require('os');
  const mock = createMock({ indexPath });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-plan-'));
  const maker = await browser.newPage({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 4 });
  await maker.setContent(`<!doctype html><html><head><style>@page{size:800px 600px;margin:0}html,body{margin:0}</style></head><body>${PLAN_SVG}</body></html>`);
  const pdfPath = path.join(tmp, 'plan.pdf');
  const pngPath = path.join(tmp, 'plan.png');
  await maker.pdf({ path: pdfPath, width: '800px', height: '600px', printBackground: true, pageRanges: '1' });
  await maker.screenshot({ path: pngPath });
  await maker.close();

  const now = Date.now();
  [['a1', 'HB1'], ['a2', 'HA22'], ['a3', 'HD5'], ['a4', 'HC1'], ['a5', 'HB2']].forEach(([id, booth], i) => {
    const createdAt = now - (30 - i) * 60000;
    mock.db.jobs.set(id, { id, data: { seqNumber: i + 1, jobLabel: `ใบงานพิมพ์ครั้งที่ ${i + 1}`, jobMode: 'text', booth, category: 'งานทั่วไป',
      details: `${booth} ไฟดับ`, scheduledDate: '', scheduledTime: '', status: 'รอรับใบงาน', createdBy: 'แอน', createdByRole: 'กลุ่ม Counter',
      createdAt, updatedAt: createdAt, images: [], closeImages: [], notes: [], followUpCount: 0 }, created_at: new Date(createdAt).toISOString() });
  });
  async function open(name, role) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await mock.attach(ctx, name);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    page.on('dialog', d => d.accept());
    await page.goto(mock.APP_ORIGIN + '/');
    await page.fill('#loginName', role === 'Electrical' ? 'ก๊อฟ' : 'แอน');
    await page.selectOption('#loginRole', role);
    await page.locator('button.jt-go').first().evaluate(el => el.click());
    await page.waitForSelector('#appScreen:not(.hidden)');
    await until(page, () => document.querySelectorAll('#jobsList [data-job-card]').length >= 5);
    return { page, ctx };
  }
  const { page: A, ctx: ctxA } = await open('PA', 'กลุ่ม Counter');
  const { page: B } = await open('PB', 'Electrical');
  const visible = (page, id) => page.evaluate(id => { const m = document.getElementById(id); return !!m && !m.classList.contains('hidden'); }, id);

  // 1) settings item and PIN
  await A.evaluate(() => openSettingsModal());
  const item = await A.evaluate(() => (document.getElementById('planSetupBtn')?.closest('div')?.textContent || '').replace(/\s+/g, ' '));
  record('A: settings has "7. แปลนงาน (หัวหน้า / เจ้าของ)"', item.includes('7. แปลนงาน (หัวหน้า / เจ้าของ)'), item);
  await A.click('#planSetupBtn');
  record('A: แปลนงาน asks for the PIN first', await until(A, () => !document.getElementById('planPinModal').classList.contains('hidden')) && !(await visible(A, 'planSetupModal')));
  await ctxA.route(/rest\/v1\/rpc\/check_admin_pin/, r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '"locked"' }), { times: 1 });
  await A.fill('#planPinInput', '9999');
  await A.click('#planPinGo');
  record('A: locked PIN shows the 10-minute lock message', await until(A, () => /ล็อก/.test(document.getElementById('planPinMsg').textContent)), await A.evaluate(() => document.getElementById('planPinMsg').textContent));
  await A.fill('#planPinInput', '1111');
  await A.click('#planPinGo');
  record('A: wrong PIN is refused', await until(A, () => /รหัสไม่ถูกต้อง/.test(document.getElementById('planPinMsg').textContent)) && !(await visible(A, 'planSetupModal')), await A.evaluate(() => document.getElementById('planPinMsg').textContent));
  record('A: the PIN is not kept in the page', await A.evaluate(() => !document.documentElement.outerHTML.includes('9999')));
  await A.fill('#planPinInput', '9999');
  await A.click('#planPinGo');
  record('A: right PIN opens the setup', await until(A, () => !document.getElementById('planSetupModal').classList.contains('hidden') && document.getElementById('planPinModal').classList.contains('hidden')));

  // 2) PDF → reading → review
  await A.setInputFiles('#planFileInput', pdfPath);
  await A.fill('#planNameInput', 'Test Hall');
  await A.click('#planAnalyzeBtn');
  const read = await until(A, () => document.querySelectorAll('#planBoothList [data-plan-row]').length >= 4, undefined, 180000);
  const rows = () => A.evaluate(() => [...document.querySelectorAll('#planBoothList [data-plan-row]')].map(r => ({
    n: r.querySelector('[data-pr-name]').value, m: (r.querySelector('[data-pr-main]').getAttribute('data-main') || '') })));
  let rs = await rows();
  const byName = (list) => Object.fromEntries(list.map(r => [r.n, r.m]));
  // OCR is not perfect (HA1 may read as "HA1l"; the person adds a missed booth in the review): the other four must be right
  const got = byName(rs);
  const fourOk = got.HB1 === '3A3' && got.HB2 === '3B3' && got.HA2 === '2B3' && got.HC1 === '';
  const extraOk = Object.keys(got).every(k => ['HB1', 'HB2', 'HA2', 'HC1'].includes(k) || (k === 'HA1' && got.HA1 === '2A3'));
  record('A: PDF read: booths with their main pits (HB1 3A3, HB2 3B3, HA2 2B3, HC1 none)', read && fourOk && extraOk, JSON.stringify(rs));
  const counts = await A.evaluate(() => document.getElementById('planCounts').textContent.replace(/\s+/g, ' '));
  record('A: counts line: 48 pits, 4 used, booths, lines A–C, rows 1–4', /หลุม 48 จุด/.test(counts) && /หลุมที่ใช้ 4/.test(counts) && new RegExp('บูธ ' + rs.length).test(counts) && /แนว A–C/.test(counts) && /แถว 1–4/.test(counts), counts);

  // first letter / row rename the pits
  await A.fill('#planFirstLetter', 'D');
  await A.dispatchEvent('#planFirstLetter', 'input');
  rs = await rows();
  record('A: first letter D renames pits (HB1 → 3D3)', byName(rs).HB1 === '3D3', JSON.stringify(rs));
  await A.fill('#planFirstLetter', 'A');
  await A.dispatchEvent('#planFirstLetter', 'input');

  // edits: rename, delete, add by dragging, change main pits by tapping a dot
  const rowIndex = async (n) => (await rows()).findIndex(r => r.n === n);
  const rowEl = (i) => A.locator('#planBoothList [data-plan-row]').nth(i);
  const toScreen = (x, y) => A.evaluate(([x, y]) => {
    const k = planReview.w / 800; const r = document.getElementById('planReviewStage').getBoundingClientRect();
    return [r.left + planReviewView.x + x * k * planReviewView.s, r.top + planReviewView.y + y * k * planReviewView.s];
  }, [x, y]);
  await rowEl(await rowIndex('HA2')).locator('[data-pr-name]').fill('HA22');
  await rowEl(await rowIndex('HC1')).locator('[data-pr-del]').click();
  await A.click('#planAddBoothBtn');
  let [sx, sy] = await toScreen(424, 134); let [ex, ey] = await toScreen(516, 206);
  await A.mouse.move(sx, sy); await A.mouse.down(); await A.mouse.move(ex, ey, { steps: 6 }); await A.mouse.up();
  rs = await rows();
  const before = Object.keys(got).length;
  record('A: dragging a box adds a booth row', rs.length === before && rs[rs.length - 1].n === '', JSON.stringify(rs));
  await rowEl(rs.length - 1).locator('[data-pr-name]').fill('HD5');
  await rowEl(rs.length - 1).locator('[data-pr-main]').click();
  [sx, sy] = await toScreen(644, 105);
  await A.mouse.click(sx, sy);
  await rowEl(await rowIndex('HB2')).locator('[data-pr-main]').click();
  [sx, sy] = await toScreen(406, 235);
  await A.mouse.click(sx, sy);
  rs = await rows();
  const ed = byName(rs);
  record('A: edits shown in the list', ed.HB1 === '3A3' && ed.HB2 === '3B4' && ed.HA22 === '2B3' && ed.HD5 === '4C1' && !('HC1' in ed) && !('HA2' in ed), JSON.stringify(rs));

  // 3) save
  await A.click('#planSaveBtn');
  const saved = await until(A, () => document.getElementById('planSetupModal').classList.contains('hidden'), undefined, 30000);
  const rowsDb = [...mock.db.event_plans.values()];
  const plan = rowsDb[0] && rowsDb[0].data;
  record('A: saved: one event_plans row named Test Hall', saved && rowsDb.length === 1 && plan.name === 'Test Hall', JSON.stringify(rowsDb.map(r => [r.id, r.data && r.data.name])));
  const pb = plan ? Object.fromEntries(plan.booths.map(b => [b.n, b.m || ''])) : {};
  record('A: saved booths carry the edits', JSON.stringify(Object.keys(pb).filter(k => k !== 'HA1').sort()) === JSON.stringify(['HA22', 'HB1', 'HB2', 'HD5']) && pb.HB2 === '3B4' && pb.HD5 === '4C1' && pb.HB1 === '3A3', JSON.stringify(pb));
  const imgKey = plan && plan.image && plan.image.path;
  record('A: plan picture stored as plans/<id>.png', /^plans\/plan_[a-z0-9_]+\.png$/.test(imgKey || '') && mock.storage.has(imgKey) && plan.image.w * plan.image.h <= 12e6 && plan.image.w > 3000, JSON.stringify(plan && plan.image));
  record('A: saved booth has box, main ring point and nearest pit', plan && plan.booths.every(b => Array.isArray(b.b) && b.b.length === 4 && typeof b.near === 'string') && Array.isArray(plan.booths.find(b => b.n === 'HD5').mx));

  // 4) the other device
  const chip = (id) => B.evaluate(id => (document.querySelector(`[data-job-card="${id}"] [data-plan-block]`)?.textContent || '').replace(/\s+/g, ' '), id);
  record('B: card HB1 shows the plan (main 3A3)', await until(B, () => (document.querySelector('[data-job-card="a1"] [data-plan-block]')?.textContent || '').includes('เมนอยู่หลุม 3A3'), undefined, 10000), await chip('a1'));
  record('B: renamed booth HA22 has the plan', (await chip('a2')).includes('เมนอยู่หลุม 2B3'), await chip('a2'));
  record('B: added booth HD5 has main 4C1', (await chip('a3')).includes('เมนอยู่หลุม 4C1'), await chip('a3'));
  record('B: deleted booth HC1 has no plan', (await chip('a4')) === '', await chip('a4'));
  record('B: changed main pit HB2 → 3B4', (await chip('a5')).includes('เมนอยู่หลุม 3B4'), await chip('a5'));
  record('B: crop made', await until(B, () => /^blob:/.test(document.querySelector('[data-job-card="a1"] img[data-plan-crop]')?.getAttribute('src') || '')));

  // 5) a picture instead of a PDF replaces the plan; the old picture is deleted
  await A.evaluate(() => openSettingsModal());
  const hint = await A.evaluate(() => document.getElementById('planSettingsHint').textContent);
  record('A: settings shows the plan in use', hint.includes('Test Hall'), hint);
  await A.click('#planSetupBtn');
  await A.fill('#planPinInput', '9999');
  await A.click('#planPinGo');
  await until(A, () => !document.getElementById('planSetupModal').classList.contains('hidden'));
  await A.setInputFiles('#planFileInput', pngPath);
  await A.fill('#planNameInput', 'Test Hall 2');
  await A.click('#planAnalyzeBtn');
  const read2 = await until(A, () => document.querySelectorAll('#planBoothList [data-plan-row]').length >= 4, undefined, 180000);
  rs = await rows();
  record('A: picture read: same booths and mains', read2 && byName(rs).HB1 === '3A3' && byName(rs).HA2 === '2B3', JSON.stringify(rs));
  await A.click('#planSaveBtn');
  await until(A, () => document.getElementById('planSetupModal').classList.contains('hidden'), undefined, 30000);
  const rows2 = [...mock.db.event_plans.values()];
  record('A: new plan replaces the old row', rows2.length === 1 && rows2[0].data.name === 'Test Hall 2', JSON.stringify(rows2.map(r => r.data.name)));
  const planFiles = () => [...mock.storage.keys()].filter(k => k.startsWith('plans/'));
  record('A: old plan picture deleted, new one kept', await (async () => { for (let i = 0; i < 50; i++) { const f = planFiles(); if (f.length === 1 && f[0] === rows2[0].data.image.path) return true; await A.waitForTimeout(100); } return false; })(), planFiles().join(','));
  record('B: tag shows the new plan', await until(B, () => (document.querySelector('[data-job-card="a1"] [data-plan-block]')?.textContent || '').includes('แปลน Test Hall 2'), undefined, 10000), await chip('a1'));
  await ctxA.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  await partA(browser, errors);

  const mock = createMock({ indexPath });

  // a small drawn plan: white page, walls, orange pit dots, three booths
  const drawPlan = async (label) => {
    const page = await browser.newPage();
    const b64 = await page.evaluate((label) => {
      const c = document.createElement('canvas'); c.width = 800; c.height = 600;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, 800, 600);
      g.strokeStyle = '#000'; g.lineWidth = 3;
      [[300, 200, 120, 120], [500, 200, 140, 120], [100, 380, 120, 120]].forEach(r => g.strokeRect(...r));
      g.fillStyle = '#f60';
      for (let x = 60; x < 800; x += 100) for (let y = 60; y < 600; y += 100) { g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); }
      g.fillStyle = '#000'; g.font = 'bold 22px sans-serif';
      g.fillText('HB21', 320, 230); g.fillText('HA12-13', 510, 230); g.fillText('HC1', 120, 410); g.fillText(label, 20, 30);
      return c.toDataURL('image/png').split(',')[1];
    }, label);
    await page.close();
    return Buffer.from(b64, 'base64');
  };
  const putPlan = async (id, hb21Main, name = 'Test Hall') => {
    const imgPath = `plans/${id}.png`;
    mock.storage.set(imgPath, { body: await drawPlan(id), contentType: 'image/png', createdAt: Date.now() });
    const data = {
      id, name, image: { path: imgPath, w: 800, h: 600 }, dotR: 4,
      booths: [
        { n: 'HB21', b: [300, 200, 420, 320], m: hb21Main, mx: [360, 260], near: '6G' },
        { n: 'HA12-13', b: [500, 200, 640, 320], m: '5F3', mx: [560, 260], near: '5F' },
        { n: 'HC1', b: [100, 380, 220, 500], m: null, mx: null, near: '2B' }
      ]
    };
    for (const [k] of mock.db.event_plans) mock.db.event_plans.delete(k);
    mock.db.event_plans.set(id, { id, data, created_at: Date.now() });
  };
  await putPlan('plan_t1', '6G1');

  const now = Date.now();
  const min = 60000;
  const seed = [
    { id: 'p1', booth: 'hb 21', details: 'HB21 เพิ่ม ปลั๊ก 15A 1 จุด' },
    { id: 'p2', booth: 'HB99', details: 'HB99 ไฟดับ' },
    { id: 'p3', booth: 'HB21', details: 'HB21 ยกเลิกแล้ว', cancelled: true },
    { id: 'p4', booth: 'HA12', details: 'HA12 เพิ่ม Spotlight 1 ดวง' },
    { id: 'p5', booth: 'บูธ HB21', details: 'HB21 ไฟกระพริบ' },
    { id: 'p6', booth: 'HC1', details: 'HC1 ไฟดับ' }
  ];
  seed.forEach((s, i) => {
    const createdAt = now - (60 - i) * min;
    const data = { seqNumber: i + 1, jobLabel: `ใบงานพิมพ์ครั้งที่ ${i + 1}`, jobMode: 'text', booth: s.booth, category: 'งานทั่วไป',
      details: s.details, scheduledDate: '', scheduledTime: '', status: s.cancelled ? 'ยกเลิกใบงาน' : 'รอรับใบงาน',
      createdBy: 'แอน', createdByRole: 'กลุ่ม Counter', createdAt, updatedAt: createdAt + min, images: [], closeImages: [], notes: [], followUpCount: 0 };
    if (s.cancelled) Object.assign(data, { cancelledBy: 'แอน', cancelledTimeStr: '10:00', cancelReason: 'ซ้ำ', cancelledAt: createdAt + min });
    mock.db.jobs.set(s.id, { id: s.id, data, created_at: new Date(createdAt).toISOString() });
  });

  async function open(name, role, viewport = { width: 1280, height: 900 }) {
    const ctx = await browser.newContext({ viewport });
    await mock.attach(ctx, name);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    page.on('dialog', d => d.accept());
    await page.goto(mock.APP_ORIGIN + '/');
    await page.fill('#loginName', role === 'Electrical' ? 'ก๊อฟ' : 'แอน');
    await page.selectOption('#loginRole', role);
    await page.locator('button.jt-go').first().evaluate(el => el.click());
    await page.waitForSelector('#appScreen:not(.hidden)');
    await until(page, () => document.querySelectorAll('#jobsList [data-job-card]').length >= 6);
    return { page, ctx };
  }
  const { page: A } = await open('A', 'กลุ่ม Counter');
  const { page: B, ctx: ctxB } = await open('B', 'Electrical', { width: 390, height: 844 });

  const block = (page, id) => page.evaluate(id => {
    const el = document.querySelector(`[data-job-card="${id}"] [data-plan-block]`);
    if (!el) return null;
    const img = el.querySelector('img[data-plan-crop]');
    return { text: el.textContent.replace(/\s+/g, ' ').trim(), src: img ? img.getAttribute('src') || '' : null,
      key: img ? img.getAttribute('data-plan-crop') : null, nw: img ? img.naturalWidth : 0, nh: img ? img.naturalHeight : 0 };
  }, id);

  // 1) card: image block, tag, chips, crop
  record('card for booth "hb 21" shows a plan block', await until(A, () => !!document.querySelector('[data-job-card="p1"] [data-plan-block]')));
  let b1 = await block(A, 'p1');
  record('tag "แปลน Test Hall"', b1 && b1.text.includes('แปลน Test Hall'), b1 && b1.text);
  record('chip "⚡ เมนอยู่หลุม 6G1"', b1 && b1.text.includes('⚡ เมนอยู่หลุม 6G1'), b1 && b1.text);
  record('chip "📍 บูธอยู่ใกล้หลุม 6G"', b1 && b1.text.includes('📍 บูธอยู่ใกล้หลุม 6G'), b1 && b1.text);
  record('button "ดูแปลนเต็ม ↗"', b1 && b1.text.includes('ดูแปลนเต็ม ↗'), b1 && b1.text);
  const cropReady = await until(A, () => { const i = document.querySelector('[data-job-card="p1"] img[data-plan-crop]'); return i && /^blob:/.test(i.getAttribute('src') || '') && i.complete && i.naturalWidth > 0; });
  b1 = await block(A, 'p1');
  record('crop image gets a blob: picture of 640 × 400', cropReady && b1.nw === 640 && b1.nh === 400, JSON.stringify(b1 && [b1.src.slice(0, 5), b1.nw, b1.nh]));
  record('crop shows the booth: orange outline drawn in the crop', await A.evaluate(async () => {
    const i = document.querySelector('[data-job-card="p1"] img[data-plan-crop]');
    if (!i || !i.naturalWidth) return false;
    const c = document.createElement('canvas'); c.width = 640; c.height = 400; const g = c.getContext('2d'); g.drawImage(i, 0, 0);
    const d = g.getImageData(0, 0, 640, 400).data; let n = 0;
    for (let k = 0; k < d.length; k += 4) if (d[k] > 230 && d[k + 1] > 100 && d[k + 1] < 140 && d[k + 2] < 70) n++;
    return n > 300;
  }));
  const b5 = await block(A, 'p5');
  record('same booth typed "บูธ HB21" uses the same crop (one crop per booth)', b5 && b5.key === b1.key && (await until(A, (s) => document.querySelector('[data-job-card="p5"] img[data-plan-crop]')?.getAttribute('src') === s, b1.src)), JSON.stringify(b5));
  record('unknown booth HB99: no plan block', (await block(A, 'p2')) === null);
  record('cancelled job: no plan block', (await block(A, 'p3')) === null);
  const b4 = await block(A, 'p4');
  record('job at HA12 matches plan booth HA12-13', b4 && b4.text.includes('เมนอยู่หลุม 5F3') && b4.text.includes('แปลน Test Hall'), b4 && b4.text);
  const b6 = await block(A, 'p6');
  record('booth with no main pit: only the nearest-pit chip', b6 && !b6.text.includes('เมนอยู่หลุม') && b6.text.includes('บูธอยู่ใกล้หลุม 2B'), b6 && b6.text);
  record('phone (device B) shows the block too', await until(B, () => !!document.querySelector('[data-job-card="p1"] [data-plan-block]')));

  // 2) full-plan popup
  await A.evaluate(() => document.querySelector('[data-job-card="p1"] [data-plan-block] [data-plan-open]').click());
  const popOpen = await until(A, () => { const m = document.getElementById('planViewModal'); return m && !m.classList.contains('hidden'); });
  const cap = await A.evaluate(() => (document.getElementById('planViewCaption')?.textContent || '').replace(/\s+/g, ' ').trim());
  record('ดูแปลนเต็ม opens #planViewModal', popOpen);
  record('popup caption', cap === 'HB21 · เมนอยู่หลุม 6G1 · บูธอยู่ใกล้หลุม 6G', cap);
  const hint = await A.evaluate(() => (document.getElementById('planViewHint')?.textContent || '').replace(/\s+/g, ' ').trim());
  record('popup hint', hint === 'ใช้สองนิ้วซูมและเลื่อนดูได้ · จุดสีฟ้ากระพริบ = หลุมเมนของบูธนี้', hint);
  record('popup title has the plan name', (await A.evaluate(() => (document.getElementById('planViewTitle')?.textContent || '').replace(/\s+/g, ' ').trim())) === 'แปลนงาน · Test Hall');
  record('popup draws the booth outline and the main ring', await A.evaluate(() => {
    const o = document.querySelector('#planViewModal [data-plan-outline]'); const r = document.querySelector('#planViewModal [data-plan-ring]');
    return !!(o && r && Number(o.getAttribute('x')) === 300 && Number(o.getAttribute('width')) === 120 && Number(r.getAttribute('cx')) === 360);
  }));
  record('popup image loaded', await until(A, () => { const i = document.querySelector('#planViewModal img'); return i && i.complete && i.naturalWidth === 800; }));
  const s0 = await A.evaluate(() => planViewState.s);
  await A.click('#planZoomIn');
  const s1 = await A.evaluate(() => planViewState.s);
  await A.click('#planZoomOut'); await A.click('#planZoomOut');
  const s2 = await A.evaluate(() => planViewState.s);
  record('+ zooms in, − zooms out', s1 > s0 && s2 < s1, JSON.stringify([s0, s1, s2]));
  const st = await A.evaluate(() => ({ ...planViewState }));
  await A.mouse.move(640, 450); await A.mouse.down(); await A.mouse.move(700, 480, { steps: 4 }); await A.mouse.up();
  const st2 = await A.evaluate(() => ({ ...planViewState }));
  record('drag moves the plan', Math.round(st2.x - st.x) === 60 && Math.round(st2.y - st.y) === 30, JSON.stringify([st, st2]));
  await A.mouse.move(640, 450); await A.mouse.wheel(0, -300);
  record('wheel zooms', await until(A, (s) => planViewState.s > s, st2.s, 2000));
  await A.click('#planViewClose');
  record('close hides the popup', await until(A, () => document.getElementById('planViewModal').classList.contains('hidden')));

  // 3) new-job form hint
  const hintText = async (v) => {
    await A.fill('#jobBooth', v);
    await A.waitForTimeout(50);
    return A.evaluate(() => { const h = document.getElementById('jobBoothPlanHint'); return h && !h.classList.contains('hidden') ? h.textContent.replace(/\s+/g, ' ').trim() : ''; });
  };
  let h = await hintText('HB21');
  record('form hint: found', h === '✓ พบบูธ HB21 ในแปลน · เมนหลุม 6G1 · ใกล้หลุม 6G', h);
  h = await hintText('hb-21');
  record('form hint: "hb-21" found as HB21', h === '✓ พบบูธ HB21 ในแปลน · เมนหลุม 6G1 · ใกล้หลุม 6G', h);
  h = await hintText('HB99');
  record('form hint: not found', h === '⚠ ไม่พบบูธ HB99 ในแปลนงานนี้ · ส่งได้ตามปกติ แต่ใบงานจะไม่มีแปลน', h);
  h = await hintText('HA13');
  record('form hint: HA13 found in HA12-13', h.startsWith('✓ พบบูธ HA12-13 ในแปลน · เมนหลุม 5F3'), h);
  h = await hintText('');
  record('form hint hidden when the booth is empty', h === '', h);

  // 4) a new plan reaches the other device (broadcast)
  await putPlan('plan_t2', '7G2');
  await A.evaluate(() => broadcastEvent('plan_updated', { id: 'plan_t2' }));
  record('new plan + broadcast: other device chips update', await until(B, () => (document.querySelector('[data-job-card="p1"] [data-plan-block]')?.textContent || '').includes('เมนอยู่หลุม 7G2')));
  record('new plan: other device gets a new crop', await until(B, () => { const i = document.querySelector('[data-job-card="p1"] img[data-plan-crop]'); return i && /^blob:/.test(i.getAttribute('src') || '') && i.getAttribute('data-plan-crop').includes('plan_t2'); }));

  // 5) missed broadcast: the 3-minute id check finds it
  await putPlan('plan_t3', '8G3');
  const before = mock.stats.rest.length;
  await B.evaluate(() => checkPlanIdQuiet());
  record('id check picks up a plan saved without a broadcast', await until(B, () => (document.querySelector('[data-job-card="p1"] [data-plan-block]')?.textContent || '').includes('เมนอยู่หลุม 8G3')));
  const idReq = mock.stats.rest.slice(before).find(r => r.path === 'event_plans' && /select=id(&|$)/.test(decodeURIComponent(r.query)));
  record('id check asks only for the id', !!idReq && idReq.bytes < 120, JSON.stringify(idReq));
  await A.evaluate(() => checkPlanIdQuiet());
  await until(A, () => (document.querySelector('[data-job-card="p1"] [data-plan-block]')?.textContent || '').includes('8G3'));
  const quiet = mock.stats.rest.length;
  await B.evaluate(() => checkPlanIdQuiet());
  await B.waitForTimeout(300);
  const after = mock.stats.rest.slice(quiet).filter(r => r.path === 'event_plans');
  record('same plan: the id check downloads nothing more', after.length === 1 && !/data/.test(decodeURIComponent(after[0].query)), JSON.stringify(after));

  // 6) reload with the plan unreachable: the cached plan is shown
  await ctxB.route(/rest\/v1\/event_plans/, r => r.abort());
  await ctxB.route(/storage\/v1\/object\/public\/job-media\/plans\//, r => r.abort());
  await B.reload();
  await B.waitForSelector('#appScreen:not(.hidden)');
  record('reload with the plan unreachable: cached plan still shown', await until(B, () => (document.querySelector('[data-job-card="p1"] [data-plan-block]')?.textContent || '').includes('เมนอยู่หลุม 8G3')));
  record('reload: crop made from the cached picture', await until(B, () => /^blob:/.test(document.querySelector('[data-job-card="p1"] img[data-plan-crop]')?.getAttribute('src') || '')));
  await ctxB.unroute(/rest\/v1\/event_plans/);
  await ctxB.unroute(/storage\/v1\/object\/public\/job-media\/plans\//);

  // 7) reset removes the plan everywhere
  record('storage has plan files before reset', [...mock.storage.keys()].some(k => k.startsWith('plans/')));
  await A.evaluate(() => { openResetModal(); document.getElementById('resetPinInput').value = '9999'; executeResetJobs('none'); });
  record('reset: event_plans row removed', await (async () => { for (let i = 0; i < 80 && mock.db.event_plans.size; i++) await A.waitForTimeout(100); return mock.db.event_plans.size === 0; })());
  record('reset: plan cleared on this device', await until(A, () => activePlan === null));
  record('reset: plan cleared on the other device', await until(B, () => activePlan === null));
  record('reset: plans/ files deleted', await (async () => { for (let i = 0; i < 80; i++) { if (![...mock.storage.keys()].some(k => k.startsWith('plans/'))) return true; await A.waitForTimeout(100); } return false; })(), [...mock.storage.keys()].filter(k => k.startsWith('plans/')).join(','));
  h = await hintText('HB21');
  record('reset: form hint gone', h === '', h);
  await A.fill('#jobBooth', 'HB21'); await A.fill('#jobDetails', 'HB21 ไฟดับหลังรีเซ็ต');
  await A.waitForTimeout(2700);
  await A.locator('#submitJobBtn').first().evaluate(el => el.click());
  record('reset: a new job can be sent', await until(A, () => jobs.some(j => j.details === 'HB21 ไฟดับหลังรีเซ็ต')));
  // other devices ignore live events for 8 s after a reset (existing guard), then pick the job up
  await until(B, () => jobs.some(j => j.details === 'HB21 ไฟดับหลังรีเซ็ต'), undefined, 30000);
  await B.waitForTimeout(400);
  const newJob = await B.evaluate(() => { const j = jobs.find(x => x.details === 'HB21 ไฟดับหลังรีเซ็ต'); return j ? [!!document.querySelector(`[data-job-card="${j.id}"]`), !!document.querySelector(`[data-job-card="${j.id}"] [data-plan-block]`)] : [jobs.length, document.querySelectorAll('[data-job-card]').length]; });
  record('reset: a new HB21 job has no plan block', newJob[0] === true && newJob[1] === false, JSON.stringify(newJob));
  await B.reload();
  await B.waitForSelector('#appScreen:not(.hidden)');
  await B.waitForTimeout(1500);
  record('reset: reload does not bring the old plan back', await B.evaluate(() => activePlan === null && !document.querySelector('[data-plan-block]')));

  // 8) database without the plan table (old SQL): no plan UI, no errors
  await putPlan('plan_t4', '6G1');
  mock.setPlansAvailable(false);
  const { page: C } = await open('C', 'กลุ่ม Counter');
  await C.waitForTimeout(1500);
  await C.evaluate(() => checkPlanIdQuiet());
  await C.fill('#jobBooth', 'HB21');
  await C.waitForTimeout(300);
  record('old database: no plan block, no form hint', await C.evaluate(() => activePlan === null && !document.querySelector('[data-plan-block]') && document.getElementById('jobBoothPlanHint').classList.contains('hidden')));

  record('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const passed = results.filter(x => x.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
