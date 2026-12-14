// Perf test: many jobs with photos on phone-speed CPU; measure latency + main-thread blocking + hot functions.
const { chromium } = require('playwright');
const path = require('path');
const crypto = require('crypto');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const SEED = Number(process.env.SEED || 150);
const BURST = Number(process.env.BURST || 20);
const CPU = Number(process.env.CPU || 4);
// PLAN=1: also seed an event plan (4000 x 3000 picture) that has every booth, so every card shows a plan crop
const PLAN = !!process.env.PLAN;

function fakeJpeg(kb) {
  return 'data:image/jpeg;base64,' + crypto.randomBytes(Math.floor(kb * 1024 * 0.75)).toString('base64');
}

async function device(browser, mock, label) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await mock.attach(ctx, label);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  page.on('dialog', d => d.accept());
  page.on('pageerror', e => console.log(label, 'pageerror', e.message));
  await page.addInitScript(() => {
    window.__long = [];
    try {
      new PerformanceObserver(l => l.getEntries().forEach(e => window.__long.push({ t: e.startTime, d: e.duration }))).observe({ entryTypes: ['longtask'] });
    } catch (e) {}
  });
  await page.goto(mock.APP_ORIGIN + '/');
  return { ctx, page, cdp, label };
}
async function login(dev, name, role) {
  await dev.page.fill('#loginName', name);
  await dev.page.selectOption('#loginRole', role);
  await dev.page.locator('button.jt-go').first().evaluate(el => el.click());
  await dev.page.waitForSelector('#appScreen:not(.hidden)');
}

(async () => {
  const mock = createMock({ indexPath });
  // seed: realistic photo jobs (1-2 photos ~110KB each, a few notes)
  const base = Date.now() - SEED * 60000;
  for (let i = 0; i < SEED; i++) {
    const id = `job_${base + i * 60000}_${crypto.randomBytes(4).toString('hex')}`;
    const photo = i % 2 === 0;
    const data = {
      seqNumber: i + 1, jobLabel: photo ? `ใบงานที่ ${i + 1}` : `ใบงานพิมพ์ครั้งที่ ${i + 1}`, jobMode: photo ? 'photo' : 'text',
      booth: 'A' + (i % 40), category: ['งานทั่วไป', 'งานเร่งด่วน', 'งานเพิ่มเติม', 'งานแก้ไข'][i % 4],
      details: 'ปลั๊กไฟไม่ติด ตรวจสอบสายไฟ ' + i, scheduledDate: '', scheduledTime: '',
      status: ['รอรับใบงาน', 'กำลังทำ', 'งานเสร็จแล้ว'][i % 3], createdBy: 'ปอน', createdByRole: 'กลุ่ม Counter',
      createdAt: base + i * 60000, updatedAt: base + i * 60000,
      images: photo ? [fakeJpeg(110)].concat(i % 4 === 0 ? [fakeJpeg(110)] : []) : [], closeImages: [],
      notes: [{ sender: 'ก๊อฟ', role: 'Electrical', time: '10:00', text: 'รับทราบ', image: '', avatar: '' }],
      followUpCount: 0, acceptedBy: i % 3 ? 'ก๊อฟ' : ''
    };
    mock.db.jobs.set(id, { id, data, created_at: new Date(data.createdAt).toISOString() });
  }
  const totalMB = ([...mock.db.jobs.values()].reduce((s, r) => s + JSON.stringify(r.data).length, 0) / 1048576).toFixed(1);
  console.log(`seeded ${SEED} jobs (${totalMB} MB), CPU throttle x${CPU}`);

  const browser = await chromium.launch();
  if (PLAN) {
    const W = 4000, H = 3000, names = [...Array(40)].map((_, i) => 'A' + i).concat([...Array(BURST)].map((_, i) => 'B' + i));
    const maker = await browser.newPage();
    const b64 = await maker.evaluate(async ({ W, H }) => {
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#FF6A00'; for (let x = 100; x < W; x += 200) for (let y = 100; y < H; y += 200) g.fillRect(x, y, 6, 6);
      g.strokeStyle = '#000'; g.lineWidth = 3; for (let i = 0; i < 60; i++) g.strokeRect(150 + (i % 10) * 380, 150 + Math.floor(i / 10) * 460, 300, 360);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      const u8 = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768));
      return btoa(s);
    }, { W, H });
    await maker.close();
    const imgPath = 'plans/plan_perf.png';
    mock.storage.set(imgPath, { body: Buffer.from(b64, 'base64'), contentType: 'image/png', createdAt: Date.now() });
    const booths = names.map((n, i) => {
      const x0 = 150 + (i % 10) * 380, y0 = 150 + Math.floor(i / 10) * 460;
      return { n, b: [x0, y0, x0 + 300, y0 + 360], m: i % 5 ? `${1 + Math.floor(i / 10)}${'ABCDEFGHIJ'[i % 10]}1` : null, mx: i % 5 ? [x0 - 50, y0 - 50] : null, near: `${1 + Math.floor(i / 10)}${'ABCDEFGHIJ'[i % 10]}` };
    });
    mock.db.event_plans.set('plan_perf', { id: 'plan_perf', data: { id: 'plan_perf', name: 'Perf Hall', image: { path: imgPath, w: W, h: H }, dotR: 3, booths }, created_at: Date.now() });
    console.log(`plan seeded: ${W}x${H}, ${booths.length} booths, picture ${(b64.length * 0.75 / 1048576).toFixed(1)} MB`);
  }
  const A = await device(browser, mock, 'A');
  const B = await device(browser, mock, 'B');
  const t0 = Date.now();
  await login(A, 'ปอน', 'กลุ่ม Counter');
  await login(B, 'ก๊อฟ', 'Electrical');
  await B.page.waitForFunction((n) => jobs.length >= n && document.querySelectorAll('#jobsList > [data-job-card]').length >= n, SEED, { timeout: 120000 });
  console.log(`initial load until all ${SEED} cards shown on B: ${Date.now() - t0}ms`);
  if (PLAN) {
    const ok = await B.page.waitForFunction(() => {
      const imgs = [...document.querySelectorAll('img[data-plan-crop]')];
      return imgs.length && imgs.every(i => i.getAttribute('src'));
    }, null, { timeout: 120000 }).then(() => true, () => false);
    const info = await B.page.evaluate(() => ({ cards: document.querySelectorAll('[data-plan-block]').length, crops: planCrops.size }));
    console.log(`plan on B: ${ok ? 'all crops drawn' : 'CROPS MISSING'} ${Date.now() - t0}ms after login; ${info.cards} cards with plan, ${info.crops} crops made (one per booth)`);
    if (!ok || info.crops > 60) process.exitCode = 1;
  }
  await A.page.waitForTimeout(3000);

  for (const d of [A, B]) await d.page.evaluate(() => { window.__long = []; });
  if (process.env.TRACE) await browser.startTracing(B.page, { path: __dirname + '/traceB.json', categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] });
  await B.cdp.send('Profiler.enable');
  await B.cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  await B.cdp.send('Profiler.start');
  await A.cdp.send('Profiler.enable');
  await A.cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  await A.cdp.send('Profiler.start');

  // burst: A sends BURST jobs, one every 400ms (half with photo)
  await B.page.evaluate(() => {
    window.__seen = {};
    const obs = new MutationObserver(() => {
      document.querySelectorAll('#jobsList > [data-job-card]').forEach(el => {
        const id = el.getAttribute('data-job-card');
        if (!window.__seen[id]) window.__seen[id] = performance.timeOrigin + performance.now();
      });
    });
    obs.observe(document.getElementById('jobsList'), { childList: true });
  });
  const sent = [];
  for (let i = 0; i < BURST; i++) {
    const withPhoto = i % 2 === 1;
    const id = await A.page.evaluate(({ i, withPhoto, img }) => {
      if (withPhoto) { setJobMode && setJobMode('photo'); newJobImages = [img]; }
      else { setJobMode && setJobMode('text'); }
      document.getElementById('jobDetails').value = 'งานด่วนชุดทดสอบ ' + i;
      document.getElementById('jobBooth').value = 'B' + i;
      const before = jobs[0]?.id;
      isSubmittingJob = false;
      submitNewJob();
      return { id: jobs[0]?.id !== before ? jobs[0].id : null, at: Date.now() };
    }, { i, withPhoto, img: withPhoto ? fakeJpeg(110) : '' });
    sent.push(id);
    await A.page.waitForTimeout(400);
  }
  await B.page.waitForFunction((n) => jobs.length >= n, SEED + BURST, { timeout: 60000 }).catch(() => {});
  await A.page.waitForTimeout(4000);

  if (process.env.TRACE) await browser.stopTracing();
  const seen = await B.page.evaluate(() => window.__seen);
  const lat = sent.filter(s => s.id).map(s => (seen[s.id] ? seen[s.id] - s.at : null));
  const ok = lat.filter(x => x !== null).sort((a, b) => a - b);
  console.log(`burst ${BURST}: shown on B ${ok.length}/${sent.length}; latency ms p50=${ok[Math.floor(ok.length / 2)]} max=${ok[ok.length - 1]}`);

  for (const d of [A, B]) {
    const long = await d.page.evaluate(() => window.__long);
    const total = long.reduce((s, x) => s + x.d, 0);
    const max = long.reduce((m, x) => Math.max(m, x.d), 0);
    console.log(`${d.label}: long tasks ${long.length}, blocked ${Math.round(total)}ms, worst ${Math.round(max)}ms`);
    const { profile } = await d.cdp.send('Profiler.stop');
    const self = new Map();
    const dt = profile.timeDeltas;
    const byId = new Map(profile.nodes.map(n => [n.id, n]));
    profile.samples.forEach((id, k) => {
      const n = byId.get(id);
      const key = `${n.callFrame.functionName || '(anon)'}:${n.callFrame.lineNumber + 1}${n.callFrame.url.includes('supabase') ? ' [sb]' : ''}`;
      self.set(key, (self.get(key) || 0) + (dt[k] || 0) / 1000);
    });
    const top = [...self.entries()].filter(([k]) => !/^\(idle\)|^\(program\)|^\(garbage/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 12);
    console.log(`${d.label} top self-time (ms):`, top.map(([k, v]) => `${k}=${Math.round(v)}`).join(', '));
    const gc = [...self.entries()].filter(([k]) => /^\(garbage|^\(program\)/.test(k)).map(([k, v]) => `${k}=${Math.round(v)}`).join(', ');
    console.log(`${d.label} other:`, gc);
  }
  const bytes = mock.stats.rest.reduce((s, r) => s + r.bytes, 0);
  console.log(`REST bytes total ${(bytes / 1048576).toFixed(1)} MB in ${mock.stats.rest.length} requests`);
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
