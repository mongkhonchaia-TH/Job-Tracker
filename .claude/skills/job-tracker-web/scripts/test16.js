// Event plan on job cards (part B): every device shows the plan zoomed on the job's booth with its main pit and nearest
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

(async () => {
  const mock = createMock({ indexPath });
  const browser = await chromium.launch();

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

  const errors = [];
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
