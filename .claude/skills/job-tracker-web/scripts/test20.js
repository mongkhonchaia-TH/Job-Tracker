// Computer work page (3 columns, "ใบงานบนผังฮอลล์" look): header counters, filters, list rows, team-chat row,
// search, right panel (meter, job, people, photos), empty chat, closed-job stamp, motion only on a live close.
// Phones keep their own layout. In-memory Supabase only.
const { chromium, devices } = require('playwright');
// the needle angle is written with one decimal (rotate(-9.0deg) may come back as rotate(-9deg)), so compare the number
function needleAt(t, pct) {
  const m = /rotate\((-?[\d.]+)deg\)/.exec(t || '');
  return !!m && Math.abs(parseFloat(m[1]) - (-90 + Math.max(0, Math.min(100, pct)) * 1.8)) < 0.051;
}
const path = require('path');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}
const until = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);
const pic = (c) => 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='64' height='48'><rect width='64' height='48' fill='${c}'/></svg>`);

function seed(mock) {
  const now = Date.now();
  const min = 60000;
  const rows = [
    { id: 'hb18', booth: 'HB18', cat: 'งานเพิ่มเติม', st: 'งานเสร็จแล้ว', det: 'ปลั๊ก 3 ขา 2 จุด', ago: 34, acc: 'ช่างอาร์ม', img: 1, close: 1, notes: [['ปอน', 'กลุ่ม Counter', 'ลูกค้ารอที่บูธ'], ['ช่างอาร์ม', 'Electrical', 'ต่อให้แล้ว']] },
    { id: 'ha15', booth: 'HA15', cat: 'งานทั่วไป', st: 'กำลังทำ', det: 'สปอตไลท์ดับ 2 ดวง', ago: 22, acc: 'ช่างหนุ่ม', notes: [['ช่างหนุ่ม', 'Electrical', 'ถึงบูธแล้ว']] },
    { id: 'd42', booth: '4D2', cat: 'งานเร่งด่วน', st: 'รอรับใบงาน', det: 'เบรกเกอร์ตัด ไฟทั้งบูธดับ', ago: 41 },
    { id: 'j7', booth: 'J7', cat: 'งานนัดหมาย', st: 'รอรับใบงาน', det: 'ติดตั้งตู้ไฟ 15A', ago: 6 },
    { id: 'k11', booth: 'K11', cat: 'งานเพิ่มเติม', st: 'กำลังทำ', det: 'ขอปลั๊กพ่วงเพิ่ม 1 ชุด', ago: 12, acc: 'ช่างเอก' },
    { id: 'a3', booth: 'A3', cat: 'งานทั่วไป', st: 'ยกเลิกใบงาน', det: 'ย้ายตู้ไฟ', ago: 95 },
    { id: 'w16', booth: 'W16', cat: 'งานเร่งด่วน', st: 'กำลังทำ', det: 'ไฟรั่ว', ago: 48, acc: 'ช่างหนุ่ม' },
    { id: 'm9', booth: 'M9', cat: 'งานทั่วไป', st: 'งานเสร็จแล้ว', det: 'ติดหลอดไฟเพิ่ม', ago: 150, acc: 'ช่างเอก' }
  ];
  rows.forEach((r, i) => {
    const createdAt = now - r.ago * min;
    const data = { seqNumber: 40 - i, jobLabel: `ใบงานที่ ${40 - i}`, jobMode: 'text', booth: r.booth, category: r.cat, details: r.det,
      scheduledDate: '', scheduledTime: '', status: r.st, createdBy: 'มายด์', createdByRole: 'กลุ่ม Counter', createdAt, updatedAt: createdAt + min,
      images: r.img ? [pic('#5B6B7F')] : [], closeImages: r.close ? [pic('#2E7D5B')] : [], followUpCount: 0,
      notes: (r.notes || []).map(([s, role, t], k) => ({ sender: s, role, avatar: '', text: t, time: '10:0' + k })) };
    if (r.acc) { data.acceptedBy = r.acc; data.acceptedAt = createdAt + 3 * min; }
    if (r.st === 'งานเสร็จแล้ว') { data.completedBy = r.acc; data.completedAt = createdAt + 25 * min; data.closeNote = 'เรียบร้อย'; }
    if (r.st === 'ยกเลิกใบงาน') { data.cancelledBy = 'มายด์'; data.cancelledAt = createdAt + 5 * min; data.cancelReason = 'ลูกค้ายกเลิก'; }
    mock.db.jobs.set(r.id, { id: r.id, data, created_at: new Date(createdAt).toISOString() });
  });
}

(async () => {
  const mock = createMock({ indexPath });
  seed(mock);
  const browser = await chromium.launch();
  const errors = [];
  async function open(tag, name, role, ctxOpts, init) {
    const ctx = await browser.newContext(Object.assign({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' }, ctxOpts || {}));
    await mock.attach(ctx, tag);
    if (init) await ctx.addInitScript(init);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${tag}: ${e.message}`));
    await page.goto(mock.APP_ORIGIN + '/');
    await page.fill('#loginName', name);
    await page.selectOption('#loginRole', role);
    await page.locator('button.jt-go').first().evaluate(el => el.click());
    await page.waitForSelector('#appScreen:not(.hidden)');
    await until(page, () => document.querySelectorAll('#jobsList > [data-job-card]').length === 8);
    return page;
  }
  const A = await open('A', 'ปอน', 'กลุ่ม Counter');
  // count every stamp animation and every "switch to another job" fade from the start (a finished animation leaves no trace)
  await A.evaluate(() => {
    window.__stamps = 0; window.__cardFades = 0;
    const orig = Element.prototype.animate;
    Element.prototype.animate = function (...a) {
      if (this.classList && this.classList.contains('jt-stamp')) window.__stamps++;
      const k0 = Array.isArray(a[0]) && a[0][0];
      if (k0 && (k0.opacity === 0.45 || k0.opacity === 0.55)) window.__cardFades++;
      return orig.apply(this, a);
    };
  });
  await A.waitForTimeout(600);

  // 1) header counters: one button each, click filters the list
  const stubs = await A.evaluate(() => {
    const st = deskStats;
    const get = (k) => document.querySelector(`#deskSub .ds-stub.is-${k} b`)?.textContent.trim();
    return { total: document.querySelector('#deskSub .ds-total b')?.textContent.trim(), wait: get('wait'), doing: get('doing'), done: get('done'), late: get('late'),
      want: [st.activeBase, st.waiting, st.active, st.done, st.overdue].join(',') };
  });
  record('header shows today, waiting, doing, closed and late as buttons with the real numbers',
    [stubs.total, stubs.wait, stubs.doing, stubs.done, stubs.late].join(',') === stubs.want, JSON.stringify(stubs));
  await A.evaluate(() => document.querySelector('#deskSub .ds-stub.is-late')?.click());
  const lateFilter = await until(A, () => selectedFilter === 'ล่าช้าเกิน 30 นาที' && document.querySelectorAll('#jobsList > [data-job-card]').length === 2);
  record('clicking the late counter shows only the late jobs', lateFilter);
  const stubClicks = [];
  for (const [k, f, n] of [['wait', 'รอรับใบงาน', 2], ['doing', 'กำลังทำ', 3], ['done', 'งานเสร็จแล้ว', 2]]) {
    await A.evaluate((k) => document.querySelector(`#deskSub .ds-stub.is-${k}`)?.click(), k);
    stubClicks.push(k + ':' + await until(A, ([f, n]) => selectedFilter === f && document.querySelectorAll('#jobsList > [data-job-card]').length === n, [f, n]));
  }
  record('the waiting, doing and closed counters filter the list too', stubClicks.every(x => x.endsWith('true')), stubClicks.join(' '));
  await A.evaluate(() => selectCategory('งานทั้งหมด'));
  await until(A, () => document.querySelectorAll('#jobsList > [data-job-card]').length === 8);

  // 2) all 10 filters visible at once, no sideways scrolling; first three counts stay all / waiting / doing
  const filt = await A.evaluate(() => {
    const box = document.getElementById('categoryCards');
    const r = box.getBoundingClientRect();
    const tiles = [...box.querySelectorAll('.glass-category-tile')];
    const inside = tiles.filter(t => { const q = t.getBoundingClientRect(); return q.width > 0 && q.left >= r.left - 1 && q.right <= r.right + 1 && q.top >= r.top - 1 && q.bottom <= r.bottom + 1; }).length;
    const c = [...box.querySelectorAll('.jt-count')].slice(0, 3).map(e => e.textContent.trim()).join(',');
    return { n: tiles.length, inside, scroll: box.scrollWidth - box.clientWidth, c, want: [jobs.length, jobs.filter(j => j.status === 'รอรับใบงาน').length, jobs.filter(j => j.status === 'กำลังทำ').length].join(',') };
  });
  record('all 10 filters are fully visible without scrolling', filt.n === 10 && filt.inside === 10 && filt.scroll <= 1, JSON.stringify(filt));
  record('first three filter counts are all / waiting / doing', filt.c === filt.want, JSON.stringify(filt));
  await A.evaluate(() => [...document.querySelectorAll('#categoryCards .glass-category-tile')].find(b => b.title === 'งานนัดหมาย')?.click());
  record('a type filter works from the new layout', await until(A, () => selectedFilter === 'งานนัดหมาย' && document.querySelectorAll('#jobsList > [data-job-card]').length === 1));
  await A.evaluate(() => selectCategory('งานทั้งหมด'));
  await until(A, () => document.querySelectorAll('#jobsList > [data-job-card]').length === 8);
  // a busy event day: 3-digit counts on the status row, 2-digit on the type row, everything still inside the column
  const wide = await A.evaluate(() => {
    const box = document.getElementById('categoryCards');
    const counts = [...box.querySelectorAll('.jt-count')];
    const keep = counts.map(c => c.textContent);
    counts.forEach((c, i) => { c.textContent = i < 6 ? '128' : '99'; });
    const r = box.getBoundingClientRect();
    const tiles = [...box.querySelectorAll('.glass-category-tile')];
    const res = { out: tiles.filter(t => { const q = t.getBoundingClientRect(); return q.left < r.left - 1 || q.right > r.right + 1; }).map(t => t.title),
      clipped: tiles.filter(t => t.scrollWidth > t.clientWidth + 1).map(t => t.title), scroll: box.scrollWidth - box.clientWidth };
    counts.forEach((c, i) => { c.textContent = keep[i]; });
    return res;
  });
  record('busy-day counts (2–3 digits) still fit inside the filter column', !wide.out.length && !wide.clipped.length && wide.scroll <= 1, JSON.stringify(wide));
  // a filter with no jobs, then back to all: the rows come back as a list, not as a burst of "new job" flashes
  await until(A, () => deskIdxPrimedAt && Date.now() - deskIdxPrimedAt > 2600);
  await A.evaluate(() => selectCategory('งานแก้ไข'));
  await until(A, () => !!document.querySelector('#deskIndexList > .di-empty'));
  await A.evaluate(() => selectCategory('งานทั้งหมด'));
  await until(A, () => document.querySelectorAll('#deskIndexList .di-row').length === 8);
  const wash = await A.evaluate(() => [...document.querySelectorAll('#deskIndexList .di-row')].filter(r => r.getAnimations()
    .some(a => !(a instanceof CSSTransition) && a.effect && a.effect.getKeyframes().some(k => k.backgroundColor))).map(r => r.dataset.di));
  record('back from an empty filter: no row flashes as a new job', wash.length === 0, JSON.stringify(wash));
  // keyboard: Enter on a filter keeps the focus on that filter (the buttons are redrawn); the focus ring is drawn inside the tile
  await A.focus('#categoryCards .fk-st .glass-category-tile[title="กำลังทำ"]');
  await A.keyboard.press('Enter');
  await until(A, () => selectedFilter === 'กำลังทำ');
  await A.waitForTimeout(150);
  const kf = await A.evaluate(() => { const a = document.activeElement; return { title: a && a.title, fv: !!a && a.matches(':focus-visible'), off: a && getComputedStyle(a).outlineOffset }; });
  record('Enter on a filter keeps keyboard focus on it, ring drawn inside the tile', kf.title === 'กำลังทำ' && kf.fv && parseFloat(kf.off) < 0, JSON.stringify(kf));
  await A.evaluate(() => { document.activeElement.blur(); selectCategory('งานทั้งหมด'); });
  await until(A, () => document.querySelectorAll('#jobsList > [data-job-card]').length === 8);

  // 3) list rows: late rows say how many minutes, status word on the chip
  const rows = await A.evaluate(() => {
    const row = (id) => document.querySelector(`#deskIndexList .di-row[data-di="${id}"]`);
    const r = row('d42'), d = row('hb18');
    return { late: r && r.classList.contains('is-late'), age: r && r.querySelector('.di-age')?.textContent.trim(), st: r && r.querySelector('.di-st')?.textContent.trim(),
      doneAge: d && !!d.querySelector('.di-age'), doneSt: d && d.querySelector('.di-st')?.textContent.trim(),
      label: getComputedStyle(document.querySelector('#deskIndexList > .di-label') || document.body).display };
  });
  const ageN = parseInt(rows.age, 10);
  record('late row is marked and shows its minutes (41 นาที)', rows.late && /^\d+ นาที$/.test(rows.age || '') && ageN >= 40 && ageN <= 43 && rows.st === 'ล่าช้า', JSON.stringify(rows));
  record('closed row has no minutes and says ปิดแล้ว', rows.doneAge === false && rows.doneSt === 'ปิดแล้ว', JSON.stringify(rows));
  record('the repeated list label is hidden on the computer', rows.label === 'none', rows.label);
  // late chips, late counts and zero counts must be readable (WCAG AA 4.5:1)
  const contrast = await A.evaluate(() => {
    const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);
    const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const bg = (el) => { for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length === 3 || (c.length === 4 && c[3] > 0.9)) return c; } return [255, 255, 255]; };
    const ratio = (el) => { if (!el) return 0; const a = lum(rgb(getComputedStyle(el).color)), b = lum(bg(el)); return +((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2); };
    const zt = document.querySelector('.fk-st .glass-category-tile:not(.is-active):not(.is-late)'); zt.classList.add('is-zero');
    const r = { chip: ratio(document.querySelector('#deskIndexList .di-st.is-late')), stub: ratio(document.querySelector('#deskSub .ds-stub.is-late')),
      lateCount: ratio(document.querySelector('.fk-st .is-late .jt-count')), zero: ratio(zt.querySelector('.jt-count')), meter: ratio(document.querySelector('#deskInfo .dm-read .is-late.is-on b')) };
    zt.classList.remove('is-zero');
    return r;
  });
  record('late chips, late counts and zero counts are easy to read (contrast 4.5:1 or more)', Object.values(contrast).every(v => v >= 4.5), JSON.stringify(contrast));

  // 4) team chat row: the newest item is a late alert, so it says so (not "no messages")
  const pin = await until(A, () => getChatRenderList().length > 0);
  const pinText = await A.evaluate(() => document.querySelector('#deskPinned .di-prev')?.textContent.trim());
  record('team chat row shows the late alert as its latest message', pin && pinText === 'เตือนงานช้า: บูธ 4D2 ล่าช้าเกิน 30 นาที', pinText);

  // 5) search: ✕ only when there is text, "/" key-cap while empty, "/" jumps to the search box
  const srch = async () => A.evaluate(() => {
    const i = document.getElementById('searchInput');
    const x = i.parentNode.querySelector('button[aria-label="ล้างคำค้นหา"]');
    const k = i.parentNode.querySelector('kbd.jt-kbd');
    return { x: getComputedStyle(x).display, k: k ? getComputedStyle(k).display : 'missing' };
  });
  const s0 = await srch();
  await A.fill('#searchInput', 'HB');
  const s1 = await srch();
  record('search ✕ hidden while empty, shown after typing; key-cap the other way round', s0.x === 'none' && s0.k !== 'none' && s0.k !== 'missing' && s1.x !== 'none' && s1.k === 'none', JSON.stringify({ s0, s1 }));
  await A.evaluate(() => { const i = document.getElementById('searchInput'); i.value = ''; i.blur(); scheduleRenderJobs(true); });
  await A.evaluate(() => document.body.focus());
  await A.keyboard.press('/');
  const slash = await A.evaluate(() => ({ id: document.activeElement && document.activeElement.id, v: document.getElementById('searchInput').value }));
  record('pressing / jumps to the search box without typing a slash', slash.id === 'searchInput' && slash.v === '', JSON.stringify(slash));
  // the open job's own message box (the team chat box is hidden on a computer until the team chat is opened)
  // (a job being worked on has its message box showing; blur the search box first so a missed focus cannot type into it)
  await A.evaluate(() => { document.activeElement && document.activeElement.blur(); openDeskJob('ha15');
    const c = [...document.querySelectorAll('#jobsList > .is-open .jt-note-bar input')].find(i => i.getClientRects().length > 0);
    c.setAttribute('data-t', 'slash'); c.value = ''; });
  await A.focus('[data-t="slash"]');
  await A.keyboard.press('/');
  const slash2 = await A.evaluate(() => { const c = document.querySelector('[data-t="slash"]'); return { same: document.activeElement === c, v: c.value }; });
  record('/ still types normally inside another box', slash2.same && slash2.v === '/', JSON.stringify(slash2));
  await A.evaluate(() => { const c = document.querySelector('[data-t="slash"]'); c.value = ''; c.removeAttribute('data-t'); c.blur(); });

  // Thai keyboard: the same key sends "ฝ" (code Slash); Shift+that key is not the shortcut
  const thai = await A.evaluate(() => {
    const i = document.getElementById('searchInput'); i.blur(); document.body.focus();
    const key = (o) => { const e = new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, o)); document.body.dispatchEvent(e); return e.defaultPrevented; };
    const shift = key({ key: 'ฦ', code: 'Slash', shiftKey: true });
    const shiftFocus = document.activeElement === i;
    const plain = key({ key: 'ฝ', code: 'Slash' });
    const r = { shift, shiftFocus, plain, focus: document.activeElement === i };
    i.blur(); return r;
  });
  record('"/" also works in Thai keyboard mode (the ฝ key); Shift+that key does nothing', thai.plain && thai.focus && !thai.shift && !thai.shiftFocus, JSON.stringify(thai));
  // "/" does nothing while the profile menu or the print report is open
  const guard = await A.evaluate(() => {
    const i = document.getElementById('searchInput'); i.blur(); document.body.focus();
    const key = () => { const e = new KeyboardEvent('keydown', { key: '/', code: 'Slash', bubbles: true, cancelable: true }); document.body.dispatchEvent(e); return e.defaultPrevented || document.activeElement === i; };
    toggleAvatarMenu(true);
    const menuOpen = !document.getElementById('avatarMenu').classList.contains('hidden');
    const menu = key(); toggleAvatarMenu(false); i.blur();
    const rp = document.createElement('div'); rp.id = 'printReport'; document.body.appendChild(rp);
    const report = key(); rp.remove(); i.blur();
    return { menuOpen, menu, report };
  });
  record('"/" is ignored while the profile menu or the print report is open', guard.menuOpen && !guard.menu && !guard.report, JSON.stringify(guard));
  // clearing the search brings the rows back quietly (old rows must not flash like a new job)
  await until(A, () => deskIdxPrimedAt && Date.now() - deskIdxPrimedAt > 2600);
  await A.fill('#searchInput', 'HB');
  await until(A, () => document.querySelectorAll('#deskIndexList .di-row').length < 8);
  await A.fill('#searchInput', '');
  await until(A, () => document.querySelectorAll('#deskIndexList .di-row').length === 8);
  // (the selected row's own 0.14 s highlight fade is fine; a script animation on a row is the "new job" flash)
  const flash = await A.evaluate(() => [...document.querySelectorAll('#deskIndexList .di-row')].flatMap(r => r.getAnimations().map(a => `${r.dataset.di}:${a.constructor.name}:${a.transitionProperty || ''}`)));
  record('clearing the search brings rows back without the new-job flash', !flash.some(a => /:Animation:/.test(a)), JSON.stringify(flash));
  await A.evaluate(() => document.getElementById('searchInput').blur());
  // a booked job whose time has not come yet: its minutes appear by themselves once the time passes (5-second tick)
  await A.evaluate(() => {
    const j = jobs.find(x => x.id === 'j7'); window.__keepJ7 = [j.scheduledDate, j.scheduledTime];
    const d = new Date(Date.now() + 2 * 3600000), p = (n) => String(n).padStart(2, '0');
    j.scheduledDate = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; j.scheduledTime = `${p(d.getHours())}:${p(d.getMinutes())}`;
    scheduleRenderJobs(true);
  });
  await A.waitForTimeout(400);
  const booked = await A.evaluate(() => {
    const j = jobs.find(x => x.id === 'j7');
    const el = document.querySelector('#deskIndexList .di-row[data-di="j7"] [data-age]');
    const r = { before: el ? el.textContent : null, base: !!el && Number(el.dataset.age) === getJobTimerBaseEpoch(j) };
    // pretend the booked time was 3 minutes ago: the page's own 5-second tick must fill the minutes in
    if (el) { el.setAttribute('data-t', 'age'); el.dataset.age = String(Date.now() - 3 * 60000); }
    return r;
  });
  const ticked = await until(A, () => document.querySelector('[data-t="age"]')?.textContent === '3 นาที', null, 6500);
  await A.evaluate(() => { const j = jobs.find(x => x.id === 'j7'); [j.scheduledDate, j.scheduledTime] = window.__keepJ7; scheduleRenderJobs(true); });
  record('a booked job shows no minutes before its time; the 5-second tick fills them in once it passes', booked.before === '' && booked.base && ticked, JSON.stringify({ booked, ticked }));
  await A.waitForTimeout(300);
  // buttons keep their pressed-key look on hover (no floating shadow); a right-panel tile goes down 1px while held
  await A.evaluate(() => openDeskJob('hb18'));
  await A.waitForTimeout(200);
  const nb = await A.locator('#deskNewJobBtn').boundingBox();
  await A.mouse.move(nb.x + nb.width / 2, nb.y + nb.height / 2);
  await A.waitForTimeout(400);
  const hov = await A.evaluate(() => { const cs = getComputedStyle(document.getElementById('deskNewJobBtn')); return { sh: cs.boxShadow, tr: cs.translate }; });
  const tb = await A.locator('#deskInfo .dinf-tiles button').first().boundingBox();
  await A.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2);
  await A.mouse.down();
  await A.waitForTimeout(400);
  const press = await A.evaluate(() => getComputedStyle(document.querySelector('#deskInfo .dinf-tiles button')).translate);
  await A.mouse.move(5, 5); // let go somewhere else, so nothing is clicked
  await A.mouse.up();
  record('hovered header button keeps its own shine and does not lift; a held tile presses down 1px', /inset/.test(hov.sh) && /0px 8px 26px/.test(hov.sh) && (hov.tr === 'none' || hov.tr === '0px') && press === '0px 1px', JSON.stringify({ hov, press }));

  // 6) right panel: meter matches today's numbers, selected job with booth label, people and photos
  await A.evaluate(() => openDeskJob('hb18'));
  await A.waitForTimeout(300);
  const info = await A.evaluate(() => {
    const st = deskStats, box = document.getElementById('deskInfo');
    const n = box.querySelector('.dm-needle');
    return { needle: n && n.style.transform, pct: st.completionPct,
      read: [...box.querySelectorAll('.dm-read b')].map(b => b.textContent.trim()).join(','), wantRead: [st.waiting, st.active, st.overdue].join(','),
      sum: box.querySelector('.dm-sum b')?.textContent.trim(), done: String(st.done),
      dymo: box.querySelector('.dinf-job .dinf-dymo')?.textContent.trim(), people: box.querySelectorAll('.dinf-person').length, photos: box.querySelectorAll('.dinf-ph img').length };
  });
  record('meter needle points at the closed-today percentage', needleAt(info.needle, info.pct), JSON.stringify(info));
  record('meter readouts and total match today', info.read === info.wantRead && info.sum === info.done, JSON.stringify(info));
  record('selected job shows booth label, 2 people and 2 photos', info.dymo === 'HB18' && info.people === 2 && info.photos === 2, JSON.stringify(info));

  // 7) closed job: stamp shows, no animation on first view; no empty-chat note when there is chat
  const stamp = await A.evaluate(() => {
    const card = document.querySelector('#jobsList > .is-open');
    const s = card && card.querySelector('.jt-stamp');
    return { id: card && card.getAttribute('data-job-card'), text: s && s.textContent.trim(), shown: !!s && getComputedStyle(s).display !== 'none',
      anim: s ? s.getAnimations().length : -1, empty: !!card.querySelector('.jt-chat-empty:not([hidden])') && getComputedStyle(card.querySelector('.jt-chat-empty')).display !== 'none' };
  });
  record('closed job shows the "ปิดงานแล้ว" stamp, still (no animation) when just opened', stamp.id === 'hb18' && stamp.text === 'ปิดงานแล้ว' && stamp.shown && stamp.anim === 0, JSON.stringify(stamp));
  record('job with chat has no empty-chat note', stamp.empty === false, JSON.stringify(stamp));
  await A.evaluate(() => openDeskJob('a3'));
  await A.waitForTimeout(200);
  const cancelStamp = await A.evaluate(() => document.querySelector('#jobsList > .is-open .jt-stamp')?.textContent.trim());
  record('cancelled job shows the "ยกเลิก" stamp', cancelStamp === 'ยกเลิก', cancelStamp);
  // the stamp never sits on top of words: a long close note (and a long cancel line) at the narrowest computer width
  await A.setViewportSize({ width: 1280, height: 800 });
  const covers = await A.evaluate(async () => {
    const hb = jobs.find(x => x.id === 'hb18'), a3 = jobs.find(x => x.id === 'a3');
    const keep = [hb.closeNote, a3.cancelReason, a3.cancelledBy];
    hb.closeNote = 'เดินสายใหม่จากตู้ย่อย B2 ไปหลังเคาน์เตอร์ ติดปลั๊ก 3 ขา 2 จุด ทดสอบไฟแล้วปกติ ย้ายสปอตไลท์ 2 ดวงไปฝั่งทางเดินตามที่ลูกค้าขอ เก็บสายเรียบร้อย';
    a3.cancelReason = 'ลูกค้าแจ้งว่าย้ายบูธไปอีกฮอลล์ ไม่ต้องย้ายตู้ไฟแล้ว ให้ยกเลิกทั้งหมด'; a3.cancelledBy = 'คุณมายด์ เคาน์เตอร์หน้า';
    const hit = (id) => {
      openDeskJob(id);
      const box = document.querySelector('#jobsList > .is-open .jt-closebox');
      const st = box && box.querySelector('.jt-stamp');
      if (!st) return 'no stamp';
      const s = st.getBoundingClientRect();
      const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      const words = [];
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (st.contains(n) || !n.textContent.trim()) continue;
        const r = document.createRange(); r.selectNodeContents(n);
        for (const q of r.getClientRects()) if (q.right > s.left && q.left < s.right && q.bottom > s.top && q.top < s.bottom) words.push(n.textContent.trim().slice(0, 20));
      }
      return words;
    };
    scheduleRenderJobs(true);
    await new Promise(r => setTimeout(r, 300));
    const res = { done: hit('hb18'), cancel: hit('a3') };
    [hb.closeNote, a3.cancelReason, a3.cancelledBy] = keep;
    scheduleRenderJobs(true);
    return res;
  });
  await A.setViewportSize({ width: 1440, height: 900 });
  await A.waitForTimeout(300);
  record('the stamp does not cover any words of a long close note or cancel line (1280 wide)', Array.isArray(covers.done) && !covers.done.length && Array.isArray(covers.cancel) && !covers.cancel.length, JSON.stringify(covers));
  const openStamps = await A.evaluate(() => window.__stamps);
  record('opening closed and cancelled jobs never plays the stamp', openStamps === 0, String(openStamps));

  // 8) job without chat: quiet note telling where to type
  await A.evaluate(() => openDeskJob('d42'));
  await A.waitForTimeout(200);
  const empty = await A.evaluate(() => {
    const e = document.querySelector('#jobsList > .is-open .jt-chat-empty');
    return e ? { shown: getComputedStyle(e).display !== 'none', text: e.textContent.replace(/\s+/g, ' ').trim() } : null;
  });
  record('job without chat shows where to type', !!empty && empty.shown && empty.text.includes('ยังไม่มีข้อความหน้างาน') && empty.text.includes('Ctrl+V'), JSON.stringify(empty));

  // 9) team chat open: right panel shows who is online, the job row keeps only a faint mark; back again on close
  await A.evaluate(() => toggleLineChat(true));
  await A.waitForTimeout(300);
  const chatOpen = await A.evaluate(() => ({ cls: document.body.classList.contains('dk-chat'), job: !!document.querySelector('#deskInfo .dinf-job'),
    online: document.getElementById('deskInfo').textContent.includes('ออนไลน์ตอนนี้'), teamSel: !!document.querySelector('#deskPinned .di-row.is-sel') }));
  record('team chat open: right panel lists who is online instead of the job', chatOpen.cls && !chatOpen.job && chatOpen.online && chatOpen.teamSel, JSON.stringify(chatOpen));
  await A.evaluate(() => toggleLineChat(false));
  await A.waitForTimeout(300);
  const chatClosed = await A.evaluate(() => ({ cls: document.body.classList.contains('dk-chat'), job: document.querySelector('#deskInfo .dinf-job .dinf-dymo')?.textContent.trim() }));
  record('team chat closed: the job comes back', !chatClosed.cls && chatClosed.job === '4D2', JSON.stringify(chatClosed));

  // 10) live close on another device: stamp drops in once, meter needle turns without being rebuilt
  await A.evaluate(() => openDeskJob('k11'));
  await A.waitForTimeout(3000); // past the first-load quiet time
  const before = await A.evaluate(() => { const n = document.querySelector('#deskInfo .dm-needle'); n.__keep = 1; return { t: n.style.transform, pct: deskStats.completionPct }; });
  const B = await open('B', 'ช่างเอก', 'Electrical');
  await B.evaluate(() => { openCloseJobModal('k11'); document.getElementById('closeJobNote').value = 'เรียบร้อย'; confirmCloseJob(); });
  const stampedIn = await until(A, () => { const s = document.querySelector('#jobsList > [data-job-card="k11"].is-open .jt-stamp'); return !!s && s.getAnimations().length > 0; }, null, 10000);
  await A.waitForTimeout(400);
  const live = await A.evaluate(() => {
    const s = document.querySelector('#jobsList > [data-job-card="k11"].is-open .jt-stamp');
    const n = document.querySelector('#deskInfo .dm-needle');
    return { stamp: s && s.textContent.trim(), same: !!n && n.__keep === 1, t: n && n.style.transform, pct: deskStats.completionPct,
      chip: document.querySelector('#deskIndexList .di-row[data-di="k11"] .di-st')?.textContent.trim() };
  });
  record('a job closed on another device stamps in on this screen', stampedIn && live.stamp === 'ปิดงานแล้ว', JSON.stringify(live));
  record('meter needle moves to the new percentage without being rebuilt', live.same && live.pct > before.pct && needleAt(live.t, live.pct), JSON.stringify({ before, live }));
  record('the row chip switches to ปิดแล้ว', live.chip === 'ปิดแล้ว', JSON.stringify(live));

  // a job closed while the team chat covers the middle: nothing stamps behind the chat
  await A.evaluate(() => { window.__stamps = 0; openDeskJob('ha15'); toggleLineChat(true); });
  await A.waitForTimeout(300);
  await B.evaluate(() => { openCloseJobModal('ha15'); document.getElementById('closeJobNote').value = 'เรียบร้อย'; confirmCloseJob(); });
  const hidClosed = await until(A, () => document.querySelector('#deskIndexList .di-row[data-di="ha15"] .di-st')?.textContent.trim() === 'ปิดแล้ว', null, 10000);
  await A.waitForTimeout(600);
  const behind = await A.evaluate(() => window.__stamps);
  record('a job closed while the team chat is open does not stamp behind the chat', hidClosed && behind === 0, JSON.stringify({ hidClosed, behind }));
  await A.evaluate(() => toggleLineChat(false));

  // a message from another device on the job being viewed: the middle column and right panel do not blink
  await A.evaluate(() => openDeskJob('w16'));
  await A.waitForTimeout(400);
  await A.evaluate(() => { window.__cardFades = 0; });
  await B.evaluate(() => { openDeskJob('w16'); const i = document.getElementById('noteInput_w16'); i.value = 'เปลี่ยนเบรกเกอร์แล้ว'; addPostSubmitNote('w16'); });
  const noteIn = await until(A, () => ((document.querySelector('#jobsList > [data-job-card="w16"].is-open') || {}).textContent || '').includes('เปลี่ยนเบรกเกอร์แล้ว'), null, 10000);
  await A.waitForTimeout(400);
  const blinks = await A.evaluate(() => window.__cardFades);
  record('a message from another device does not make the open job blink', noteIn && blinks === 0, JSON.stringify({ noteIn, blinks }));

  // another device cancels the job being viewed: the "ยกเลิก" stamp drops in once
  await A.evaluate(() => { openDeskJob('j7'); window.__stamps = 0; });
  await A.waitForTimeout(300);
  await B.evaluate(() => { openCancelJobModal('j7'); document.getElementById('cancelJobReason').value = 'ลูกค้ายกเลิก'; confirmCancelJob(); });
  const cancelIn = await until(A, () => document.querySelector('#jobsList > [data-job-card="j7"].is-open .jt-stamp')?.textContent.trim() === 'ยกเลิก' && window.__stamps === 1, null, 10000);
  record('a job cancelled on another device stamps "ยกเลิก" in on this screen', cancelIn, String(await A.evaluate(() => window.__stamps)));

  // 11) phone: own layout, none of the computer pieces show
  const P = await open('P', 'แพร', 'กลุ่ม Counter', Object.assign({}, devices['iPhone 13'], { serviceWorkers: 'block' }));
  await P.fill('#searchInput', 'ไม่มีบูธนี้'); // phones show ✕ only while there is something to clear
  const phone = await P.evaluate(() => {
    const box = document.getElementById('categoryCards');
    const vis = (sel) => [...document.querySelectorAll(sel)].some(e => getComputedStyle(e).display !== 'none' && e.getClientRects().length);
    return { pill: !!box.querySelector('.jt-pill'), seg: !!box.querySelector('.fk-st'), tiles: box.querySelectorAll('.glass-category-tile').length,
      stamp: vis('.jt-stamp'), empty: vis('.jt-chat-empty'), kbd: vis('kbd.jt-kbd'), x: getComputedStyle(document.querySelector('#searchInput + button')).display };
  });
  await P.fill('#searchInput', '');
  record('phone keeps the sliding filter chips', phone.pill && !phone.seg && phone.tiles === 10, JSON.stringify(phone));
  record('phone shows no stamp, empty-chat note or key-cap; search ✕ shows while typing', !phone.stamp && !phone.empty && !phone.kbd && phone.x !== 'none', JSON.stringify(phone));

  // visitors cannot type, so their empty-chat note only says there is no message yet; a Mac says ⌘V
  const V = await open('V', 'วิว', 'ผู้เยี่ยมชม');
  const vis = await V.evaluate(() => { openDeskJob('d42'); const e = document.querySelector('#jobsList > .is-open .jt-chat-empty'); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; });
  record("a visitor's empty-chat note has no typing instruction", !!vis && vis.includes('ยังไม่มีข้อความหน้างาน') && !vis.includes('พิมพ์') && !vis.includes('V'), vis);
  const M = await open('M', 'มาย', 'กลุ่ม Counter', null, () => Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'MacIntel' }));
  const mac = await M.evaluate(() => { openDeskJob('d42'); return document.querySelector('#jobsList > .is-open .jt-chat-empty')?.textContent || null; });
  record('on a Mac the empty-chat note says ⌘V', !!mac && mac.includes('⌘V') && !mac.includes('Ctrl'), mac);

  // a touch screen at computer size: filters and header counters can be tapped 44px tall (tap 21px above and below the middle)
  const T = await open('T', 'ต้น', 'กลุ่ม Counter', { hasTouch: true });
  // the page slides in after login (header, columns); measure once every finite animation has finished
  await until(T, () => !document.getAnimations().some(a => a.playState === 'running' && isFinite(a.effect && a.effect.getComputedTiming().endTime)), null, 10000);
  const touch = await T.evaluate(() => {
    const hit = (sel) => [...document.querySelectorAll(sel)].filter(e => e.getClientRects().length).map(e => {
      const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const miss = [y - 21, y + 21].map(yy => document.elementFromPoint(x, yy)).filter(t => !t || (t !== e && !e.contains(t)));
      return miss.length ? miss.map(t => t ? `${t.tagName}.${[...t.classList].slice(0, 2).join('.')}` : 'none').join('+') + `@${Math.round(x)},${Math.round(y)}` : true;
    });
    return { coarse: matchMedia('(pointer: coarse)').matches, st: hit('.fk-st .glass-category-tile'), ty: hit('.fk-ty .glass-category-tile'), stub: hit('#deskSub .ds-stub') };
  });
  const allHit = (a) => a.length > 0 && a.every(x => x === true);
  record('touch screen at computer size: filters and header counters are 44px tap targets', touch.coarse && allHit(touch.st) && allHit(touch.ty) && allHit(touch.stub), JSON.stringify(touch));

  // 12) reduced motion: needle has no transition, nothing animates
  const R = await open('R', 'รุ้ง', 'กลุ่ม Counter', { reducedMotion: 'reduce' });
  const red = await R.evaluate(() => { openDeskJob('hb18'); const n = document.querySelector('#deskInfo .dm-needle'); return { tr: n ? getComputedStyle(n).transitionDuration : 'missing' }; });
  record('reduced motion: meter needle does not swing', red.tr === '0s', JSON.stringify(red));

  record('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const failed = results.filter(r => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
