// Daily summary card (สรุปงานวันนี้): numbers for today, drawn as a picture, shared to LINE (or saved on a computer),
// and the 20:00 reminder for Counter. In-memory Supabase only.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}
const until = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);

function seedToday(mock, n) {
  const now = Date.now();
  for (let i = 0; i < n; i++) {
    const createdAt = now - (n - i) * 1000;
    const data = { seqNumber: i + 1, jobLabel: `ใบงานพิมพ์ครั้งที่ ${i + 1}`, jobMode: 'text', booth: `HA${i + 1}`, category: 'งานทั่วไป',
      details: 'ทดสอบ', scheduledDate: '', scheduledTime: '', status: 'รอรับใบงาน', createdBy: 'แอน', createdByRole: 'กลุ่ม Counter',
      createdAt, updatedAt: createdAt, images: [], closeImages: [], notes: [], followUpCount: 0 };
    mock.db.jobs.set(`d${i}`, { id: `d${i}`, data, created_at: new Date(createdAt).toISOString() });
  }
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  async function open(mock, name, role, extra = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, ...extra });
    await mock.attach(ctx, name);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    page.on('dialog', d => d.accept());
    await page.goto(mock.APP_ORIGIN + '/');
    await page.fill('#loginName', role === 'Electrical' ? 'ก๊อฟ' : 'แอน');
    await page.selectOption('#loginRole', role);
    await page.locator('button.jt-go').first().evaluate(el => el.click());
    await page.waitForSelector('#appScreen:not(.hidden)');
    return page;
  }

  // ---------- numbers (fixed noon "now", list built in the page) ----------
  const mock = createMock({ indexPath });
  seedToday(mock, 3);
  const A = await open(mock, 'A', 'กลุ่ม Counter');
  await until(A, () => document.querySelectorAll('#jobsList [data-job-card]').length === 3);
  const st = await A.evaluate(() => {
    const T = new Date(); T.setHours(12, 0, 0, 0); const t = T.getTime(); const m = 60000;
    const list = []; let n = 0;
    const mk = (o) => list.push(Object.assign({ id: 'x' + (n++), jobLabel: 'ใบงาน ' + n, jobMode: 'text', booth: 'B' + n, category: 'งานทั่วไป', details: '', images: [], closeImages: [], notes: [] }, o));
    const closers = ['ก๊อฟ', 'ก๊อฟ', 'ก๊อฟ', 'ก๊อฟ', 'ก๊อฟ', 'ก๊อฟ', 'ก๊อฟ', 'อ๊อฟ', 'อ๊อฟ', 'อ๊อฟ', 'อ๊อฟ', 'อ๊อฟ', 'Big', 'Big', 'Big'];
    closers.forEach((c, i) => { const cr = t - 300 * m + i * 5 * m; mk({ status: 'งานเสร็จแล้ว', createdAt: cr, acceptedBy: c, acceptedAt: cr + 4 * m, completedBy: c, completedAt: cr + (i < 2 ? 40 : 22) * m }); });
    mk({ status: 'กำลังทำ', createdAt: t - 10 * m, acceptedBy: 'ก๊อฟ', acceptedAt: t - 6 * m });
    mk({ status: 'กำลังทำ', createdAt: t - 9 * m, acceptedBy: 'อ๊อฟ', acceptedAt: t - 5 * m });
    mk({ status: 'รอรับใบงาน', createdAt: t - 5 * m });
    mk({ status: 'ยกเลิกใบงาน', createdAt: t - 50 * m, cancelledBy: 'แอน' });
    mk({ status: 'กำลังทำ', createdAt: t - 24 * 60 * m, acceptedBy: 'Big', acceptedAt: t - 24 * 60 * m + m });
    const s = dailySummaryStats(list, t);
    const many = [];
    for (let i = 0; i < 9; i++) many.push({ id: 'o' + i, booth: 'C' + i, jobLabel: 'o', status: 'รอรับใบงาน', createdAt: t - (20 - i) * m });
    const s2 = dailySummaryStats(many, t);
    const s0 = dailySummaryStats([], t);
    return { s, carry2: s2.carry.length, more2: s2.carryMore, s0 };
  });
  const s = st.s;
  record('stats: total 18 excludes cancelled; done 15, doing 2, waiting 1, cancelled 1', s.total === 18 && s.done === 15 && s.doing === 2 && s.waiting === 1 && s.cancelled === 1, JSON.stringify(s).slice(0, 200));
  record('stats: 83%', s.pct === 83, String(s.pct));
  record('stats: late over 30 minutes = 2', s.late === 2, String(s.late));
  record('stats: average accept 4 min, close 24 min', s.avgAcceptMin === 4 && s.avgCloseMin === 24, `${s.avgAcceptMin} / ${s.avgCloseMin}`);
  record('stats: top 3 closers', JSON.stringify(s.top) === JSON.stringify([['ก๊อฟ', 7], ['อ๊อฟ', 5], ['Big', 3]]), JSON.stringify(s.top));
  record('stats: carry-over = every open job, yesterday included (oldest first)', s.carry.length === 4 && s.carryMore === 0 && s.carry[0].by === 'Big', JSON.stringify(s.carry));
  record('stats: carry-over capped at 6 then +3', st.carry2 === 6 && st.more2 === 3, `${st.carry2} +${st.more2}`);
  record('stats: empty day has no averages', st.s0.total === 0 && st.s0.avgAcceptMin === null && st.s0.avgCloseMin === null && st.s0.pct === 0, JSON.stringify(st.s0).slice(0, 160));

  // ---------- the picture itself: every text fits, nothing cut short ----------
  const drawn = await A.evaluate(async () => {
    await document.fonts.load("700 20px 'IBM Plex Sans Thai'", 'สรุป');
    const calls = [];
    const orig = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (t, x, y) {
      const m = this.measureText(t), tr = this.getTransform();
      const w = m.width, left = this.textAlign === 'right' ? x - w : this.textAlign === 'center' ? x - w / 2 : x;
      calls.push({ t: String(t), l: tr.a * left + tr.e, r: tr.a * (left + w) + tr.e, y: tr.d * y + tr.f, px: tr.a * parseFloat(this.font.match(/([\d.]+)px/)[1]), W: this.canvas.width, H: this.canvas.height });
      return orig.call(this, t, x, y);
    };
    const st = { dateText: 'ศุกร์ 11 ธ.ค. 2569 · ถึง 20:00 น.', total: 18, done: 15, doing: 2, waiting: 1, cancelled: 0, pct: 83, avgAcceptMin: 4, avgCloseMin: 22, late: 2,
      top: [['ก๊อฟ', 7], ['อ๊อฟ', 5], ['Big', 3]], carry: [{ booth: 'HA9', status: 'กำลังทำ', by: 'ก๊อฟ' }, { booth: 'CA3', status: 'รอรับ', by: '' }], carryMore: 0 };
    drawDailySummaryCard(st);
    drawDailySummaryCard({ dateText: 'อาทิตย์ 13 ธ.ค. 2569 · ถึง 20:00 น.', total: 0, done: 0, doing: 0, waiting: 0, cancelled: 0, pct: 0, avgAcceptMin: null, avgCloseMin: null, late: 0, top: [], carry: [], carryMore: 0 });
    drawDailySummaryCard(Object.assign({}, st, { carry: st.carry.concat(st.carry, st.carry), carryMore: 5, top: [['ก๊อฟ', 7]] }));
    CanvasRenderingContext2D.prototype.fillText = orig;
    return calls;
  });
  const outside = drawn.filter(c => c.l < 0 || c.r > c.W || c.y + 0.3 * c.px > c.H);
  const cut = drawn.filter(c => c.t.endsWith('…'));
  const title = drawn.find(c => c.t === 'สรุปงานวันนี้');
  record('card: every text inside the picture', drawn.length > 15 && outside.length === 0, JSON.stringify(outside.slice(0, 3)));
  record('card: no text cut short with …', cut.length === 0, cut.map(c => c.t).join(' | '));
  record('card: title drawn at 21 px × 3 = 63 px', title && Math.abs(title.px - 63) < 0.5, title ? String(title.px) : 'no title');

  // ---------- card from the summary popup ----------
  await A.evaluate(() => openSummaryModal());
  await A.click('#dailyCardBtn');
  const shown = await until(A, () => { const m = document.getElementById('dailyCardModal'); const i = document.getElementById('dailyCardImg'); return m && !m.classList.contains('hidden') && i && i.complete && i.naturalWidth > 0; });
  const size = await A.evaluate(() => { const i = document.getElementById('dailyCardImg'); return [i.naturalWidth, i.naturalHeight]; });
  record('button opens the card picture, 1080 px wide', shown && size[0] === 1080 && size[1] > 1000, JSON.stringify(size));
  const cap = await A.evaluate(() => document.getElementById('dailyCardModal').innerText);
  record('card caption has today\'s count', cap.includes('0/3'), cap.replace(/\n/g, ' / ').slice(0, 160));
  record('summary popup closes behind the card', await A.evaluate(() => document.getElementById('summaryModal').classList.contains('hidden')));

  // share sheet available: shares a PNG file
  await A.evaluate(() => { navigator.canShare = () => true; navigator.share = (d) => { window.__shared = d; return Promise.resolve(); }; });
  await A.evaluate(() => closeModal('dailyCardModal'));
  await A.evaluate(() => openDailySummaryCard());
  await until(A, () => document.getElementById('dailyCardShareBtn') && !document.getElementById('dailyCardShareBtn').disabled);
  record('share button says ส่งเข้า LINE', (await A.textContent('#dailyCardShareBtn')).includes('ส่งเข้า LINE'), await A.textContent('#dailyCardShareBtn'));
  await A.click('#dailyCardShareBtn');
  await until(A, () => window.__shared);
  const shared = await A.evaluate(() => { const f = window.__shared && window.__shared.files && window.__shared.files[0]; return f ? [f.type, f.name, f.size] : null; });
  record('shares one PNG picture', shared && shared[0] === 'image/png' && /\.png$/.test(shared[1]) && shared[2] > 10000, JSON.stringify(shared));

  // no file sharing (computer): save picture + copy text
  const B = await open(mock, 'B', 'กลุ่ม Counter', { permissions: ['clipboard-read', 'clipboard-write'] });
  await until(B, () => document.querySelectorAll('#jobsList [data-job-card]').length === 3);
  await B.evaluate(() => { try { delete Navigator.prototype.canShare; } catch (e) {} navigator.canShare = undefined; window.__copied = ''; navigator.clipboard.writeText = (x) => { window.__copied = x; return Promise.resolve(); }; });
  await B.evaluate(() => openDailySummaryCard());
  await until(B, () => document.getElementById('dailyCardShareBtn') && !document.getElementById('dailyCardShareBtn').disabled);
  record('without file sharing the button says บันทึกรูป', (await B.textContent('#dailyCardShareBtn')).includes('บันทึกรูป'), await B.textContent('#dailyCardShareBtn'));
  const [dl] = await Promise.all([B.waitForEvent('download', { timeout: 8000 }).catch(() => null), B.click('#dailyCardShareBtn')]);
  record('saves a PNG file', dl && /\.png$/.test(dl.suggestedFilename()) && fs.statSync(await dl.path()).size > 10000, dl ? dl.suggestedFilename() : 'no download');
  await until(B, () => window.__copied);
  const txt = await B.evaluate(() => window.__copied);
  record('and copies the text summary', txt.startsWith('📊 สรุปงานวันนี้') && txt.includes('ปิดงานแล้ว 0/3'), txt.replace(/\n/g, ' / ').slice(0, 200));

  // ---------- empty day ----------
  const mock0 = createMock({ indexPath });
  const E = await open(mock0, 'E', 'กลุ่ม Counter');
  await E.waitForTimeout(800);
  await E.evaluate(() => openDailySummaryCard());
  const okE = await until(E, () => { const i = document.getElementById('dailyCardImg'); return i && i.complete && i.naturalWidth === 1080; });
  const capE = await E.evaluate(() => document.getElementById('dailyCardModal').innerText);
  record('empty day: card drawn, says ยังไม่มีใบงานวันนี้, no NaN', okE && capE.includes('ยังไม่มีใบงานวันนี้') && !/NaN|undefined/.test(capE), capE.replace(/\n/g, ' / ').slice(0, 160));

  record('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const passed = results.filter(x => x.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
