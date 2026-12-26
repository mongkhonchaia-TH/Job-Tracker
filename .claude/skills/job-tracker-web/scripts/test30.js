// Computer page in the same night look as phones (1280 px and up): dark panels and popups, every text readable against the
// pixels really behind it, late frame, long booth names, background light that rests by itself, phone <-> computer width,
// loading and empty pages. The layout and what the buttons do are checked in test20.js. In-memory Supabase only.
const { chromium } = require('playwright');
const path = require('path');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info !== '' ? '  — ' + info : ''}`);
}
const until = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const J = JSON.stringify;
const PIC = 'data:image/svg+xml;utf8,' + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='40' height='30'><rect width='40' height='30' fill='#3A6B58'/></svg>");
const HAS_GL = process.env.JT_ENGINE !== 'webkit';

function seed(mock) {
  const now = Date.now(), min = 60000;
  const add = (id, n, ago, over) => {
    const createdAt = now - ago * min;
    mock.db.jobs.set(id, { id, created_at: new Date(createdAt).toISOString(), data: {
      seqNumber: n, jobLabel: `ใบงานพิมพ์ครั้งที่ ${n}`, jobMode: 'text', booth: 'B' + n, category: 'งานทั่วไป', details: 'ปลั๊กไฟไม่ติด ' + n, scheduledDate: '', scheduledTime: '',
      status: 'รอรับใบงาน', createdBy: 'มายด์', createdByRole: 'กลุ่ม Counter', createdAt, updatedAt: createdAt, images: [], closeImages: [], notes: [], followUpCount: 0, ...over } });
  };
  add('late', 6, 45, { booth: 'P07', category: 'งานเร่งด่วน', details: 'เบรกเกอร์ตัด ไฟทั้งบูธดับ', images: [PIC, PIC], notes: [{ sender: 'มายด์', role: 'กลุ่ม Counter', avatar: '', text: 'ด่วนนะคะ', time: '10:00' }, { sender: 'ช่างหนุ่ม', role: 'Electrical', avatar: '', text: 'กำลังไปครับ', time: '10:02' }] });
  add('wait', 5, 4, { booth: 'M01', category: 'งานเพิ่มเติม', details: 'ขอปลั๊ก 3 ขาเพิ่ม 2 จุด' });
  add('doing', 4, 12, { booth: 'HB12/14', category: 'งานแก้ไข', status: 'กำลังทำ', acceptedBy: 'ช่างหนุ่ม', acceptedAt: now - 9 * min, editedBy: 'มายด์', editedTimeStr: '13:39' });
  add('appt', 3, 3, { booth: '', category: 'งานนัดหมาย', scheduledDate: '2099-12-31', scheduledTime: '10:30', details: 'นัดเช็กไฟ' });
  add('done', 2, 90, { booth: 'K11', status: 'งานเสร็จแล้ว', acceptedBy: 'ช่างเอก', completedBy: 'ช่างเอก', completedAt: now - 60 * min, closeNote: 'ขันแน่นแล้ว', closeImages: [PIC], usedItems: [{ name: 'ปลั๊ก 3 ขา', qty: 2, unit: 'จุด', src: 'tech' }] });
  add('off', 1, 95, { booth: 'A3', status: 'ยกเลิกใบงาน', cancelledBy: 'มายด์', cancelReason: 'ลูกค้าย้ายเอง', cancelledTimeStr: '09:10' });
}

// text colour against the pixels really behind it: hide the text, take a picture, compare (so light, gradients and glass all count)
const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
let helper = null, measured = 0;
// a read mark or a clock can change between reading the text and taking the picture: then measure again
async function look(page, root) {
  for (let n = 0; ; n++) { const r = await lookOnce(page, root); if (r.same || n === 4) { measured += r.texts; delete r.same; return r; } }
}
async function lookOnce(page, root) {
  await page.evaluate((root) => new Promise(done => { const t0 = performance.now(); let calm = t0, fade = ''; const seen = () => [...document.querySelectorAll(root)].map(e => { let s = ''; for (let p = e; p; p = p.parentElement) s += getComputedStyle(p).opacity + ' '; for (const c of e.querySelectorAll('*')) s += getComputedStyle(c).opacity; return s; }).join(); (function check() { const now = performance.now(); if (document.getAnimations().some(a => a.playState === 'running' && a.effect && a.effect.getComputedTiming().endTime !== Infinity) || (fade !== (fade = seen()))) calm = now; if (now - calm > 200 || now - t0 > 6000) done(); else setTimeout(check, 40); })(); }), root);
  const read = (root) => {
    const out = [];
    const add = (el, r, s, cs) => {
      if (r.width < 3 || r.height < 5 || r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) return;
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!hit || !(hit === el || el.contains(hit) || hit.contains(el))) return;
      let o = 1;
      for (let e = el; e; e = e.parentElement) o *= +getComputedStyle(e).opacity;
      const c = (cs.color.match(/[\d.]+/g) || []).map(Number);
      out.push({ s: s.replace(/\s+/g, ' ').slice(0, 26), c, a: (c[3] ?? 1) * o, fs: parseFloat(cs.fontSize), fw: +cs.fontWeight, r: [r.left, r.top, r.width, r.height] });
    };
    for (const box of document.querySelectorAll(root)) {
      const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      for (let t; (t = w.nextNode());) {
        const s = t.data.trim(), el = t.parentElement;
        if (!/[\p{L}\p{N}]/u.test(s) || el.closest('svg, option, .sr-only, [aria-hidden="true"], :disabled')) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.clipPath !== 'none') continue;
        const g = document.createRange(); g.selectNodeContents(t);
        add(el, g.getBoundingClientRect(), s, cs);
      }
      for (const el of box.querySelectorAll('input:not([type=file]):not([type=checkbox]), textarea, select')) {
        const s = el.tagName === 'SELECT' ? el.selectedOptions[0]?.textContent || '' : el.value || el.placeholder;
        if (s) add(el, el.getBoundingClientRect(), s, getComputedStyle(el, el.value || el.tagName === 'SELECT' ? null : '::placeholder'));
      }
    }
    return out;
  };
  const items = await page.evaluate(read, root);
  const tag = await page.addStyleTag({ content: '* { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; transition: none !important; caret-color: transparent !important; } svg text { fill: transparent !important; } ::placeholder { color: transparent !important; }' });
  await wait(120);
  const png = (await page.screenshot({ scale: 'css' })).toString('base64');
  await tag.evaluate(x => x.remove());
  const place = (list) => J(list.map(x => [x.s, x.r.map(Math.round)])), same = place(items) === place(await page.evaluate(read, root));
  const { px, bright } = await helper.evaluate(async ({ png, items }) => {
    const i = new Image(); i.src = 'data:image/png;base64,' + png; await i.decode();
    const c = document.createElement('canvas'); c.width = i.width; c.height = i.height;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(i, 0, 0);
    const all = x.getImageData(0, 0, c.width, c.height).data; let n = 0, b = 0;
    for (let k = 0; k < all.length; k += 4 * 13) { n++; if (all[k] + all[k + 1] + all[k + 2] > 3 * 190) b++; }
    return { bright: Math.round(b / n * 1000) / 10, px: items.map(({ r }) => {
      const d = x.getImageData(Math.round(r[0]), Math.round(r[1]), Math.max(1, Math.round(r[2])), Math.max(1, Math.round(r[3]))).data, a = [];
      for (let k = 0; k < d.length; k += 4 * 7) a.push([d[k], d[k + 1], d[k + 2]]);
      a.sort((p, q) => (p[0] + p[1] + p[2]) - (q[0] + q[1] + q[2]));
      return [a[a.length >> 1], a[Math.floor(a.length * .95)]];
    }) };
  }, { png, items });
  const bad = [];
  items.forEach((it, k) => {
    const worst = Math.min(...px[k].map(bg => ratio(it.c.slice(0, 3).map((v, j) => v * it.a + bg[j] * (1 - it.a)), bg)));
    if (worst < (it.fs >= 24 || (it.fs >= 18.6 && it.fw >= 700) ? 3 : 4.5)) bad.push(`${it.s} ${worst.toFixed(1)}`);
  });
  return { texts: items.length, bright, bad: [...new Set(bad)], same };
}
const good = (r, texts = 3) => r.texts >= texts && r.bad.length === 0 && r.bright < 3; // bright = % of the screen that is still light
const say = (r) => J({ ...r, bad: r.bad.slice(0, 8) });

(async () => {
  const mock = createMock({ indexPath });
  seed(mock);
  const browser = await chromium.launch();
  const errors = [];
  helper = await (await browser.newContext()).newPage();
  async function open(tag, name, role, opts = {}, m = mock, ready = '#deskIndexList .di-row[data-di="late"]') {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', ...opts });
    await m.attach(ctx, tag);
    await ctx.addInitScript(() => {
      window.__draws = 0;
      const P = window.WebGLRenderingContext && WebGLRenderingContext.prototype;
      if (P) { const d = P.drawArrays; P.drawArrays = function (...a) { window.__draws++; return d.apply(this, a); }; }
      try { localStorage.setItem('jt_push_banner_dismissed', '1'); } catch (e) {}
    });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${tag}: ${e.message}`));
    await page.goto(mock.APP_ORIGIN + '/');
    await page.fill('#loginName', name);
    await page.selectOption('#loginRole', role);
    await page.locator('button.jt-go').first().evaluate(el => el.click());
    await page.waitForSelector('#appScreen:not(.hidden)');
    if (ready) await page.waitForSelector(ready, { state: 'attached' });
    return page;
  }
  const quiet = (page) => page.evaluate(() => { for (let i = 0; i < 30; i++) { const b = document.querySelector('#persistentAlertModal:not(.hidden) button'); if (!b) break; b.click(); } document.getElementById('toastContainer').innerHTML = ''; });
  const draws = (page, ms) => page.evaluate((ms) => { const n = window.__draws; return new Promise(r => setTimeout(() => r(window.__draws - n), ms)); }, ms);
  const show = async (page, id) => { await page.evaluate((id) => openDeskJob(id), id); await wait(650); };

  const [A, C] = await Promise.all([open('A', 'ช่างหนุ่ม', 'Electrical'), open('C', 'มายด์', 'กลุ่ม Counter')]);
  const lightAtStart = await until(A, () => window.__draws > 0, null, 5000);
  const moves = await until(A, () => window.__draws > 3 || phLight.still, null, 6000); // one picture = only the first still one; .still = a machine too slow for it keeps a still picture
  await wait(1500);
  await Promise.all([quiet(A), quiet(C)]);

  // ---------- 1) the page ----------
  const base = await A.evaluate(() => { const c = document.querySelector('#appScreen > .ph-light'), s = c && getComputedStyle(c); return { body: getComputedStyle(document.body).backgroundColor, light: s && s.display, gl: document.documentElement.classList.contains('ph-gl'), w: c && Math.round(c.getBoundingClientRect().width), W: innerWidth, side: document.documentElement.scrollWidth - innerWidth }; });
  record('night background with the light over the whole screen, nothing scrolls sideways', base.body === 'rgb(5, 7, 12)' && (!base.gl || (base.light === 'block' && base.w === base.W)) && base.side <= 0, J(base));
  const names = { late: 'late', wait: 'waiting', doing: 'in progress', appt: 'appointment without a booth', done: 'closed', off: 'cancelled' };
  for (const id of Object.keys(names)) {
    await show(A, id);
    const r = await look(A, '#deskNav, #appScreen');
    record(`Electrical, ${names[id]} job open: dark, every text readable`, good(r, 30), say(r));
  }
  await show(C, 'late');
  const rc = await look(C, '#deskNav, #appScreen');
  record('Counter, late job open: dark, every text readable', good(rc, 30), say(rc));
  await C.evaluate(() => selectCategory('งานเร่งด่วน'));
  await wait(500);
  const rf = await look(C, '#appScreen');
  record('a chosen filter is readable', good(rf, 20), say(rf));
  await C.evaluate(() => selectCategory('งานทั้งหมด'));

  const late = await A.evaluate(async () => {
    openDeskJob('late'); await new Promise(r => setTimeout(r, 500));
    const orange = (c) => { const m = (c.match(/[\d.]+/g) || []).map(Number); return m[0] > 200 && m[1] < 140 && m[2] < 110; };
    const card = document.querySelector('#jobsList > .is-open > .glass-ticket-card'), s = getComputedStyle(card);
    const shadows = getComputedStyle(card.parentElement, '::before').boxShadow.split(/,(?![^(]*\))/).map(x => x.trim());
    return { frame: orange(s.borderTopColor), inside: shadows.length > 0 && shadows.every(x => /inset/.test(x)), row: getComputedStyle(document.querySelector('.di-row[data-di="late"]')).backgroundImage.includes('repeating-linear-gradient') };
  });
  record('late job: orange frame that the card does not cut off, striped mark on its row', late.frame && late.inside && late.row, J(late));

  // every kind of button answers the mouse, and stays readable while it does
  await A.evaluate(() => openDeskJob('doing'));
  await C.evaluate(() => openDeskJob('wait'));
  await wait(600);
  const answers = async (page, sel) => {
    const el = page.locator(sel).filter({ visible: true }).first(), css = () => el.evaluate(e => { const s = getComputedStyle(e); return [s.backgroundColor, s.backgroundImage, s.borderColor].join(); });
    if (!await el.count()) return `${sel}: missing`;
    await page.mouse.move(3, 3); await wait(300);
    const a = await css(); await el.hover(); await wait(350);
    if (a === await css()) return `${sel}: no answer`;
    const r = await look(page, sel);
    return r.bad.length ? `${sel}: ${r.bad}` : '';
  };
  const [ha, hc] = await Promise.all([[A, ['[onclick^="openCloseJob"]', '.dm-read .is-late.is-on', '.dinf-tiles button', '.di-row:not(.is-sel)']], [C, ['#jobsList > .is-open .jt-act.bg-tint-600', '#jobsList > .is-open .jt-act.text-rose-600', '#appHero .jt-hbtn.is-danger', '#appHero .jt-hbtn.is-primary', '.fk-ty .glass-category-tile']]].map(async ([page, list]) => { const out = []; for (const s of list) out.push(await answers(page, s)); await page.mouse.move(3, 3); return out.filter(Boolean); }));
  record('the mouse on every kind of button: it answers and stays readable', !ha.length && !hc.length, J([...ha, ...hc]));
  await A.evaluate(() => openDeskJob('late'));
  await C.evaluate(() => openDeskJob('late'));
  await wait(400);

  // ---------- 2) form, chat, popups ----------
  await C.setViewportSize({ width: 1440, height: 1200 });
  await A.setViewportSize({ width: 1440, height: 1200 });
  await C.evaluate(() => { openDeskComposer(); setJobMode('photo'); [...document.querySelectorAll('#categoryPillsContainer button')].find(b => b.textContent.includes('งานนัดหมาย')).click(); });
  await wait(700);
  const rn = await look(C, '#createJobSection');
  record('new-job form: dark, every text readable', good(rn, 8), say(rn));
  const hovered = async (page, sel) => { await page.locator(sel).first().hover(); await wait(300); return page.locator(sel).first().evaluate(e => { const m = getComputedStyle(e).backgroundColor.match(/[\d.]+/g).map(Number); return Math.round((m[0] + m[1] + m[2]) / 3 * (m[3] ?? 1)); }); };
  await C.evaluate(() => setJobMode('text'));
  const hp = await hovered(C, '#pasteLineBtn');
  await C.evaluate(() => closeDeskComposer());
  async function popup(page, id, open, texts = 3) {
    await page.evaluate(open);
    const shown = await until(page, (id) => !document.getElementById(id).classList.contains('hidden'), id, 3000);
    await wait(750);
    const r = await look(page, '#' + id);
    record(`popup ${id}: dark, every text readable`, shown && good(r, texts), say(r));
    await page.evaluate((id) => closeModal(id), id);
    await wait(320);
  }
  await Promise.all([(async () => {
    await popup(A, 'closeJobModal', () => { openCloseJobModal('doing'); addCloseUsed('ปลั๊ก 3 ขา', 'จุด'); showCloseUsedOther(); });
    await popup(A, 'summaryModal', () => openSummaryModal());
    await popup(A, 'boothHistoryModal', () => openBoothHistory());
    await popup(A, 'settingsModal', () => openSettingsModal());
    await popup(A, 'readersModal', () => openReaders('late'), 1);
    await popup(A, 'onlineUserModal', () => openOnlineUserModal(0), 1);
    await popup(A, 'persistentAlertModal', () => { document.getElementById('alertModalTitle').textContent = 'ใบงานล่าช้า'; document.getElementById('alertModalBody').textContent = 'บูธ P07 เกิน 30 นาที'; document.getElementById('persistentAlertModal').classList.remove('hidden'); }, 2);
  })(), (async () => {
    await popup(C, 'editJobModal', () => { openEditJobModal('wait'); document.getElementById('editJobCategory').value = 'งานนัดหมาย'; toggleEditScheduleInput(); });
    await popup(C, 'cancelJobModal', () => openCancelJobModal('wait'));
    await popup(C, 'resetModal', () => openResetModal());
    await popup(C, 'lineShareModal', () => { document.getElementById('lineShareHint').textContent = 'บันทึกรูปแล้วเปิด LINE'; document.getElementById('lineShareTextPreview').value = 'ใบงานพิมพ์ครั้งที่ 1'; document.getElementById('lineShareModal').classList.remove('hidden'); });
  })()]);
  await C.evaluate(() => { document.getElementById('chatInput').value = 'ใครว่างไป P07'; sendChatMessage(); sendFollowUpAlert('late'); toggleLineChat(true); });
  await A.evaluate(() => toggleLineChat(true));
  await until(A, () => document.querySelectorAll('#chatMessagesBox > *').length >= 2);
  await wait(900);
  await Promise.all([quiet(A), quiet(C)]);
  await wait(400);
  for (const [p, who] of [[A, 'receiver'], [C, 'sender']]) { const r = await look(p, '#lineChatWidget'); record(`team chat with a chase alert (${who}): dark, every text readable`, good(r, 4), say(r)); }
  const hs = [hp];
  for (const sel of ['#lineChatBody button.jt-icon-btn', '#lineChatBody label.jt-icon-btn']) hs.push(await hovered(A, sel));
  record('the mouse on "paste from LINE" and on the chat icons: they stay dark', hs.every(v => v < 90), J(hs));
  await A.evaluate(() => toggleStickerTray(true));
  await wait(500);
  const rs = await look(A, '#lineChatWidget');
  record('team chat with the stickers open: dark, every text readable', good(rs, 4), say(rs));
  await A.evaluate(() => { toggleStickerTray(false); toggleLineChat(false); showToast('มีใบงานใหม่', 'บูธ N09 ไฟกะพริบ'); document.getElementById('pushBanner').classList.remove('hidden'); });
  await wait(700);
  const rt = await look(A, '#toastContainer, #pushBanner');
  record('notification and the "turn on alerts" banner: dark, every text readable', good(rt, 4), say(rt));
  await A.evaluate(() => { document.getElementById('toastContainer').innerHTML = ''; document.getElementById('pushBanner').classList.add('hidden'); });

  // ---------- 2b) states that are easy to forget on a dark page ----------
  const light1 = (page, sel, prop) => page.evaluate(([sel, prop]) => { const m = getComputedStyle(document.querySelector(sel))[prop].match(/[\d.]+/g).map(Number); return Math.round((m[0] + m[1] + m[2]) / 3 * (m[3] ?? 1)); }, [sel, prop]);
  // the details of a long job scroll under the booth number, not over it
  await A.setViewportSize({ width: 1366, height: 600 });
  await A.evaluate(() => openDeskJob('late'));
  await wait(900);
  await quiet(A);
  const headPic = async () => { const r = await A.evaluate(() => { const b = document.querySelector('#jobsList > .is-open > .glass-ticket-card > .items-start.gap-3').getBoundingClientRect(); return { x: b.x + 2, y: b.y + 2, width: b.width - 4, height: b.height - 6 }; }); return (await A.screenshot({ clip: r, scale: 'css', animations: 'disabled' })).toString('base64'); };
  const top0 = await headPic();
  const scrolled = await A.evaluate(() => { const c = document.querySelector('#jobsList > .is-open > .glass-ticket-card'); c.scrollTop = 70; return c.scrollTop; });
  await wait(250);
  const top1 = await headPic();
  const moved = await helper.evaluate(async (two) => {
    const [a, b] = await Promise.all(two.map(async (s) => { const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); return x.getImageData(0, 0, i.width, i.height).data; }));
    let n = 0; for (let k = 0; k < a.length; k += 4) if (Math.abs(a[k] - b[k]) + Math.abs(a[k + 1] - b[k + 1]) + Math.abs(a[k + 2] - b[k + 2]) > 60) n++;
    return Math.round(n / (a.length / 4) * 10000) / 100;
  }, [top0, top1]);
  record('a long job scrolled down: nothing shows through the booth number and title', scrolled >= 40 && moved < 0.3, J({ scrolled, percentChanged: moved }));
  await A.setViewportSize({ width: 1440, height: 1200 });

  // no signal, a booth the page is not sure about
  await A.evaluate(() => updateLiveBadge('offline'));
  await wait(300);
  const ro = await look(A, '#liveBadge');
  await A.evaluate(() => updateLiveBadge('live'));
  await A.evaluate(() => { window.__find = draws.find; window.__list = draws.list; draws.list = new Map([['M01', [{ k: 'install', p: [['x']] }]]]); draws.find = () => ({ names: ['M01'], sure: false, from: 'text' }); draws.seen.clear(); const j = jobs.find(x => x.id === 'wait'); document.querySelector('#jobsList > .is-open > .glass-ticket-card > p.whitespace-pre-line').insertAdjacentHTML('afterend', jobDrawHtml(j)); draws.find = window.__find; draws.list = window.__list; draws.seen.clear(); });
  await wait(300);
  const rg = await look(A, '#jobsList > .is-open .jt-draw');
  await A.locator('#jobsList > .is-open .jt-draw').hover();
  await wait(300);
  const rgh = await look(A, '#jobsList > .is-open .jt-draw');
  await A.evaluate(() => document.querySelector('#jobsList > .is-open .jt-draw').remove());
  record('"offline" badge, and the drawing button when the booth is a guess (also under the mouse): readable', good(ro, 1) && good(rg, 3) && good(rgh, 3), J([ro.bad, rg.bad, rgh.bad, ro.texts, rg.texts]));

  // under the mouse: a row of the summary table, the button that clears the search, a sticker
  await A.evaluate(() => openSummaryModal());
  await wait(900);
  await A.locator('#summaryModal tbody tr').first().hover();
  await wait(350);
  const rsu = await look(A, '#summaryModal');
  await A.evaluate(() => closeModal('summaryModal'));
  await wait(350);
  await A.fill('#searchInput', 'ปลั๊ก');
  await wait(500);
  await A.locator('button[aria-label="ล้างคำค้นหา"]').hover();
  await wait(350);
  const clear = await light1(A, 'button[aria-label="ล้างคำค้นหา"]', 'color');
  await A.locator('button[aria-label="ล้างคำค้นหา"]').click();
  await A.evaluate(() => { toggleLineChat(true); toggleStickerTray(true); });
  await wait(600);
  await A.locator('#chatStickerGrid button').first().hover();
  await wait(350);
  const tile = await light1(A, '#chatStickerGrid button', 'backgroundColor');
  await A.evaluate(() => { toggleStickerTray(false); toggleLineChat(false); });
  record('under the mouse: summary row readable, clear-search ✕ light, sticker tile dark', good(rsu, 8) && clear > 150 && tile < 90, J({ row: rsu.bad.slice(0, 4), clear, tile }));

  // a new job slides into the list without a white flash; names of 5 letters stay on one line
  await wait(400);
  const fresh = await A.evaluate(async () => {
    const add = (id, booth) => jobs.push({ ...jobs.find(j => j.id === 'wait'), id, booth, createdAt: Date.now(), updatedAt: Date.now() });
    add('new1', 'STAGE'); add('new2', 'LOBBY'); renderJobs();
    await new Promise(r => setTimeout(r, 120));
    const rows = ['new1', 'new2'].map(id => document.querySelector(`.di-row[data-di="${id}"]`));
    const flash = rows.flatMap(r => r ? r.getAnimations().flatMap(a => a.effect.getKeyframes()) : []).map(k => k.backgroundColor).filter(Boolean).map(c => { const m = c.match(/[\d.]+/g).map(Number); return Math.round((m[0] + m[1] + m[2]) / 3 * (m[3] ?? 1)); });
    const lines = rows.map(r => { const t = r && r.querySelector('.di-av').firstChild, g = document.createRange(); if (!t) return 9; g.selectNodeContents(t); return new Set([...g.getClientRects()].map(b => Math.round(b.top))).size; });
    jobs = jobs.filter(j => !/^new/.test(j.id)); renderJobs();
    return { flash: [...new Set(flash)], lines };
  });
  record('a new job in the list: no white flash, a 5-letter booth stays on one line', fresh.flash.length > 0 && Math.max(...fresh.flash) < 90 && fresh.lines.every(n => n === 1), J(fresh));

  // the date of an appointment is not cut off
  await C.evaluate(() => { openDeskComposer(); [...document.querySelectorAll('#categoryPillsContainer button')].find(b => b.textContent.includes('งานนัดหมาย')).click(); });
  await wait(700);
  const dates = await C.evaluate(() => [...document.querySelectorAll('#createJobSection input[type=date], #createJobSection input[type=time]')].map(e => {
    const s = getComputedStyle(e), c = document.createElement('canvas').getContext('2d'); c.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    return { type: e.type, room: Math.round(e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)), need: Math.round(c.measureText(e.type === 'date' ? '28/12/2026' : '00:00 AM').width + 26) };
  }));
  await C.evaluate(() => closeDeskComposer());
  record('appointment form: the whole date and time fit', dates.length === 2 && dates.every(d => d.room >= d.need), J(dates));

  // ---------- 3) long booth names on a small screen ----------
  await A.setViewportSize({ width: 1280, height: 720 });
  const long = [];
  for (const booth of ['A1', 'C08.1', 'H25,H26', 'C08.1 TOYOTA', 'REGISTRATION ZONE B']) {
    long.push(await A.evaluate(async (booth) => {
      const j = jobs.find(j => j.id === 'wait'), keep = j.booth;
      j.booth = booth; renderJobs(); openDeskJob('wait');
      await new Promise(r => setTimeout(r, 500));
      const card = document.querySelector('#jobsList > .is-open > .glass-ticket-card').getBoundingClientRect(), box = document.querySelector('#jobsList > .is-open [data-booth-history]'), num = box.querySelector('.jt-booth-num');
      const input = document.querySelector('#jobsList > .is-open .jt-note-bar input[type=text]').getBoundingClientRect();
      const r = { booth, size: Math.round(parseFloat(getComputedStyle(num).fontSize)), wide: Math.round(box.getBoundingClientRect().width), over: num.scrollWidth - num.clientWidth, input: Math.round(card.bottom - input.bottom) };
      j.booth = keep; renderJobs();
      return r;
    }, booth));
  }
  record('booth number: big when short, smaller when long, never wider than its place, the message box stays on the card', long[0].size >= 40 && long[4].size < long[0].size && long.every(x => x.size >= 20 && x.wide <= 245 && x.over <= 1 && x.input > 4), J(long));

  // ---------- 4) the light rests (battery, office computers) ----------
  await A.setViewportSize({ width: 1440, height: 900 });
  if (base.gl) {
    await wait(9000);
    const idle = await draws(A, 1200);
    record('the light moves when the page opens, then stops drawing by itself', lightAtStart && moves && idle === 0, J([lightAtStart, moves, idle]));
  } else record('the light moves when the page opens, then stops drawing by itself', !HAS_GL, 'no WebGL here');

  // ---------- 5) phone <-> computer width ----------
  const P = await open('P', 'ช่างเอก', 'Electrical', { viewport: { width: 1024, height: 700 } }, mock, '#jobsList > [data-job-card="late"]');
  await wait(2500);
  await quiet(P);
  const light = (page) => page.evaluate(() => { const c = document.querySelector('.ph-light'); return c && Number(getComputedStyle(c).opacity); });
  const opacity = () => light(P);
  await P.evaluate(() => scrollTo({ top: 600, behavior: 'instant' }));
  await wait(400);
  const o1 = await opacity();
  await P.setViewportSize({ width: 1440, height: 900 });
  await until(P, () => document.querySelector('#deskIndexList .di-row'));
  await wait(700);
  await quiet(P);
  await wait(500);
  const o2 = await opacity(), rp = await look(P, '#deskNav, #appScreen');
  const desk = await light(C);
  record('a tablet turned sideways while scrolled down: the light is as strong as on any computer, page readable', o1 < 1 && o2 === desk && desk < 1 && good(rp, 30), J({ o1, o2, desk, ...rp }));
  await P.setViewportSize({ width: 1024, height: 700 });
  await until(P, () => document.querySelector('#jobsList .ph-card'));
  await P.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await wait(500);
  const o3 = await opacity();
  record('and turned back: the light is at full strength again', o3 === 1, J(o3));

  // ---------- 6) reduced motion ----------
  const R = await open('R', 'ช่างนิ่ง', 'Electrical', { reducedMotion: 'reduce' });
  await wait(1200);
  const still = await draws(R, 1000), shown = await R.evaluate(() => { const c = document.querySelector('.ph-light'); return !!c && (!document.documentElement.classList.contains('ph-gl') || getComputedStyle(c).display === 'block'); });
  record('"reduce motion": the light is there but never moves', shown && still === 0, J([shown, still]));

  // ---------- 7) no jobs yet, and a page still loading ----------
  const empty = createMock({ indexPath });
  const E = await open('E', 'ช่างว่าง', 'Electrical', {}, empty, null);
  await wait(2500);
  const re = await look(E, '#deskNav, #appScreen');
  record('no jobs yet: dark, every text readable', good(re, 12), say(re));
  await E.evaluate(() => { const box = document.createElement('div'); box.id = 'skelTest'; box.innerHTML = jobSkeletonHtml(); document.getElementById('jobsList').prepend(box); });
  await wait(300);
  const bone = await E.evaluate(() => { const c = (getComputedStyle(document.querySelector('#skelTest .jt-skel')).backgroundImage.match(/rgba?\([^)]+\)/g) || []).map(x => x.match(/[\d.]+/g).map(Number)), k = getComputedStyle(document.querySelector('#skelTest .jt-skel-card')).backgroundColor.match(/[\d.]+/g).map(Number); return { bone: Math.max(...c.map(m => (m[0] + m[1] + m[2]) / 3)), card: Math.round((k[0] + k[1] + k[2]) / 3 * (k[3] ?? 1)) }; });
  record('loading placeholders are dark', bone.bone < 90 && bone.card < 60, J(bone));

  // ---------- 8) the login page keeps its own look ----------
  const L = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' })).newPage();
  await empty.attach(L.context(), 'L');
  await L.goto(mock.APP_ORIGIN + '/');
  await L.waitForSelector('#loginName');
  await wait(800);
  const login = await L.evaluate(() => ({ screen: !document.getElementById('loginScreen').classList.contains('hidden'), light: !!document.querySelector('.ph-light') }));
  record('login page: no night light behind it', login.screen && !login.light, J(login));

  record('no page errors', errors.length === 0, errors.join(' | '));
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${measured} texts measured`);
  console.log(`${results.length - failed}/${results.length} passed`);
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
