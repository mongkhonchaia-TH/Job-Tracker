// Used items at close (ของที่ใช้จริง): the close popup lists what the technician used, pre-filled from the job text,
// saved on the job, shown on the card on every device, and totalled in booth history next to what was ordered.
// In-memory Supabase only.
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

(async () => {
  const mock = createMock({ indexPath });
  const now = Date.now();
  const min = 60000;
  const seed = [
    { id: 'u1', booth: 'HB21', details: 'HB21 เพิ่ม Ⓑ 15A/s (L) 1 ชุด ขึ้นหลุมเดิม' },
    { id: 'u2', booth: 'HC12', details: 'HC12 เพิ่ม ปลั๊ก 15A 2 จุด' },
    { id: 'u3', booth: 'HA9', details: 'HA9 ไฟดับทั้งบูธ' },
    { id: 'u4', booth: 'HC3', details: '', mode: 'photo' },
    { id: 'u5', booth: 'HC12', details: 'HC12 เพิ่ม ปลั๊ก 15A 2 จุด', closed: true, used: [{ name: 'ปลั๊ก 15A', qty: 3, unit: 'จุด', src: 'job' }] },
    { id: 'u6', booth: 'HA3', details: 'HA3 ไฟดับ', closed: true, used: [{ name: 'Ⓑ 15/s', qty: 1, unit: 'ชุด', src: 'tech' }] },
    { id: 'u7', booth: 'HD1', details: 'HD1 เพิ่ม ปลั๊ก 5A 1 จุด' },
    // the same item on two lines of one job: the close popup saves two rows with the same name
    { id: 'u8', booth: 'HE5', details: 'HE5 เพิ่ม Spotlight 2 ดวง\nเพิ่ม Spotlight 1 ดวง', closed: true,
      used: [{ name: 'Spotlight', qty: 2, unit: 'ดวง', src: 'job' }, { name: 'Spotlight', qty: 1, unit: 'ดวง', src: 'job' }] },
    { id: 'u9', booth: 'HK1', details: 'HK1 ไฟดับ' }, { id: 'u10', booth: 'HK2', details: 'HK2 ไฟดับ' }
  ];
  seed.forEach((s, i) => {
    const createdAt = now - (60 - i) * min;
    const mode = s.mode || 'text';
    const data = { seqNumber: i + 1, jobLabel: mode === 'photo' ? `ใบงานที่ ${i + 1}` : `ใบงานพิมพ์ครั้งที่ ${i + 1}`, jobMode: mode, booth: s.booth,
      category: 'งานเพิ่มเติม', details: s.details, scheduledDate: '', scheduledTime: '', status: s.closed ? 'งานเสร็จแล้ว' : 'กำลังทำ',
      createdBy: 'แอน', createdByRole: 'กลุ่ม Counter', createdAt, updatedAt: createdAt + min, images: [], closeImages: [], notes: [], followUpCount: 0,
      acceptedBy: 'ก๊อฟ', acceptedAt: createdAt + min };
    if (s.closed) Object.assign(data, { completedBy: 'ก๊อฟ', completedAt: createdAt + 20 * min, closeNote: 'ok', usedItems: s.used });
    mock.db.jobs.set(s.id, { id: s.id, data, created_at: new Date(createdAt).toISOString() });
  });

  const browser = await chromium.launch();
  const errors = [];
  async function open(name, role, viewport = { width: 1280, height: 900 }) {
    const ctx = await browser.newContext({ viewport, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
    await mock.attach(ctx, name);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    page.on('dialog', d => d.accept());
    await page.goto(mock.APP_ORIGIN + '/');
    await page.fill('#loginName', role === 'Electrical' ? 'ก๊อฟ' : 'แอน');
    await page.selectOption('#loginRole', role);
    await page.locator('button.jt-go').first().evaluate(el => el.click());
    await page.waitForSelector('#appScreen:not(.hidden)');
    await until(page, () => document.querySelectorAll('#jobsList [data-job-card]').length === 10);
    return page;
  }
  const A = await open('A', 'กลุ่ม Counter');
  const B = await open('B', 'Electrical');

  const rows = () => B.evaluate(() => [...document.querySelectorAll('#closeUsedBox [data-used-row]')].map(r => ({
    text: r.innerText.replace(/\s+/g, ' ').trim(), qty: r.querySelector('.used-qty')?.textContent.trim() })));
  const openClose = (id) => B.evaluate(id => openCloseJobModal(id), id);
  const tapChip = (name) => B.evaluate(n => [...document.querySelectorAll('#closeUsedChips [data-used-chip]')].find(b => b.textContent.trim() === n)?.click(), name);
  const tapRow = (i, cls) => B.evaluate(([i, cls]) => document.querySelectorAll('#closeUsedBox [data-used-row]')[i]?.querySelector(cls)?.click(), [i, cls]);
  const closeJob = async (id) => { await B.waitForTimeout(350); await B.evaluate(id => { document.getElementById('closeJobNote').value = 'ติดตั้งแล้ว'; confirmCloseJob(); }, id); };
  const jobOn = (page, id) => page.evaluate(id => { const j = jobs.find(x => x.id === id); return j ? { usedItems: j.usedItems, usedNone: j.usedNone } : null; }, id);

  // 1) pre-filled from the job text
  await openClose('u1');
  let r = await rows();
  record('prefill from job text: Ⓑ 15A/s (L) 1 ชุด, marked จากใบงาน', r.length === 1 && r[0].text.includes('Ⓑ 15A/s (L)') && r[0].qty === '1' && r[0].text.includes('ชุด') && r[0].text.includes('จากใบงาน'), JSON.stringify(r));
  const chipNames = await B.evaluate(() => [...document.querySelectorAll('#closeUsedChips [data-used-chip]')].map(b => b.textContent.trim()));
  record('chips follow the CAD legend, in order', chipNames.join('|') === 'Ⓑ 15/s|Ⓑ 30/s|Ⓑ 15/T|Ⓑ 30/T|Ⓑ 60/T|Ⓑ 100/T|Ⓑ 150/T|Ⓑ 200/T|Socket 5A|Socket 15A|Socket 24 ชม.|Spotlight|Floodlight|Fluorescent|CE|อื่น ๆ พิมพ์เอง…', chipNames.join('|'));
  record('no cable chip (owner: ตัดสายไฟออก)', !chipNames.some(n => n.includes('สาย')), chipNames.join('|'));

  // 2) plus / minus
  await tapRow(0, '.used-plus');
  r = await rows();
  record('plus adds 1', r[0] && r[0].qty === '2', JSON.stringify(r));
  await tapRow(0, '.used-minus'); await tapRow(0, '.used-minus');
  r = await rows();
  record('minus at 1 removes the row', r.length === 0, JSON.stringify(r));

  // 3) chips
  await tapChip('Socket 15A'); await tapChip('Socket 15A');
  r = await rows();
  record('chip adds a row, same chip again adds 1', r.length === 1 && r[0].qty === '2' && r[0].text.includes('จุด') && r[0].text.includes('ช่างเพิ่มเอง'), JSON.stringify(r));

  // 3b) breakers: Power, Lighting or NCC (our own main) has to be chosen before the breaker goes in the list
  const ask = () => B.evaluate(() => { const a = document.getElementById('closeUsedAsk'); return a && a.offsetParent !== null ? { text: a.innerText.replace(/\s+/g, ' ').trim(), on: [...document.querySelectorAll('#closeUsedChips [data-used-chip].is-on')].map(b => b.textContent.trim()).join('|') } : null; });
  const pick = (t) => B.evaluate(t => [...document.querySelectorAll('#closeUsedAsk button')].find(b => b.textContent.trim() === t)?.click(), t);
  const nRows = (await rows()).length;
  record('no choice is shown before a breaker is tapped', await ask() === null);
  await tapChip('Ⓑ 60/T');
  let q = await ask();
  record('breaker chip asks Power, Lighting or NCC and adds nothing yet', q && q.text.includes('Ⓑ 60/T') && /Power Lighting NCC$/.test(q.text) && q.on === 'Ⓑ 60/T' && (await rows()).length === nRows, JSON.stringify(q));
  await tapChip('Ⓑ 100/T'); q = await ask();
  record('another breaker chip: the choice is for that one', q && q.text.includes('Ⓑ 100/T') && !q.text.includes('60/T') && q.on === 'Ⓑ 100/T', JSON.stringify(q));
  await tapChip('Ⓑ 100/T');
  record('the same chip again closes the choice', await ask() === null && (await rows()).length === nRows);
  await tapChip('Ⓑ 60/T'); await pick('Power');
  await tapChip('Ⓑ 60/T'); await pick('Lighting');
  await tapChip('Ⓑ 60/T'); await pick('NCC');
  await tapChip('Ⓑ 60/T'); await pick('Power');
  r = (await rows()).slice(nRows);
  record('Power, Lighting and NCC are three rows, the same one again adds 1', await ask() === null && r.length === 3 && r[2].text.includes('Ⓑ 60/T NCC') && r[2].qty === '1' && r[2].text.includes('ชุด') && r[0].text.includes('Ⓑ 60/T Power') && r[0].qty === '2' && r[0].text.includes('ชุด') && r[1].text.includes('Ⓑ 60/T Lighting') && r[1].qty === '1', JSON.stringify(r));
  for (let i = 0; i < 4; i++) await tapRow(nRows, '.used-minus');

  // 4) typed "other"
  await tapChip('อื่น ๆ พิมพ์เอง…');
  const otherShown = await until(B, () => { const i = document.getElementById('closeUsedOther'); return i && i.offsetParent !== null; });
  await B.fill('#closeUsedOther', '<b>X</b>');
  await B.press('#closeUsedOther', 'Enter');
  r = await rows();
  record('other: typed name added as text, unit ชิ้น', otherShown && r.length === 2 && r[1].text.includes('<b>X</b>') && r[1].text.includes('ชิ้น'), JSON.stringify(r));

  // 5) reset on reopen, then save on the job
  await B.evaluate(() => closeModal('closeJobModal'));
  await openClose('u1');
  r = await rows();
  record('reopening starts again from the job text', r.length === 1 && r[0].qty === '1', JSON.stringify(r));
  await tapChip('Socket 15A');
  await closeJob('u1');
  const want = JSON.stringify([{ name: 'Ⓑ 15A/s (L)', qty: 1, unit: 'ชุด', src: 'job' }, { name: 'Socket 15A', qty: 1, unit: 'จุด', src: 'tech' }]);
  let got = await jobOn(B, 'u1');
  record('saved on the job: usedItems', JSON.stringify(got.usedItems) === want && !got.usedNone, JSON.stringify(got));
  const cardOnA = await until(A, () => { const el = document.querySelector('[data-job-card="u1"] .job-used'); return el && el.textContent.includes('Ⓑ 15A/s (L) × 1 ชุด') && el.textContent.includes('Socket 15A × 1 จุด'); });
  record('card on the other device shows what was used', cardOnA, await A.evaluate(() => document.querySelector('[data-job-card="u1"] .job-used')?.textContent || 'none'));
  got = await jobOn(A, 'u1');
  record('other device has the same usedItems', JSON.stringify(got && got.usedItems) === want, JSON.stringify(got));

  // 6) nothing readable in the text / photo job start empty
  await openClose('u3');
  r = await rows();
  record('job text without items: empty list', r.length === 0, JSON.stringify(r));
  await B.evaluate(() => { const c = document.getElementById('closeUsedNone'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); });
  const hidden = await B.evaluate(() => { const l = document.getElementById('closeUsedList'); return !l || l.offsetParent === null; });
  record('"ไม่ได้ใช้ของ" hides the list', hidden);
  await closeJob('u3');
  got = await jobOn(B, 'u3');
  record('ticked none: usedNone true, no usedItems', got.usedNone === true && got.usedItems === undefined, JSON.stringify(got));
  record('card says ไม่ได้ใช้ของ', await until(A, () => (document.querySelector('[data-job-card="u3"] .job-used')?.textContent || '').includes('ไม่ได้ใช้ของ')));

  await openClose('u4');
  r = await rows();
  record('photo job: empty list', r.length === 0, JSON.stringify(r));
  await closeJob('u4');
  await until(B, () => jobs.find(j => j.id === 'u4')?.status === 'งานเสร็จแล้ว');
  got = await jobOn(B, 'u4');
  record('closed untouched with an empty list: nothing saved', got.usedItems === undefined && got.usedNone === undefined, JSON.stringify(got));
  await until(A, () => jobs.find(j => j.id === 'u4')?.status === 'งานเสร็จแล้ว');
  record('card has no used line', await A.evaluate(() => !document.querySelector('[data-job-card="u4"] .job-used')));

  // 7) typed text stays text on the other device
  await openClose('u7');
  await tapChip('อื่น ๆ พิมพ์เอง…');
  await B.fill('#closeUsedOther', '<b>X</b>');
  await B.press('#closeUsedOther', 'Enter');
  await closeJob('u7');
  const escOk = await until(A, () => (document.querySelector('[data-job-card="u7"] .job-used')?.textContent || '').includes('<b>X</b>'));
  record('typed name shown as text on the other card (no HTML)', escOk && await A.evaluate(() => !document.querySelector('[data-job-card="u7"] .job-used b:not(.used-k)')),
    escOk ? '' : JSON.stringify({ db: mock.db.jobs.get('u7')?.data?.usedItems, sender: await jobOn(B, 'u7'), other: await jobOn(A, 'u7'), modal: await B.evaluate(() => !document.getElementById('closeJobModal').classList.contains('hidden')) }));

  // 7b) breakers saved with their type; closing waits for the choice
  await openClose('u9');
  record('a new close popup starts without an open choice', await ask() === null);
  await tapChip('Ⓑ 200/T');
  await closeJob('u9');
  await B.waitForTimeout(300);
  const held = await B.evaluate(() => ({ open: !document.getElementById('closeJobModal').classList.contains('hidden'), status: jobs.find(j => j.id === 'u9').status, toast: document.getElementById('toastContainer').innerText.replace(/\s+/g, ' ') }));
  record('closing with the choice still open: popup stays and says what to do', held.open && held.status !== 'งานเสร็จแล้ว' && /Power, Lighting หรือ NCC/.test(held.toast) && held.toast.includes('Ⓑ 200/T'), JSON.stringify(held));
  await pick('Lighting');
  await tapChip('Ⓑ 15/s'); await pick('Power');
  await tapChip('Ⓑ 30/T'); await pick('NCC');
  await closeJob('u9');
  await until(B, () => jobs.find(j => j.id === 'u9')?.status === 'งานเสร็จแล้ว');
  got = await jobOn(B, 'u9');
  record('saved with the type in the name', JSON.stringify(got.usedItems) === JSON.stringify([{ name: 'Ⓑ 200/T Lighting', qty: 1, unit: 'ชุด', src: 'tech' }, { name: 'Ⓑ 15/s Power', qty: 1, unit: 'ชุด', src: 'tech' }, { name: 'Ⓑ 30/T NCC', qty: 1, unit: 'ชุด', src: 'tech' }]), JSON.stringify(got));
  record('card on the other device shows Power / Lighting / NCC', await until(A, () => { const x = document.querySelector('[data-job-card="u9"] .job-used')?.textContent || ''; return x.includes('Ⓑ 200/T Lighting × 1 ชุด') && x.includes('Ⓑ 15/s Power × 1 ชุด') && x.includes('Ⓑ 30/T NCC × 1 ชุด'); }));
  await openClose('u10');
  await tapChip('Ⓑ 150/T');
  await B.evaluate(() => { const c = document.getElementById('closeUsedNone'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); });
  await closeJob('u10');
  record('"ไม่ได้ใช้ของ" drops an open choice, the job closes', await until(B, () => { const j = jobs.find(x => x.id === 'u10'); return j?.status === 'งานเสร็จแล้ว' && j.usedNone === true; }));

  // 7c) two quick taps on the choice (or on its ✕): the box closes and other buttons slide under the finger, they must not be pressed
  const size = B.viewportSize();
  for (let i = 0; i < 12 && await B.locator('#persistentAlertModal:not(.hidden)').count(); i++) { // new-job alerts would cover the popup
    await B.locator('#persistentAlertModal button', { hasText: 'รับทราบ' }).evaluate(b => b.click()); await B.waitForTimeout(400);
  }
  await until(B, () => !document.getElementById('toastContainer').children.length); // so would the notices of the jobs just closed (4 s each)
  for (const [w, h] of [[320, 640], [390, 844], [1000, 616], [1366, 768]]) {
    await B.setViewportSize({ width: w, height: h });
    const got2 = [];
    for (const t of ['Power', 'Lighting', 'NCC', '✕']) {
      await openClose('u10'); await B.waitForTimeout(450);
      const before = (await rows()).length;
      if (t === 'NCC') { await tapChip('Ⓑ 60/T'); await pick('NCC'); } // the row is there already: the page moves up further
      await tapChip('Ⓑ 60/T'); await B.waitForTimeout(500);
      const c = await B.evaluate(t => { const b = [...document.querySelectorAll('#closeUsedAsk button')].find(x => x.textContent.trim() === t); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, t);
      await B.mouse.click(c.x, c.y); await B.waitForTimeout(110); await B.mouse.click(c.x, c.y); await B.waitForTimeout(60);
      const now = (await rows()).slice(before), want = t === '✕' ? '' : `Ⓑ 60/T ${t}×${t === 'NCC' ? 2 : 1}`;
      const seen = now.map(x => x.text.replace(/ ช่างเพิ่มเอง.*/, '') + '×' + x.qty).join('|');
      const state = await B.evaluate(() => [closeUsedAsk, document.getElementById('closeUsedNone').checked, document.getElementById('closeUsedOtherRow').classList.contains('hidden'), !document.getElementById('closeJobModal').classList.contains('hidden')].join());
      if (seen !== want || state !== '-1,false,true,true') got2.push(`${t}: ${seen || 'nothing'} (${state})`);
      await B.waitForTimeout(500);
      const chip = B.locator('#closeUsedChips [data-used-chip]', { hasText: 'Socket 5A' });
      await chip.click();
      if (!(await rows()).some(x => x.text.includes('Socket 5A'))) got2.push(`${t}: the next real tap did nothing`);
      await B.evaluate(() => closeModal('closeJobModal')); await B.waitForTimeout(300);
    }
    record(`a double tap on the choice adds nothing else (${w} px)`, !got2.length, got2.join(' / '));
  }
  await B.setViewportSize(size);

  // 8) booth history: ordered vs used
  await A.evaluate(() => openBoothHistory(''));
  await until(A, () => document.querySelector('#boothHistoryList [data-booth-key="HB21"]'));
  const used = (k) => A.evaluate(k => [...document.querySelectorAll(`#boothHistoryList [data-booth-key="${k}"] .bh-used-chip`)].map(e => e.textContent.trim()).join(' | '), k);
  const diffs = (k) => A.evaluate(k => [...document.querySelectorAll(`#boothHistoryList [data-booth-key="${k}"] .bh-diff-chip`)].map(e => e.textContent.trim()).join(' | '), k);
  const labels = (k) => A.evaluate(k => [...document.querySelectorAll(`#boothHistoryList [data-booth-key="${k}"] .bh-label`)].map(e => e.textContent.trim()).join(' | '), k);
  let u = await used('HB21');
  record('booth history: used row for HB21', u === '✓ Ⓑ 15A/s (L) ×1 | ✓ Socket 15A ×1', u);
  record('booth history: labels ordered / used', (await labels('HB21')) === 'สั่งในใบงาน | ช่างใช้จริง (ตอนปิดงาน)', await labels('HB21'));
  u = await diffs('HC12');
  record('booth history: HC12 used 3 against 2 ordered → +1', u === 'ใช้มากกว่าที่สั่ง +1', u);
  record('booth history: no diff chip where used equals ordered', (await diffs('HB21')) === '', await diffs('HB21'));
  const bk = await A.evaluate(() => [...document.querySelectorAll('#boothHistoryList [data-booth-key]')].map(e => e.getAttribute('data-booth-key')).join(','));
  record('booth history: a job with only used items is listed (HA3)', bk.split(',').includes('HA3') && (await used('HA3')) === '✓ Ⓑ 15/s ×1', bk + ' / ' + await used('HA3'));
  record('booth history: "ไม่ได้ใช้ของ" with nothing ordered is not listed (HA9)', !bk.split(',').includes('HA9'), bk);
  const hd = await A.evaluate(() => { const c = document.querySelector('#boothHistoryList [data-booth-key="HD1"]'); return [c?.querySelector('.bh-used-chip:last-child')?.textContent || '', c ? c.querySelectorAll('.bh-used-chip b').length : -1]; });
  record('booth history: typed name shown as text', hd[0].includes('<b>X</b>') && hd[1] === 0, JSON.stringify(hd));

  const [dl] = await Promise.all([A.waitForEvent('download'), A.click('#boothHistoryCsvBtn')]);
  const csv = require('fs').readFileSync(await dl.path(), 'utf8').replace(/^﻿/, '').trim().split('\n');
  const cells = (line) => line.split('","').map(c => c.replace(/^"|"$/g, ''));
  const head = cells(csv[0]);
  const ui = head.indexOf('ใช้จริง'), di = head.indexOf('ต่างจากที่สั่ง');
  const hc12 = csv.map(cells).find(c => c[0] === 'HC12' && c[1] === 'เพิ่ม' && c[7] === 'ใบงานพิมพ์ครั้งที่ 5');
  const extra = csv.map(cells).find(c => c[0] === 'HB21' && c[1] === 'ใช้เพิ่ม' && c[2] === 'Socket 15A');
  record('CSV: columns ใช้จริง and ต่างจากที่สั่ง', ui > 0 && di === ui + 1, head.join(','));
  record('CSV: HC12 row has used 3, diff 1', hc12 && hc12[ui] === '3' && hc12[di] === '1', JSON.stringify(hc12));
  record('CSV: used but not ordered gets its own row (ใช้เพิ่ม)', extra && extra[3] === '1' && extra[ui] === '1', JSON.stringify(extra));
  const he5 = csv.map(cells).filter(c => c[0] === 'HE5' && c[1] === 'เพิ่ม');
  const sum = (i) => he5.reduce((a, c) => a + Number(c[i] || 0), 0);
  record('CSV: same item on two lines of one job is counted once (used 3, diff 0)', he5.length === 2 && sum(ui) === 3 && sum(di) === 0 && he5[0][ui] === '3', JSON.stringify(he5.map(c => [c[2], c[3], c[ui], c[di]])));

  await A.evaluate(() => { window.__copied = ''; navigator.clipboard.writeText = (x) => { window.__copied = x; return Promise.resolve(); }; });
  await A.click('#boothHistoryLineBtn');
  await until(A, () => window.__copied);
  const t = await A.evaluate(() => window.__copied);
  const hbPart = t.split('▪ ').find(x => x.startsWith('HB21')) || '';
  record('LINE copy: used line under the booth', hbPart.includes('  ใช้จริง: Ⓑ 15A/s (L) ×1, Socket 15A ×1'), hbPart.replace(/\n/g, ' / '));

  // 9) narrow phone
  const P = await open('P', 'Electrical', { width: 320, height: 640 });
  await P.evaluate(() => openCloseJobModal('u2'));
  await P.evaluate(() => { for (const n of ['Ⓑ 30/T', 'Socket 24 ชม.', 'Fluorescent']) [...document.querySelectorAll('#closeUsedChips [data-used-chip]')].find(b => b.textContent.trim() === n).click(); [...document.querySelectorAll('#closeUsedAsk button')].find(b => b.textContent.trim() === 'Lighting').click(); [...document.querySelectorAll('#closeUsedChips [data-used-chip]')].find(b => b.textContent.trim() === 'Ⓑ 200/T').click(); });
  const fit = await P.evaluate(() => { const b = document.getElementById('closeUsedBox'); return [b.scrollWidth, b.clientWidth, b.getBoundingClientRect().right, innerWidth]; });
  record('fits a 320 px phone', fit[0] <= fit[1] && fit[2] <= fit[3], JSON.stringify(fit));
  const ax = await P.evaluate(() => { const chip = n => [...document.querySelectorAll('#closeUsedChips [data-used-chip]')].find(b => b.textContent.trim() === n).getBoundingClientRect(); const a = document.getElementById('closeUsedAsk').getBoundingClientRect();
    return { top: Math.round(a.top - chip('Ⓑ 200/T').bottom), next: Math.round(chip('Socket 5A').top - a.bottom), btn: [...document.querySelectorAll('#closeUsedAsk button')].map(b => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), r.left >= a.left && r.right <= a.right + .5 && b.scrollWidth <= b.clientWidth]; }), kinds: [...document.querySelectorAll('#closeUsedAsk button:not(.x)')].map(b => { const t = document.createRange(); t.selectNodeContents(b); const r = b.getBoundingClientRect(), x = t.getBoundingClientRect(); return [Math.round(r.top), Math.round(x.left - r.left), Math.round(r.right - x.right)]; }) }; });
  record('320 px phone: the choice sits right under the breaker chips, buttons big enough for a thumb', ax.top >= 0 && ax.top < 16 && ax.next >= 0 && ax.btn.every(b => b[0] >= 44 && b[1] >= 44 && b[2]), JSON.stringify(ax));
  record('320 px phone: the three kinds stand side by side, no name touches its edge', ax.kinds.length === 3 && ax.kinds.every(k => k[0] === ax.kinds[0][0] && k[1] >= 5 && k[2] >= 5), JSON.stringify(ax.kinds));

  // 10) the choice is never left behind the confirm button; on a tablet the popup ends inside the screen, nothing shows under the buttons
  const seen = () => { const hit = (x, y, sel) => Boolean(document.elementFromPoint(x, y)?.closest(sel)); const mid = (r) => [r.left + r.width / 2, r.top + r.height / 2];
    return [...document.querySelectorAll('#closeUsedAsk button')].every((b) => hit(...mid(b.getBoundingClientRect()), '#closeUsedAsk')); };
  await P.evaluate(() => { closeModal('closeJobModal'); openCloseJobModal('u7'); });
  await P.waitForTimeout(500);
  await P.evaluate(() => { for (const n of ['Socket 5A', 'Socket 15A', 'Spotlight', 'CE', 'Ⓑ 150/T']) [...document.querySelectorAll('#closeUsedChips [data-used-chip]')].find(b => b.textContent.trim() === n).click(); });
  record('phone, long list: the choice scrolls into view above the confirm button', await until(P, seen, null, 3000), JSON.stringify(await P.evaluate(() => [...document.querySelectorAll('[id$="Modal"]:not(.hidden)')].map(m => m.id + ':' + m.innerText.slice(0, 80)))));
  const T = await open('T', 'Electrical', { width: 1000, height: 616 });
  for (const at of ['top', 'end']) {
    await T.evaluate((at) => { if (at === 'top') openCloseJobModal('u2'); else { const m = document.getElementById('closeJobModal'); m.scrollTop = 1e5; m.firstElementChild.scrollTop = 1e5; } }, at);
    // the parts of the popup slide in for a moment: measure until they rest
    const edge = () => { const p = document.querySelector('#closeJobModal > .glass-panel'), r = p.getBoundingClientRect(), f = p.lastElementChild.getBoundingClientRect();
      return { bottom: Math.round(innerHeight - r.bottom), under: Math.round(r.bottom - f.bottom), corner: !document.elementFromPoint(r.left + 2, r.bottom - 2)?.closest('.glass-panel') }; };
    // WebKit names the button row even in the part of the corner that is cut away (a picture shows it round), so there the style is checked
    const round = () => { const cs = getComputedStyle(document.querySelector('#closeJobModal > .glass-panel')); return parseFloat(cs.borderBottomLeftRadius) >= 16 && cs.overflowY !== 'visible'; };
    let g = null;
    for (let i = 0; i < 15 && !(g && Math.abs(g.under) <= 2); i++) { await T.waitForTimeout(200); g = await T.evaluate(edge); }
    if (process.env.JT_ENGINE === 'webkit') g.corner = await T.evaluate(round);
    record(`tablet (${at}): popup ends inside the screen, buttons on its bottom edge, round corners`, g.bottom >= 8 && Math.abs(g.under) <= 2 && g.corner, JSON.stringify(g));
  }

  record('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const passed = results.filter(x => x.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
