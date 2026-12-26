// Computer page (1280 px and wider) = the phone page on a big screen: same greeting, search, chips, cards and bottom menu.
// Cards stand in 2-3 columns, the Counter form stays at the left, team chat is a panel at the right that covers nothing.
// Also: columns stay put while someone types, a new job, a closed job, jump to a far job, keyboard, phone <-> computer width.
// In-memory Supabase only.
const { chromium, devices } = require('playwright');
const path = require('path');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}
const J = JSON.stringify;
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


// where every job card stands on the page
const wallOf = (page) => page.evaluate(() => {
  const cards = [...document.querySelectorAll('#jobsList > [data-job-card]')].map(e => { const r = e.getBoundingClientRect(); return { id: e.getAttribute('data-job-card'), x: Math.round(r.left), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height) }; });
  const xs = [...new Set(cards.map(c => c.x))].sort((a, b) => a - b);
  const gaps = []; let overlap = 0;
  xs.forEach(x => { const col = cards.filter(c => c.x === x).sort((a, b) => a.y - b.y); col.forEach((c, i) => { if (i) { const g = c.y - col[i - 1].y - col[i - 1].h; gaps.push(g); if (g < 0) overlap++; } }); });
  return { cols: xs.length, cards, first: cards.slice(0, xs.length).map(c => c.id), firstRow: cards.slice(0, xs.length).every((c, i) => c.x === xs[i] && Math.abs(c.y - cards[0].y) <= 1), overlap, gapMin: Math.min(...gaps), gapMax: Math.max(...gaps),
    side: document.documentElement.scrollWidth - document.documentElement.clientWidth, minW: Math.min(...cards.map(c => c.w)) };
});
const brief = (w) => J({ ...w, cards: undefined });
const tidy = (w) => w.overlap === 0 && w.side <= 0 && (w.cards.length <= w.cols || (w.gapMin >= 13 && w.gapMax <= 21));
const box = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) }; }, sel);
const apart = (a, b) => !a || !b || a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t;

(async () => {
  const mock = createMock({ indexPath });
  seed(mock);
  const browser = await chromium.launch();
  const errors = [];
  // room kept for the scrollbar: on the work page only (else the login page stands a little to the left)
  const gutter = (page) => page.evaluate(() => getComputedStyle(document.documentElement).scrollbarGutter), loginGutter = [];
  async function open(tag, name, role, ctxOpts, m = mock, count = 8) {
    const ctx = await browser.newContext(Object.assign({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' }, ctxOpts || {}));
    await m.attach(ctx, tag);
    await ctx.addInitScript(() => { try { localStorage.setItem('jt_push_banner_dismissed', '1'); } catch (e) {} });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${tag}: ${e.message}`));
    await page.goto(m.APP_ORIGIN + '/');
    loginGutter.push(await gutter(page));
    await page.fill('#loginName', name);
    await page.selectOption('#loginRole', role);
    await page.locator('button.jt-go').first().evaluate(el => el.click());
    await page.waitForSelector('#appScreen:not(.hidden)');
    await until(page, (n) => document.querySelectorAll('#jobsList > [data-job-card]').length === n, count, 15000);
    return page;
  }
  // the late-job popup may come up at any time: put it away before using the mouse
  const quiet = (page) => page.evaluate(() => { for (let i = 0; i < 30; i++) { const b = document.querySelector('#persistentAlertModal:not(.hidden) button'); if (!b) break; b.click(); } document.getElementById('toastContainer').innerHTML = ''; });
  const [A, E, P] = await Promise.all([open('A', 'ปอน', 'กลุ่ม Counter'), open('E', 'ช่างหนุ่ม', 'Electrical'),
    open('P', 'ช่างหนุ่ม', 'Electrical', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })]);
  await A.waitForTimeout(2600);
  await Promise.all([quiet(A), quiet(E), quiet(P)]);

  // ---------- 1) same parts as the phone ----------
  const parts = (page) => page.evaluate(() => {
    const seen = (s) => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0; };
    return { hello: seen('#heroToday .ph-head') && document.querySelector('#heroToday .ph-head').innerText.replace(/\s+/g, ' ').trim(), line: seen('.ph-line .ph-star'), search: seen('#phAsk #searchInput'), chips: seen('#categoryCards.jt-chips'),
      cards: document.querySelectorAll('#jobsList > .job-slot > .ph-card').length, menu: seen('#mobileTabBar'), hall: seen('#phTools #btnHall3d'), full: seen('#phTools #btnFullscreen'),
      board: seen('#glassyStatsSection') && document.querySelector('#glassyStatsSection').getBoundingClientRect().top > document.getElementById('jobsList').getBoundingClientRect().bottom - 1,
      menuText: [...document.querySelectorAll('#mobileTabBar button')].filter(b => b.getClientRects().length).map(b => b.innerText.trim()).join() };
  });
  const [pE, pP] = [await parts(E), await parts(P)];
  record('the computer page has every part of the phone page: greeting, line, search, chips, cards, bottom menu, leaderboard last', J(pE) === J(pP) && pE.cards === 8 && pE.menu && pE.board, J([pE, pP]));
  record('nothing of the old 3-column page is left', await E.evaluate(() => !document.querySelector('#deskNav, #deskIndex, #deskInfo, #deskTitleRow, #deskScrim, .jt-desk-only') && typeof isDeskLayout === 'undefined'));
  const words = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#jobsList > [data-job-card]')].map(e => { const c = e.cloneNode(true); c.querySelectorAll('.jt-swipe-hint, [data-timer-base], .swipe-reveal').forEach(x => x.remove()); return [e.getAttribute('data-job-card'), c.textContent.replace(/\s+/g, ' ').trim() + '|' + [...c.querySelectorAll('button, label')].length]; })));
  const [wE, wP] = [await words(E), await words(P)];
  const diff = Object.keys(wP).filter(k => wP[k] !== wE[k]);
  record('every card says the same and has the same buttons as on the phone', Object.keys(wE).length === 8 && diff.length === 0, J(diff.map(k => [wE[k], wP[k]]).slice(0, 1)));
  record('cards are in the same order as on the phone', Object.keys(wE).join() === Object.keys(wP).join());

  // ---------- 2) columns by width, nothing sideways, nothing over each other ----------
  const want = { E: { 1280: 2, 1366: 3, 1440: 3, 1920: 3, 2560: 3 }, A: { 1280: 2, 1366: 2, 1440: 2, 1920: 3, 2560: 3 } };
  const wide = async (page, who, chat) => {
    const out = [];
    for (const w of [1280, 1366, 1440, 1920, 2560]) {
      await page.setViewportSize({ width: w, height: w === 1366 ? 768 : 900 });
      await page.waitForTimeout(260);
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      const v = await wallOf(page), form = await box(page, '#createJobSection'), menu = await box(page, '#mobileTabBar > div'), panel = chat ? await box(page, '#lineChatWidget') : null, list = await box(page, '#jobsList');
      const ok = tidy(v) && v.firstRow && (chat || v.cols === want[who][w]) && apart(menu, form) && apart(menu, panel) && apart(form, panel) && apart(list, panel) && apart(list, form) && (!chat || (panel && panel.t <= 20 && panel.b >= (w === 1366 ? 768 : 900) - 20)) && v.minW >= 360;
      out.push(ok ? '' : `${w}: ${brief(v)} ${J({ form, menu, panel, list })}`);
    }
    return out.filter(Boolean);
  };
  const [wideE, wideA] = await Promise.all([wide(E, 'E'), wide(A, 'A')]);
  record('Electrical: 2-3 columns from 1280 to 2560 px, in list order, no card over another, nothing sideways', !wideE.length, wideE.join(' ; '));
  record('Counter: form at the left, 2-3 columns beside it, menu covers neither', !wideA.length, wideA.join(' ; '));
  await Promise.all([E.evaluate(() => toggleLineChat(true)), A.evaluate(() => toggleLineChat(true))]);
  await A.waitForTimeout(500);
  const [chatE, chatA] = await Promise.all([wide(E, 'E', true), wide(A, 'A', true)]);
  record('team chat open: a full-height panel at the right, the page moves over and nothing is covered', !chatE.length && !chatA.length, [...chatE, ...chatA].join(' ; '));
  await Promise.all([E, A].map(p => p.setViewportSize({ width: 1440, height: 900 })));
  const typed = await A.evaluate(async () => { const r = document.getElementById('chatMessagesBox').getBoundingClientRect(), i = document.getElementById('chatInput').getBoundingClientRect(); return { box: Math.round(r.height), below: Math.round(innerHeight - i.bottom) }; });
  record('team chat panel: tall message area, the message box at its bottom', typed.box > 450 && typed.below > 0 && typed.below < 60, J(typed));

  // ---------- 3) chat is remembered on this computer, closed at the first visit ----------
  const N = await open('N', 'ช่างใหม่', 'Electrical');
  const firstOpen = await N.evaluate(() => isChatExpanded);
  await N.evaluate(() => toggleLineChat(true));
  await N.reload();
  await until(N, () => document.querySelectorAll('#jobsList > [data-job-card]').length === 8);
  const again = await N.evaluate(() => isChatExpanded && document.body.classList.contains('chat-open'));
  record('chat: closed at the first visit, then stays as this computer left it', !firstOpen && again, J([firstOpen, again]));
  await N.context().close();
  await quiet(E);
  await E.locator('#mobileTabBar [data-tabfx="chat"]').click();
  const shut = await until(E, () => !document.querySelector('#lineChatWidget').getClientRects().length && !document.body.classList.contains('chat-open'), null, 3000);
  record('the chat button of the menu closes the panel again', shut);
  await A.evaluate(() => toggleLineChat(false));
  await A.waitForTimeout(400);

  // ---------- 4) the form ----------
  const reach = async (h, w = 1366) => {
    await A.setViewportSize({ width: w, height: h });
    const out = [];
    for (const top of [0, 1200]) {
      await A.evaluate((top) => scrollTo({ top, behavior: 'instant' }), top);
      await A.waitForTimeout(150);
      const r = await A.evaluate(async () => { const s = document.getElementById('createJobSection'), b = document.getElementById('submitJobBtn'); if (scrollY > 300) s.scrollTop = 1e4; await new Promise(r => setTimeout(r, 60)); const p = s.getBoundingClientRect(), q = b.getBoundingClientRect(), hit = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); const o = { y: Math.round(scrollY), top: Math.round(p.top), seen: q.bottom <= innerHeight && q.top >= 0 && (hit === b || b.contains(hit)) }; s.scrollTop = 0; return o; });
      out.push(r);
    }
    return out;
  };
  await A.evaluate(() => { [...document.querySelectorAll('#categoryPillsContainer button')].find(b => b.textContent.includes('งานนัดหมาย')).click(); });
  const f768 = await reach(768), f620 = await reach(620);
  // photo form with a photo already chosen, on an even smaller window
  await A.evaluate((src) => { setJobMode('photo'); newJobImages = [src, src, src]; renderImagePreviews('new'); }, 'data:image/svg+xml;utf8,' + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='40' height='30'><rect width='40' height='30' fill='#3A6B58'/></svg>"));
  const fPhoto = await reach(600, 1280);
  await A.evaluate(() => { newJobImages = []; renderImagePreviews('new'); setJobMode('text'); });
  record('photo form with an appointment on a 1280x600 window: its send button can be reached too', fPhoto.every(f => f.top >= 0 && f.seen || f.y < 300) && fPhoto[1].seen, J(fPhoto));
  record('form (appointment, the longest one) stays in view while the jobs scroll; its send button can be reached on a low screen', [f768, f620].every(f => f[1].y > 300 && f[1].top >= 0 && f[1].top <= 40 && f[1].seen), J([f768, f620]));
  const dates = await A.evaluate(() => [...document.querySelectorAll('#createJobSection input[type=date], #createJobSection input[type=time]')].map(e => { const s = getComputedStyle(e), c = document.createElement('canvas').getContext('2d'); c.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`; return { type: e.type, room: Math.round(e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)), need: Math.round(c.measureText(e.type === 'date' ? '28/12/2026' : '00:00 AM').width + 26) }; }));
  record('appointment: the whole date and time fit', dates.length === 2 && dates.every(d => d.room >= d.need), J(dates));
  await A.evaluate(() => { [...document.querySelectorAll('#categoryPillsContainer button')].find(b => b.textContent.includes('งานทั่วไป')).click(); });
  await A.setViewportSize({ width: 1440, height: 900 });
  await A.evaluate(() => scrollTo({ top: 900, behavior: 'instant' }));
  await A.waitForTimeout(200);
  const y0 = await A.evaluate(() => Math.round(scrollY));
  await quiet(A);
  await A.locator('#tabNewJobBtn').click();
  await A.waitForTimeout(700);
  const plus = await A.evaluate(() => ({ y: Math.round(scrollY), id: document.activeElement.id }));
  record('menu "send job": the cursor goes into the form and the jobs stay where they are', plus.id === 'jobDetails' && Math.abs(plus.y - y0) <= 20, J([y0, plus]));
  await A.evaluate(() => { document.activeElement.blur(); scrollTo({ top: 0, behavior: 'instant' }); });

  // ---------- 5) filters and search ----------
  const chips = await A.evaluate(() => { const c = [...document.querySelectorAll('#categoryCards .glass-category-tile')]; return { n: c.length, out: c.filter(b => { const r = b.getBoundingClientRect(), h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !(h && b.contains(h)) || b.scrollWidth > b.clientWidth + 1; }).map(b => b.innerText.trim()) }; });
  record('all 10 filters are fully visible without scrolling', chips.n === 10 && !chips.out.length, J(chips));
  const chipLook = async (label) => {
    await quiet(A);
    await A.locator('#categoryCards .glass-category-tile', { hasText: label }).first().click();
    await A.waitForTimeout(500);
    return A.evaluate((label) => { const b = [...document.querySelectorAll('#categoryCards .glass-category-tile')].find(x => x.textContent.includes(label)), s = getComputedStyle(b), pill = document.querySelector('#categoryCards .jt-pill'), r = b.getBoundingClientRect(), p = pill && pill.getClientRects().length ? pill.getBoundingClientRect() : null;
      const white = /rgb\(23[0-9], 24[0-9], 255\)/.test(s.backgroundColor) || (p && Math.abs(p.left - r.left) < 2 && Math.abs(p.top - r.top) < 4 && Math.abs(p.width - r.width) < 3);
      return { active: b.classList.contains('is-active'), white: !!white, title: document.getElementById('listTitle').textContent, shown: document.querySelectorAll('#jobsList > [data-job-card]').length }; }, label);
  };
  const c1 = await chipLook('รอรับใบงาน'), c2 = await chipLook('ใบงานที่ถูกยกเลิก'), c3 = await chipLook('งานทั้งหมด');
  record('a filter on either row: its chip turns white, the list follows', [c1, c2, c3].every(c => c.active && c.white) && c1.shown === 2 && c2.shown === 1 && c3.shown === 8, J([c1, c2, c3]));
  await A.locator('#categoryCards .glass-category-tile').nth(1).focus();
  await A.keyboard.press('Enter');
  const kept = await A.evaluate(() => { const e = document.activeElement; return e && e.matches('#categoryCards .glass-category-tile') && e.classList.contains('is-active'); });
  record('Enter on a filter keeps the keyboard focus on it', !!kept);
  await A.evaluate(() => { document.activeElement.blur(); selectCategory('งานทั้งหมด'); });
  await A.waitForTimeout(400);

  await A.keyboard.press('/');
  const slash = await A.evaluate(() => ({ id: document.activeElement && document.activeElement.id, v: document.getElementById('searchInput').value }));
  record('pressing / jumps to the search box without typing a slash', slash.id === 'searchInput' && slash.v === '', J(slash));
  await A.keyboard.type('HB');
  const hit = await until(A, () => document.querySelectorAll('#jobsList > [data-job-card]').length === 1);
  await quiet(A);
  await A.locator('button[aria-label="ล้างคำค้นหา"]').click();
  const back = await until(A, () => document.querySelectorAll('#jobsList > [data-job-card]').length === 8);
  await A.waitForTimeout(500);
  const w5 = await wallOf(A);
  record('search narrows the list, ✕ brings all cards back in their places', hit && back && tidy(w5) && w5.firstRow && w5.cols === 2, brief(w5));
  await A.focus('#jobDetails');
  await A.keyboard.press('/');
  const slash2 = await A.evaluate(() => { const c = document.getElementById('jobDetails'), r = { same: document.activeElement === c, v: c.value }; c.value = ''; c.blur(); saveDraftForm(); return r; });
  record('/ still types normally inside another box', slash2.same && slash2.v === '/', J(slash2));
  const thai = await A.evaluate(() => {
    const i = document.getElementById('searchInput'); i.blur(); document.body.focus();
    const key = (o) => { const e = new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, o)); document.body.dispatchEvent(e); return e.defaultPrevented; };
    const shift = key({ key: 'ฦ', code: 'Slash', shiftKey: true });
    const shiftFocus = document.activeElement === i;
    const plain = key({ key: 'ฝ', code: 'Slash' });
    const r = { shift, shiftFocus, plain, focus: document.activeElement === i };
    i.blur(); return r;
  });
  record('"/" also works in Thai keyboard mode (the ฝ key); Shift+that key does nothing', thai.plain && thai.focus && !thai.shift && !thai.shiftFocus, J(thai));
  const guard = await A.evaluate(() => {
    const i = document.getElementById('searchInput'); i.blur(); document.body.focus();
    const key = () => { const e = new KeyboardEvent('keydown', { key: '/', code: 'Slash', bubbles: true, cancelable: true }); document.body.dispatchEvent(e); return e.defaultPrevented || document.activeElement === i; };
    toggleAvatarMenu(true);
    const menuOpen = !document.getElementById('avatarMenu').classList.contains('hidden');
    const menu = key(); toggleAvatarMenu(false); i.blur();
    const rp = document.createElement('div'); rp.id = 'printReport'; document.body.appendChild(rp);
    const report = key(); rp.remove(); i.blur();
    openSummaryModal(); const popup = key(); closeModal('summaryModal'); i.blur();
    return { menuOpen, menu, report, popup };
  });
  record('"/" is ignored while the profile menu, a popup or the print report is open', guard.menuOpen && !guard.menu && !guard.report && !guard.popup, J(guard));

  // ---------- 6) the wall while people work ----------
  const send = async (booth, text) => { await quiet(A); await A.fill('#jobBooth', booth); await A.fill('#jobDetails', text); await A.locator('#submitJobBtn').click(); return until(E, (b) => [...document.querySelectorAll('#jobsList .jt-booth-num, #jobsList .ph-booth')].some(e => e.textContent.trim() === b), booth); };
  await E.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await quiet(E);
  // a message makes one card taller: no card changes its column, the ones under it make room
  const m0 = await wallOf(E), grown = m0.cards[1].id;
  await A.evaluate((id) => { for (const t of ['บรรทัดที่หนึ่ง', 'บรรทัดที่สอง']) { document.getElementById('noteInput_' + id).value = t; addPostSubmitNote(id); } }, grown);
  await until(E, (id) => (jobs.find(j => j.id === id).notes || []).length >= 2, grown);
  await E.waitForTimeout(700);
  const m1 = await wallOf(E), moved = m1.cards.filter((c, i) => c.x !== m0.cards[i].x).map(c => c.id);
  record('a chat message makes its card taller: every card keeps its column, nothing overlaps', m1.cards.find(c => c.id === grown).h > m0.cards.find(c => c.id === grown).h + 20 && !moved.length && tidy(m1), J({ moved, wall: brief(m1) }));
  const low = (w) => { const m = {}; w.cards.forEach(c => { m[c.x] = Math.max(m[c.x] || 0, c.y + c.h); }); return +Object.entries(m).sort((a, b) => a[1] - b[1])[0][0]; };
  // typing in a card while a job arrives
  const mine = m1.cards[4].id;
  await quiet(E);
  await E.locator(`[id="noteInput_${mine}"]`).click();
  await E.keyboard.type('กำลังไปครับ', { delay: 15 });
  const t0 = await E.evaluate((id) => Math.round(document.getElementById('noteInput_' + id).getBoundingClientRect().left), mine);
  const came1 = await send('N1', 'ไฟดับหน้าบูธ');
  await E.waitForTimeout(700);
  const t1 = await E.evaluate((id) => { const e = document.getElementById('noteInput_' + id); return { same: document.activeElement === e, v: e.value, x: Math.round(e.getBoundingClientRect().left), caret: e.selectionStart }; }, mine);
  const w6 = await wallOf(E), others = w6.cards.filter(c => { const o = m1.cards.find(k => k.id === c.id); return o && o.x !== c.x; }).map(c => c.id);
  record('a new job while someone types in a card: the words, the cursor and every column stay', came1 && t1.same && t1.v === 'กำลังไปครับ' && t1.caret === 11 && t1.x === t0 && !others.length && tidy(w6), J({ came1, t0, t1, others, wall: brief(w6) }));
  await E.evaluate((id) => { const e = document.getElementById('noteInput_' + id); e.value = ''; e.blur(); }, mine);
  // the mouse rests on a card (about to press one of its buttons): a new job must not push that card away
  const w6b = await wallOf(E), short6 = low(w6b), under = w6b.cards.find(c => c.x === short6);
  await E.mouse.move(under.x + 40, 600); await E.mouse.move(under.x + 60, 610);
  const over = await E.evaluate(() => { const e = document.querySelector('#jobsList > [data-job-card]:hover'); return e && { id: e.dataset.jobCard, y: Math.round(e.getBoundingClientRect().top) }; });
  await E.waitForTimeout(6500); // the hand rests on the mouse: still the same card
  const came3 = await send('N3', 'ไฟหน้าบูธกะพริบ');
  await E.waitForTimeout(700);
  const over2 = await E.evaluate((id) => Math.round(document.querySelector(`#jobsList > [data-job-card="${id}"]`).getBoundingClientRect().top), over.id);
  record('a new job never pushes away the card under the mouse', came3 && over && over2 === over.y, J({ over, over2 }));
  await E.mouse.move(5, 5);
  await E.evaluate(() => scrollTo({ top: 0, behavior: 'instant' })); // nobody is on a card, the page is at the top
  await E.waitForTimeout(200);
  const w6c = await wallOf(E);
  const came2 = await send('N2', 'ขอปลั๊กเพิ่ม 1 จุด');
  await E.waitForTimeout(900);
  const w7 = await wallOf(E), newest = await E.evaluate(() => jobs.find(j => j.booth === 'N2').id);
  const n2 = w7.cards.find(c => c.id === newest), kept7 = w7.cards.filter(c => { const o = w6c.cards.find(k => k.id === c.id); return o && o.x !== c.x; }).map(c => c.id);
  record('the newest job is on top, in the column that was shortest; nothing else changes its column', came2 && n2.y === Math.min(...w7.cards.map(c => c.y)) && n2.x === low(w6c) && !kept7.length && tidy(w7), J({ came2, n2, low: low(w6c), kept7, wall: brief(w7) }));
  // closing a job: it moves down to the closed ones, the wall closes up
  await E.evaluate((id) => { const j = jobs.find(x => x.id === id); acceptJob(id); }, newest).catch(() => {});
  await until(A, (id) => jobs.find(j => j.id === id)?.status === 'กำลังทำ', newest);
  const glide = await E.evaluate(async (id) => {
    let n = 0; const orig = Element.prototype.animate;
    Element.prototype.animate = function (k, ...o) { if (this.matches?.('#jobsList > .job-slot') && Array.isArray(k) && /translate\(-?\d/.test(k[0]?.transform || '')) n++; return orig.call(this, k, ...o); };
    openCloseJobModal(id); await new Promise(r => setTimeout(r, 200)); setCloseUsedNone(true); isActionLocked = false; confirmCloseJob(); await new Promise(r => setTimeout(r, 900)); Element.prototype.animate = orig; return n;
  }, newest);
  await E.waitForTimeout(500);
  const w8 = await wallOf(E), order = await E.evaluate(() => jobs.length && [...document.querySelectorAll('#jobsList > [data-job-card]')].map(e => jobs.find(j => String(j.id) === e.dataset.jobCard).status));
  const firstClosed = order.findIndex(s => s === 'งานเสร็จแล้ว' || s === 'ยกเลิกใบงาน');
  const col8 = w8.cards.filter(c => c.x === n2.x).map(c => c.id), openIn = w8.cards.filter((c, i) => c.x === n2.x && i < firstClosed).map(c => c.id);
  record('a closed job moves behind the open ones of its column and the cards under it glide up', firstClosed > 0 && order.slice(firstClosed).every(s => s === 'งานเสร็จแล้ว' || s === 'ยกเลิกใบงาน') && w8.cards[firstClosed].id === newest && col8.indexOf(newest) === openIn.length && glide > 0 && tidy(w8), J({ firstClosed, col8, openIn, glide, wall: brief(w8) }));
  // a filtered card leaves
  await E.evaluate(() => selectCategory('รอรับใบงาน'));
  await E.waitForTimeout(500);
  const leave = await E.evaluate(() => document.querySelector('#jobsList > [data-job-card]').dataset.jobCard);
  await A.evaluate((id) => { const j = jobs.find(x => x.id === id); openCancelJobModal(id); document.getElementById('cancelJobReason').value = 'ส่งซ้ำ'; confirmCancelJob(); }, leave);
  await until(E, (id) => !document.querySelector(`#jobsList > [data-job-card="${id}"]`), leave);
  await E.waitForTimeout(1700);
  const w9 = await wallOf(E), rest = await E.evaluate(() => document.querySelectorAll('#jobsList > [data-leaving]').length);
  record('a card that leaves the filtered list: nothing left behind, no hole, no overlap', rest === 0 && tidy(w9), J({ rest, wall: brief(w9) }));
  await E.evaluate(() => selectCategory('ใบงานที่ถูกยกเลิก'));
  await E.evaluate(() => { document.getElementById('searchInput').value = 'ไม่มีแน่นอน'; scheduleRenderJobs(true); });
  await E.waitForTimeout(400);
  const none = await E.evaluate(() => { const e = document.querySelector('#jobsList > [data-empty]'), l = document.getElementById('jobsList'); return e && { w: Math.round(e.getBoundingClientRect().width), list: Math.round(l.getBoundingClientRect().width), h: Math.round(l.getBoundingClientRect().height), note: Math.round(e.getBoundingClientRect().height) }; });
  record('"nothing found" fills the width and has its height', !!none && none.w >= none.list - 2 && none.h >= none.note, J(none));
  await E.evaluate(() => { document.getElementById('searchInput').value = ''; selectCategory('งานทั้งหมด'); });
  await E.waitForTimeout(400);

  // a computer left open with nobody at it must not tell others "read"
  const unread = await E.evaluate(() => orderJobsForList(jobs).find(j => j.status === 'กำลังทำ').id);
  await E.evaluate((id) => { document.activeElement.blur(); document.querySelector(`#jobsList > [data-job-card="${id}"]`).scrollIntoView({ block: 'center', behavior: 'instant' }); deviceUsedAt = performance.now() - 125000; }, unread);
  await A.evaluate((id) => { document.getElementById('noteInput_' + id).value = 'มีใครอยู่ไหม'; addPostSubmitNote(id); }, unread);
  await until(E, (id) => (jobs.find(j => j.id === id).notes || []).some(n => n.text === 'มีใครอยู่ไหม'), unread);
  await E.waitForTimeout(2300);
  const readUpto = () => E.evaluate((id) => { const l = threadMessages(id); return myReadUpto(id) >= threadPos(id, l, l.length - 1); }, unread);
  const away = await readUpto();
  await quiet(E);
  await E.mouse.move(300, 300); await E.mouse.move(320, 310);
  await E.waitForTimeout(2300);
  const atDesk = await readUpto();
  record('messages count as read only when someone is at the computer (mouse or keys used in the last 2 minutes)', !away && atDesk, J({ away, atDesk }));
  await E.mouse.move(5, 5);

  // opening and closing the team chat while reading far down the list: the card being read stays where it is
  const deep = await E.evaluate(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    if (isChatExpanded) { toggleLineChat(false); await wait(900); }
    const keep = jobs, poll = pollJobsIfChanged;
    pollJobsIfChanged = async () => {}; // these jobs exist on this page only: the 12-second check would remove them
    jobs = keep.concat(Array.from({ length: 40 }, (_, i) => ({ ...keep[0], id: 'deep' + i, booth: 'Q' + i, notes: [], images: [], status: 'รอรับใบงาน', details: 'รายละเอียด '.repeat(1 + i % 7), createdAt: Date.now() - 60000 - i * 1000 })));
    renderJobs(); await wait(2500);
    document.activeElement.blur();
    scrollTo({ top: 3200, behavior: 'instant' }); await wait(600);
    const top = () => { let best = null; document.querySelectorAll('#jobsList > [data-job-card]').forEach(e => { const r = e.getBoundingClientRect(); if (r.bottom > 90 && r.top < innerHeight && (!best || r.top < best.y)) best = { id: e.dataset.jobCard, y: Math.round(r.top) }; }); return best; };
    const y = (id) => Math.round(document.querySelector(`#jobsList > [data-job-card="${id}"]`).getBoundingClientRect().top);
    const read = top();
    toggleLineChat(true); await wait(1500); const open = y(read.id);
    const read2 = top();
    toggleLineChat(false); await wait(1500); const shut = y(read2.id);
    jobs = keep; renderJobs(); await wait(900); scrollTo({ top: 0, behavior: 'instant' });
    pollJobsIfChanged = poll;
    return { read, open, read2, shut };
  });
  record('opening or closing the chat far down the list: the card being read stays on the same spot', Math.abs(deep.open - deep.read.y) <= 3 && Math.abs(deep.shut - deep.read2.y) <= 3, J(deep));

  // notices do not lie over the open chat panel (they would swallow a click on its buttons)
  const note = await E.evaluate(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    toggleLineChat(true); showToast('มีใบงานใหม่', 'บูธ N09'); await wait(700);
    const t = document.getElementById('toastContainer').firstElementChild.getBoundingClientRect(), c = document.getElementById('lineChatWidget').getBoundingClientRect();
    document.getElementById('toastContainer').innerHTML = ''; toggleLineChat(false); await wait(700);
    return { notice: [Math.round(t.left), Math.round(t.right)], chat: Math.round(c.left) };
  });
  record('a notice stands beside the open chat, not on it', note.notice[0] > 0 && note.notice[1] <= note.chat, J(note));

  // walking through the buttons with the keyboard: the bottom menu never covers the one that has the focus
  // (Safari's engine ignores scroll-padding when it moves the focus, and its Tab key skips buttons anyway)
  const hidden = await E.evaluate(async () => {
    const bad = []; scrollTo({ top: 0, behavior: 'instant' });
    for (const b of document.querySelectorAll('#jobsList button, #jobsList input[type=text]')) {
      if (!b.getClientRects().length || b.closest('.swipe-reveal')) continue;
      b.focus(); if (document.activeElement !== b) continue;
      await new Promise(r => requestAnimationFrame(r));
      const r = b.getBoundingClientRect(), hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
      if (hit && hit.closest('#mobileTabBar')) bad.push(b.innerText.trim() || b.id);
    }
    document.activeElement.blur(); scrollTo({ top: 0, behavior: 'instant' });
    return bad;
  });
  record('keyboard focus is never hidden behind the bottom menu', !hidden.length || (process.env.JT_ENGINE === 'webkit' && hidden.length < 3), J(hidden.slice(0, 6)));

  // the "new job" button floats above the menu; a click in the search box does not make the page jump
  const pill = await E.evaluate(() => { const p = document.getElementById('newJobPill'); p.textContent = 'ใบงานใหม่ 1 ใบ'; p.hidden = false; const a = p.getBoundingClientRect(), b = document.querySelector('#mobileTabBar > div').getBoundingClientRect(); p.hidden = true; return { pill: Math.round(a.bottom), menu: Math.round(b.top), mid: Math.round(Math.abs((a.left + a.right) / 2 - (b.left + b.right) / 2)) }; });
  await quiet(E);
  await E.evaluate(() => scrollTo({ top: 60, behavior: 'instant' }));
  await E.waitForTimeout(200);
  await E.locator('#searchInput').click();
  await E.waitForTimeout(700);
  const sy = await E.evaluate(() => [Math.round(scrollY), document.activeElement.id]);
  record('"new job" button clear of the menu; clicking the search box does not move the page', pill.pill <= pill.menu && pill.mid < 40 && sy[0] === 60 && sy[1] === 'searchInput', J({ pill, sy }));
  await E.evaluate(() => { document.activeElement.blur(); scrollTo({ top: 0, behavior: 'instant' }); });

  // ---------- 7) mouse and touch ----------
  const T = await open('T', 'ช่างจอสัมผัส', 'Electrical', { hasTouch: true }, mock, 11);
  await T.waitForTimeout(700);
  const hints = (page) => page.evaluate(() => [...document.querySelectorAll('.ph-card .jt-swipe-hint')].filter(e => e.getClientRects().length).length);
  const small = await T.evaluate(() => { const bad = []; document.querySelectorAll('#categoryCards button, #mobileTabBar button, #appHero button, #jobsList .ph-b').forEach(b => { const r = b.getBoundingClientRect(); if (r.width && r.height && Math.min(r.width, r.height) < 40) bad.push(b.innerText.trim() + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); }); return bad; });
  record('"swipe to accept" is a hint for touch screens only; buttons are big enough for fingers', await hints(E) === 0 && await hints(T) === 1 && !small.length, J([await hints(E), await hints(T), small.slice(0, 5)]));
  await T.context().close();
  const wait1 = await E.evaluate(() => { const j = orderJobsForList(jobs).find(x => x.status === 'รอรับใบงาน'); return j && j.id; });
  await E.evaluate((id) => document.querySelector(`#jobsList > [data-job-card="${id}"]`).scrollIntoView({ block: 'center', behavior: 'instant' }), wait1);
  await E.waitForTimeout(300);
  await quiet(E);
  const at = await E.evaluate((id) => { const r = document.querySelector(`#jobsList > [data-job-card="${id}"] .jt-details, #jobsList > [data-job-card="${id}"] .ph-what`)?.getBoundingClientRect() || document.querySelector(`#jobsList > [data-job-card="${id}"]`).getBoundingClientRect(); return [r.left + 6, r.top + Math.min(r.height / 2, 60)]; }, wait1);
  const drag = async (dx) => { await E.mouse.move(at[0] + (dx < 0 ? 300 : 0), at[1]); await E.mouse.down(); for (let i = 1; i <= 8; i++) await E.mouse.move(at[0] + (dx < 0 ? 300 : 0) + dx * i / 8, at[1]); const moved = await E.evaluate((id) => document.querySelector(`#jobsList > [data-job-card="${id}"] .glass-ticket-card`).style.transform, wait1); await E.mouse.up(); await E.waitForTimeout(600); return moved; };
  const mv = [await drag(240), await drag(-240)];
  const after = await E.evaluate((id) => ({ st: jobs.find(j => j.id === id).status, focus: (document.activeElement.id || '').startsWith('noteInput_') }), wait1);
  record('dragging with the mouse selects text; it never accepts a job or opens its chat box', !!wait1 && after.st === 'รอรับใบงาน' && !after.focus && !mv.some(Boolean), J({ wait1, mv, after }));

  // ---------- 8) phone <-> computer width in one window ----------
  await quiet(E);
  await E.locator(`[id="noteInput_${mine}"]`).click();
  await E.keyboard.type('ค้างไว้');
  await E.setViewportSize({ width: 900, height: 900 });
  await E.waitForTimeout(400);
  const tab = await E.evaluate((id) => { const s = [...document.querySelectorAll('#jobsList > [data-job-card]')], x = new Set(s.map(e => Math.round(e.getBoundingClientRect().left))); return { cols: x.size, left: s.filter(e => e.style.left || e.style.top).length, v: document.getElementById('noteInput_' + id).value, side: document.documentElement.scrollWidth - innerWidth }; }, mine);
  await E.setViewportSize({ width: 1440, height: 900 });
  await E.waitForTimeout(400);
  const w10 = await wallOf(E), v10 = await E.evaluate((id) => { const e = document.getElementById('noteInput_' + id), v = e.value; e.value = ''; e.blur(); return v; }, mine);
  record('window made narrow and wide again: one column, then the wall; half-typed words stay', tab.cols === 1 && tab.left === 0 && tab.side <= 0 && tab.v === 'ค้างไว้' && v10 === 'ค้างไว้' && w10.cols === 3 && tidy(w10), J({ tab, v10, wall: brief(w10) }));
  const phone = await P.evaluate(() => { const s = [...document.querySelectorAll('#jobsList > [data-job-card]')]; return { cols: new Set(s.map(e => Math.round(e.getBoundingClientRect().left))).size, styled: s.filter(e => e.style.left || e.style.top).length, wall: document.getElementById('jobsList').classList.contains('is-wall') }; });
  record('phone: still one plain column', phone.cols === 1 && phone.styled === 0 && !phone.wall, J(phone));

  // ---------- 9) a busy day: 120 jobs, jump to a far one ----------
  const busy = createMock({ indexPath }), now = Date.now();
  for (let i = 0; i < 120; i++) { const createdAt = now - (i + 1) * 60000 * 2, st = i % 4 === 3 ? 'งานเสร็จแล้ว' : i % 3 ? 'กำลังทำ' : 'รอรับใบงาน';
    busy.db.jobs.set('b' + i, { id: 'b' + i, created_at: new Date(createdAt).toISOString(), data: { seqNumber: 200 - i, jobLabel: `ใบงานที่ ${200 - i}`, jobMode: 'text', booth: 'B' + i, category: 'งานทั่วไป', details: 'รายละเอียด '.repeat(1 + i % 9), scheduledDate: '', scheduledTime: '', status: st, createdBy: 'มายด์', createdByRole: 'กลุ่ม Counter', createdAt, updatedAt: createdAt, images: i % 5 ? [] : [pic('#5B6B7F')], closeImages: [], notes: i % 2 ? [] : [{ sender: 'มายด์', role: 'กลุ่ม Counter', avatar: '', text: 'ด่วนนะ', time: '10:00' }], followUpCount: 0, ...(st === 'รอรับใบงาน' ? {} : { acceptedBy: 'ช่างเอก', acceptedAt: createdAt + 60000 }), ...(st === 'งานเสร็จแล้ว' ? { completedBy: 'ช่างเอก', completedAt: createdAt + 90000 } : {}) } }); }
  const Z = await open('Z', 'ช่างเอก', 'Electrical', {}, busy, 120);
  await Z.waitForTimeout(1500);
  await quiet(Z);
  await Z.evaluate(() => { pollJobsIfChanged = async () => {}; focusJobCard('b77'); }); // jobs added below exist on this page only
  await Z.waitForTimeout(900);
  const far = await Z.evaluate(() => { const r = document.querySelector('[data-job-card="b77"]').getBoundingClientRect(); return { t: Math.round(r.top), b: Math.round(r.bottom), mid: Math.round((r.top + r.bottom) / 2 - innerHeight / 2) }; });
  record('jump to a job far down lands on it', far.b > 0 && far.t < 900 && Math.abs(far.mid) < 120, J(far));
  const wz = await wallOf(Z), bottoms = [...new Set(wz.cards.map(c => c.x))].map(x => Math.max(...wz.cards.filter(c => c.x === x).map(c => c.y + c.h)));
  record('120 jobs: 3 even columns, no overlap', wz.cols === 3 && tidy(wz) && Math.max(...bottoms) - Math.min(...bottoms) < 700, J({ bottoms, wall: brief(wz) }));

  // a job leaves the list (the others wait, then glide up); another filter is picked at that very moment: no card may hang at its old place
  const hang = await Z.evaluate(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const pick = (f) => { selectedFilter = f; renderJobs(); };
    const gliding = () => [...document.querySelectorAll('#jobsList > [data-job-card]')].reduce((n, e) => n + e.getAnimations().filter(a => a.effect.composite === 'add').length, 0);
    scrollTo({ top: 0, behavior: 'instant' });
    pick('รอรับใบงาน'); await wait(1500);
    const j = orderJobsForList(jobs).find(x => x.status === 'รอรับใบงาน');
    j.status = 'กำลังทำ'; renderJobs(); await wait(150);
    const during = gliding();
    pick('งานทั้งหมด'); await wait(60);
    const now = gliding();
    j.status = 'รอรับใบงาน'; renderJobs(); await wait(1200);
    return { during, now };
  });
  record('filter picked right after a job left the list: cards stand at their new place at once', hang.during > 0 && hang.now === 0, J(hang));

  // team chat opened far down a long list, then the page's scrollbar is grabbed: the page follows the hand
  const bar = await Z.evaluate(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    scrollTo({ top: 5000, behavior: 'instant' }); await wait(500);
    toggleLineChat(true); await wait(60);
    document.documentElement.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); // what a browser sends for its scrollbar
    const to = Math.round(scrollY + 1500);
    scrollTo({ top: to, behavior: 'instant' }); await wait(500);
    const got = Math.round(scrollY);
    toggleLineChat(false); await wait(1200);
    return { to, got };
  });
  record('scrollbar grabbed while the chat opens: the page is not pulled back', Math.abs(bar.got - bar.to) < 5, J(bar));

  // team chat opened, then straight on to a far job, or to the top of the list with the menu: the page goes there and stays
  const jump = await Z.evaluate(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const mid = (id) => { const r = document.querySelector(`#jobsList > [data-job-card="${id}"]`).getBoundingClientRect(); return Math.round((r.top + r.bottom) / 2 - innerHeight / 2); };
    scrollTo({ top: 3000, behavior: 'instant' }); await wait(500);
    toggleLineChat(true); await wait(300);
    focusJobCard('b100'); await wait(2500);
    const job = mid('b100');
    toggleLineChat(false); await wait(300);
    document.querySelector('#mobileTabBar button').click(); await wait(2500);
    const top = Math.round(document.getElementById('kpiSection').getBoundingClientRect().top);
    return { job, top };
  });
  record('chat opened or closed, then a jump at once: the page is not pulled back', Math.abs(jump.job) < 160 && Math.abs(jump.top) < 60, J(jump));

  // reading far down with the mouse somewhere else: a new job does not push the card at the top of the screen
  await Z.mouse.move(4, 4);
  const push = await Z.evaluate(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms)), moved = [];
    scrollTo({ top: 1500, behavior: 'instant' }); await wait(500);
    const keep = jobs;
    for (let i = 0; i < 4; i++) {
      let best = null; document.querySelectorAll('#jobsList > [data-job-card]').forEach(e => { const r = e.getBoundingClientRect(); if (r.bottom > 90 && (!best || r.top < best.y)) best = { e, y: r.top }; });
      jobs = [{ ...keep[0], id: 'push' + i, booth: 'P' + i, notes: [], images: [], status: 'รอรับใบงาน', createdAt: Date.now() + i, updatedAt: Date.now() + i }, ...jobs]; renderJobs(); await wait(800);
      moved.push(Math.round(best.e.getBoundingClientRect().top - best.y));
    }
    jobs = keep; renderJobs(); await wait(900); scrollTo({ top: 0, behavior: 'instant' });
    return moved;
  });
  record('new jobs while reading far down: the card at the top of the screen stays', push.every(d => Math.abs(d) <= 2), J(push));

  // the same with nobody at the computer: new jobs spread over the columns instead of piling up in one
  const pile = await Z.evaluate(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms)), keep = jobs;
    scrollTo({ top: 1500, behavior: 'instant' }); await wait(500);
    for (let i = 0; i < 9; i++) { deviceUsedAt = performance.now() - 125000; jobs = [{ ...keep[0], id: 'pile' + i, booth: 'R' + i, notes: [], images: [], status: 'รอรับใบงาน', createdAt: Date.now() + i, updatedAt: Date.now() + i }, ...jobs]; renderJobs(); await wait(150); }
    await wait(600);
    const low = {}; document.querySelectorAll('#jobsList > [data-job-card]').forEach(e => { const r = e.getBoundingClientRect(), x = Math.round(r.left); low[x] = Math.max(low[x] || 0, Math.round(r.bottom + scrollY)); });
    jobs = keep; renderJobs(); await wait(900); scrollTo({ top: 0, behavior: 'instant' });
    return Object.values(low);
  });
  record('new jobs with nobody at the computer: the columns stay even', Math.max(...pile) - Math.min(...pile) < 700, J(pile));

  // many jobs arrive at once and are still being measured: the card someone already types in keeps its column
  const early = await Z.evaluate(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms)), keep = jobs;
    const add = (tag) => { jobs = keep.concat(Array.from({ length: 40 }, (_, i) => ({ ...keep[0], id: tag + i, booth: 'T' + i, notes: [], images: [], status: 'รอรับใบงาน', details: 'รายละเอียด '.repeat(1 + (i * 7) % 60), createdAt: Date.now() - 1000 - i * 10, updatedAt: Date.now() }))); renderJobs(); };
    const x = (id) => Math.round(document.querySelector(`#jobsList > [data-job-card="${id}"]`).getBoundingClientRect().left);
    const run = async (tag, i) => {
      jobs = keep; renderJobs(); await wait(700);
      add(tag); while (!document.querySelector(`[data-job-card="${tag}39"]`)) await new Promise(r => requestAnimationFrame(r));
      if (i !== undefined) document.getElementById('noteInput_' + tag + i).focus({ preventScroll: true });
      const was = Array.from({ length: 40 }, (_, k) => x(tag + k)); await wait(1800);
      return Array.from({ length: 40 }, (_, k) => k).filter(k => x(tag + k) !== was[k]);
    };
    const moved = await run('ta'), stayed = [];
    for (const [n, i] of moved.filter((_, k) => k % 8 === 4).entries()) stayed.push(!(await run('tb' + n, i)).includes(i));
    document.activeElement.blur(); jobs = keep; renderJobs(); await wait(700); scrollTo({ top: 0, behavior: 'instant' });
    return { moved: moved.length, stayed };
  });
  record('a card someone types in keeps its column while many new cards are being measured', early.moved > 0 && early.stayed.every(Boolean), J(early));

  const inApp = await gutter(Z);
  await Z.evaluate(() => handleLogout());
  await Z.waitForSelector('#loginScreen:not(.hidden)');
  const out = await gutter(Z);
  record('login page: no room kept for a scrollbar, before and after working', loginGutter.every(g => g === 'auto') && out === 'auto' && inApp === 'stable', J({ loginGutter, inApp, out }));

  record('no page errors', errors.length === 0, errors.join(' | '));
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
