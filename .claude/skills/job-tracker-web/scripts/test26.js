// Phone look, everyday situations found in review: nothing printed over anything else on a card, small delete buttons on
// photos, the overdue alert waits for the entrance, a slow first load says so, and closing a job always shows something.
// In-memory Supabase only. Run in Chromium and WebKit: JT_ENGINE=webkit bash run-tests.sh test26.js
const { chromium } = require('playwright');
const path = require('path');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
const J = JSON.stringify;
function record(name, ok, info = '') { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info !== '' ? '  — ' + info : ''}`); }
const until = (page, fn, arg, timeout = 15000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const PIC = 'data:image/svg+xml;utf8,' + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='40' height='30'><rect width='40' height='30' fill='#6B8'/></svg>");
const day = (min) => { const d = new Date(Date.now() + min * 60000), p = (n) => String(n).padStart(2, '0'); return { scheduledDate: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, scheduledTime: `${p(d.getHours())}:${p(d.getMinutes())}` }; };

function mockWith(list) {
  const mock = createMock({ indexPath }), now = Date.now();
  list.forEach(([id, min, over], i) => { const at = now - min * 60000;
    mock.db.jobs.set(id, { id, created_at: new Date(at).toISOString(), data: { seqNumber: i + 1, jobLabel: `ใบงานพิมพ์ครั้งที่ ${i + 1}`, jobMode: 'text', booth: id, category: 'งานทั่วไป', details: 'ปลั๊กไฟไม่ติด ' + i, scheduledDate: '', scheduledTime: '',
      status: 'รอรับใบงาน', createdBy: 'มายด์', createdByRole: 'กลุ่ม Counter', createdAt: at, updatedAt: at, images: [], closeImages: [], notes: [], followUpCount: 0, ...over } }); });
  return mock;
}
const DONE = { status: 'งานเสร็จแล้ว', acceptedBy: 'ช่างเอก', completedBy: 'ช่างเอก', completedAt: Date.now() - 3600000, closeNote: 'เรียบร้อย' };
const DOING = { status: 'กำลังทำ', acceptedBy: 'ช่างหนุ่ม', acceptedAt: Date.now() - 60000 };

(async () => {
  const browser = await chromium.launch(), errors = [];
  async function open(mock, tag, name, role, { size = { width: 360, height: 740 }, url = '/', slowJobs = 0, keepAlert = false } = {}) {
    const ctx = await browser.newContext({ viewport: size, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    await mock.attach(ctx, tag);
    let slowUntil = 0; // only the first seconds are slow, so nothing is still waiting when the page closes
    if (slowJobs) await ctx.route(/\/rest\/v1\/jobs/, async (route) => { slowUntil ||= Date.now() + slowJobs; await wait(Math.max(0, slowUntil - Date.now())); return route.fallback(); });
    await ctx.addInitScript(() => {
      try { localStorage.setItem('jt_push_banner_dismissed', '1'); } catch (e) {}
      window.__fx = []; window.__heads = []; window.__clash = 0; window.__alertAt = 0;
      document.addEventListener('DOMContentLoaded', () => {
        new MutationObserver(l => l.forEach(m => m.addedNodes.forEach(n => { if (!n.classList) return; if (n.classList.contains('ph-fly')) __fx.push(['fly']); if (n.classList.contains('ph-ring')) __fx.push(['ring', Math.round(parseFloat(n.style.left) || 0), Math.round(parseFloat(n.style.top) || 0)]); }))).observe(document.body, { childList: true });
        setInterval(() => {
          const c = document.querySelector('.ph-cap'), h = document.querySelector('.ph-head'), app = document.getElementById('appScreen');
          if (c && h && app && !app.classList.contains('hidden')) { const s = h.textContent.trim() + ' / ' + c.textContent.trim(); if (__heads[__heads.length - 1] !== s) __heads.push(s); }
          const al = document.getElementById('persistentAlertModal'), on = al && !al.classList.contains('hidden');
          if (on && !__alertAt) __alertAt = performance.now();
          if (on && (window.jtIntroBusy || document.documentElement.classList.contains('ph-pre') || document.querySelector('.ph-fly'))) __clash++;
        }, 30);
      });
    });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${tag}: ${e.message}`)); page.on('dialog', d => d.accept());
    await page.goto(mock.APP_ORIGIN + '/');
    if (await page.locator('#loginSwitchBtn').isVisible()) await page.locator('#loginSwitchBtn').click();
    await page.fill('#loginName', name); await page.selectOption('#loginRole', role);
    await page.locator('button.jt-go').first().evaluate(el => el.click());
    await page.waitForSelector('#appScreen:not(.hidden)');
    if (!keepAlert) { await until(page, () => jobs.length > 0 && document.querySelector('#jobsList > [data-job-card]') && isBusSubscribed && phHello.arrived && !phHello.held && !document.querySelector('.ph-fly')); await wait(700); await quiet(page); } // the overdue alert waits for the entrance
    return page;
  }
  const quiet = (page) => page.evaluate(() => { for (let i = 0; i < 40; i++) { const b = document.querySelector('#persistentAlertModal:not(.hidden) button'); if (!b) break; b.click(); } document.getElementById('toastContainer').innerHTML = ''; });
  const still = (page) => page.evaluate(() => new Promise(r => { let y = -1, n = 0; (function f() { n = scrollY === y && !document.querySelector('.ph-fly') ? n + 1 : 0; y = scrollY; n > 12 ? r() : setTimeout(f, 40); })(); }));

  async function cards() {
  // ---------- 1) nothing printed over anything else in the top row of a card ----------
  const booths = ['P07', 'M08.1', 'D12/13', 'HB12/14', 'HA11-HA12', 'WW12', 'MW08'];
  const m1 = mockWith(booths.flatMap((b, i) => [[b, 45, {}], [b + ' ', 5, { category: 'งานนัดหมาย', ...day(27 * 60 + i) }], [b + '  ', 200, { category: 'งานนัดหมาย', ...day(-130 - i) }], [b + '   ', 12, DOING]]).concat([['nob', 45, { booth: '', seqNumber: 128 }], ['nob2', 5, { booth: '', seqNumber: 88, category: 'งานนัดหมาย', ...day(27 * 60 + 9) }]]));
  const A = await open(m1, 'A', 'ช่างหนุ่ม', 'Electrical');
  for (const w of [320, 360, 390, 430, 820]) {
    await A.setViewportSize({ width: w, height: 760 }); await wait(500);
    const hit = await A.evaluate(() => { const out = []; document.querySelectorAll('#jobsList > [data-job-card]').forEach(c => { c.style.contentVisibility = 'visible'; c.querySelector('.glass-ticket-card').style.contentVisibility = 'visible'; });
      const box = (e) => { const r = document.createRange(); r.selectNodeContents(e); return [...r.getClientRects()].filter(q => q.width); };
      document.querySelectorAll('#jobsList > [data-job-card]').forEach(c => { const n = c.querySelector('.jt-booth-num, .ph-nob'); for (const s of c.querySelector('.ph-side').children) { const own = s.matches('.jt-st') ? [s.getBoundingClientRect()] : box(s); for (const a of box(n)) for (const b of own) { const x = Math.min(a.right, b.right) - Math.max(a.left, b.left), y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); if (x > 0 && y > 0) out.push(n.textContent.trim() + ' × ' + s.textContent.trim().slice(0, 16) + ' ' + Math.round(x)); } } });
      return { cards: document.querySelectorAll('#jobsList .ph-side').length, hit: out, wide: document.documentElement.scrollWidth - innerWidth }; });
    record(`${w} px: status, time and "late" never lie on the booth number (30 jobs, appointments too)`, hit.cards >= 30 && !hit.hit.length && hit.wide <= 0, J(hit));
  }
  await A.setViewportSize({ width: 360, height: 740 });

  // ---------- 2) delete buttons on photos: big enough to hit, not on top of the photo ----------
  // (measured once they stand still: the popup and each picture grow in, and a busy computer takes its time)
  const small = (page, sel) => page.evaluate(async (sel) => { let last = '', same = 0;
    for (let i = 0; i < 80 && same < 5; i++) { await new Promise(r => setTimeout(r, 100)); const at = [...document.querySelectorAll(sel)].map(b => { const r = b.getBoundingClientRect(); return [r.left, r.top, r.width].map(v => v.toFixed(1)).join(); }).join(' '); same = at && at === last ? same + 1 : 0; last = at; }
    return [...document.querySelectorAll(sel)].map(b => { const i = b.parentElement.querySelector('img').getBoundingClientRect(), r = b.getBoundingClientRect(), mid = document.elementFromPoint(i.left + i.width / 2, i.top + i.height / 2); return { b: [Math.round(r.width), Math.round(r.height)], cover: +(Math.max(0, Math.min(r.right, i.right) - Math.max(r.left, i.left)) * Math.max(0, Math.min(r.bottom, i.bottom) - Math.max(r.top, i.top)) / (i.width * i.height)).toFixed(2), photo: !!mid && mid.tagName === 'IMG' }; }); }, sel);
  const good = (l, n) => l.length === n && l.every(x => x.photo && x.cover <= .25 && Math.min(...x.b) >= 24);
  await A.evaluate((pic) => { openCloseJobModal('P07'); closeJobImages = [pic, pic, pic]; renderImagePreviews('close'); document.getElementById('closeImagePreview').scrollIntoView({ block: 'center' }); }, PIC); await wait(900);
  const c1 = await small(A, '#closeImagePreview button');
  record('closing a job: the photo itself can be tapped, its delete button is a small one in the corner', good(c1, 3), J(c1));
  await A.evaluate(() => { closeJobImages = []; closeModal('closeJobModal'); }); await wait(500);
  await A.evaluate((pic) => { addNotePendingImage('P07', pic); addNotePendingImage('P07', pic); }, PIC); await wait(600);
  await A.evaluate(() => document.querySelector('.ph-pend').scrollIntoView({ block: 'center', behavior: 'instant' })); await wait(400);
  const c2 = await small(A, '.ph-pend button');
  record('photos waiting in the job\'s chat: tapping the photo does not delete it', good(c2, 2), J(c2));
  await A.evaluate(() => clearNotePendingImage('P07'));
  const B = await open(m1, 'B', 'มายด์', 'กลุ่ม Counter');
  await B.evaluate((pic) => { const j = jobs.find(j => j.id === 'P07'); j.jobMode = 'photo'; openEditJobModal('P07'); editJobImages = [pic, pic]; renderImagePreviews('edit'); document.getElementById('editImagePreview').scrollIntoView({ block: 'center' }); }, PIC); await wait(900);
  const c3 = await small(B, '#editImagePreview button');
  record('editing a job: the same small delete button', good(c3, 2), J(c3));
  await B.evaluate(() => closeModal('editJobModal'));

  // ---------- 3) the button order staff already know ----------
  const order = await B.evaluate(() => [...document.querySelector('[data-job-card="P07"] .jt-actions').querySelectorAll('button')].map(b => b.textContent.replace(/\s+/g, ' ').trim()));
  record('Counter: the first button is still "แก้ไข" ("ตามงาน" rings the electricians\' phones, so it must not take its place)', /^แก้ไข/.test(order[0]) && /^ตามงาน/.test(order[1]), J(order));
  await A.context().close(); await B.context().close();
  }
  async function motion() {

  // ---------- 4) opening the app with an overdue job: first the entrance, then the alert ----------
  const m2 = mockWith([['P07', 45, {}], ['M01', 4, {}], ['K11', 90, DONE]]);
  const C = await open(m2, 'C', 'ช่างหนุ่ม', 'Electrical', { keepAlert: true });
  const cAlert = await until(C, () => window.__alertAt > 0, null, 12000);
  await wait(300);
  record('signing in with an overdue job: the alert comes, but only after the spark has landed', cAlert && await C.evaluate(() => __clash) === 0, J(await C.evaluate(() => [__clash, Math.round(__alertAt)])));
  await quiet(C);
  await C.goto(m2.APP_ORIGIN + '/?intro=1', { waitUntil: 'commit' });
  const cAgain = await until(C, () => window.__alertAt > 0, null, 25000);
  await wait(300);
  const c4 = await C.evaluate(() => ({ clash: __clash, title: document.getElementById('alertModalTitle').textContent, list: getComputedStyle(document.getElementById('jobsList')).opacity }));
  record('opening scene with an overdue job: the alert does not cover the entrance either', cAgain && c4.clash === 0 && /ล่าช้า/.test(c4.title) && c4.list === '1', J(c4));
  await C.context().close();

  // ---------- 5) first sign-in on a slow network, everything already closed ----------
  const m3 = mockWith([['K11', 90, DONE], ['B2', 80, DONE]]);
  const D = await open(m3, 'D', 'ช่างหนุ่ม', 'Electrical', { slowJobs: 3000, keepAlert: true });
  await until(D, () => jobs.length === 2 && document.querySelector('.ph-head')?.dataset.kind === 'all', null, 20000); await wait(1500);
  const d = await D.evaluate(() => ({ heads: __heads, played: phHello.finaleAt > 0 }));
  record('slow first load: says it is loading, never "ยังไม่มีใบงาน"', d.heads.some(h => /กำลังโหลด/.test(h)) && !d.heads.some(h => /ยังไม่มีใบงาน/.test(h)), J(d.heads));
  record('jobs that were closed long ago do not set off the "all closed" finale', !d.played && d.heads[d.heads.length - 1].startsWith('ปิดครบทุกใบแล้ว'), J(d.played));
  await D.context().close();
  const m4 = mockWith([]);
  const E = await open(m4, 'E', 'ช่างหนุ่ม', 'Electrical', { slowJobs: 700, keepAlert: true });
  record('no jobs at all: once loaded it says so', await until(E, () => /ยังไม่มีใบงาน/.test(document.querySelector('.ph-cap')?.textContent || ''), null, 9000), J(await E.evaluate(() => __heads)));
  await E.context().close();

  // ---------- 6) closing a job always shows something, also when the card moves to the end of the list ----------
  const m5 = mockWith([['B01', 9, DOING], ['B02', 8, {}], ['B03', 7, {}], ['B04', 6, {}], ['B05', 5, {}], ['B06', 4, {}]]);
  const [F, G] = [await open(m5, 'F', 'ช่างหนุ่ม', 'Electrical'), await open(m5, 'G', 'มายด์', 'กลุ่ม Counter')];
  const top = async (page, id, off) => { await page.evaluate(([id, off]) => { for (let i = 0; i < 6; i++) { const c = document.querySelector(`[data-job-card="${id}"]`); window.scrollTo({ top: c.getBoundingClientRect().top + scrollY - off, behavior: 'instant' }); } }, [id, off]); await still(page); await page.evaluate(() => { __fx = []; }); };
  const close = async (page, id) => { await page.evaluate((id) => openCloseJobModal(id), id); await wait(500); await page.evaluate(() => { document.getElementById('closeJobNote').value = 'เรียบร้อย'; confirmCloseJob(); }); };
  const flew = async (page) => { await until(page, () => __fx.some(x => x[0] === 'fly'), null, 7000); await wait(300); };
  await F.evaluate(() => acceptJob('B06')); await until(G, () => jobs.find(j => j.id === 'B06').status === 'กำลังทำ'); await wait(1600);
  await top(F, 'B06', 90); await top(G, 'B06', 90);
  await close(F, 'B06');
  await flew(F); await flew(G);
  const f1 = await F.evaluate(() => __fx), g1 = await G.evaluate(() => __fx);
  record('closing your own job while others are open: a spark leaves the place where the card was', f1.some(x => x[0] === 'fly') && f1.some(x => x[0] === 'ring' && x[2] > 40 && x[2] < 740), J(f1));
  record('a colleague closing a job you are looking at: the same', g1.some(x => x[0] === 'fly') && g1.some(x => x[0] === 'ring' && x[2] > 40 && x[2] < 740), J(g1));
  // accepting: the status pill changes at the tap and never shows the old status again when the spark lands
  const pill = await F.evaluate(async () => {
    const j = jobs.find(x => x.status === 'รอรับใบงาน'), card = () => document.querySelector(`#jobsList > [data-job-card="${j.id}"]`), t0 = performance.now(), old = [];
    card().scrollIntoView({ block: 'center' }); await new Promise(r => setTimeout(r, 700)); acceptJob(j.id); const t1 = performance.now();
    while (performance.now() - t1 < 2600) { await new Promise(r => requestAnimationFrame(r)); if (card().querySelector('[data-st]')?.dataset.old) old.push(Math.round(performance.now() - t1)); }
    return { first: old[0], last: old[old.length - 1], gaps: old.filter((t, i) => i && t - old[i - 1] > 300).length, text: card().querySelector('[data-st]').textContent };
  });
  record('accepting a job: the pill rolls to the new status once, at the tap', pill.text === 'กำลังทำ' && pill.first < 500 && !pill.gaps, J(pill));
  for (const id of ['B02', 'B03', 'B04', 'B05']) { m5.db.jobs.get(id).data = { ...m5.db.jobs.get(id).data, ...DONE, updatedAt: Date.now() }; }
  await F.evaluate(() => fetchJobs()); await until(F, () => jobs.filter(j => j.status !== 'งานเสร็จแล้ว').length === 1); await wait(1500);
  await F.evaluate(() => { document.getElementById('jobsList').style.paddingBottom = '900px'; }); await top(F, 'B01', 60);
  const y = await F.evaluate(() => scrollY);
  await G.evaluate(() => fetchJobs()); await G.evaluate(() => scrollTo({ top: 0, behavior: 'instant' })); await wait(1200); // the colleague sees the headline
  const words = G.evaluate(async () => {
    const end = performance.now() + 9000, head = document.querySelector('.ph-head'), cap = document.querySelector('#heroToday .ph-cap'), delay = (e) => Math.max(0, ...e.getAnimations().map(a => a.effect.getTiming().delay));
    while (head.dataset.kind !== 'all' && performance.now() < end) await new Promise(r => requestAnimationFrame(r));
    return [...head.querySelectorAll('.ph-w'), cap].map(delay);
  });
  await close(F, 'B01'); await flew(F);
  const f2 = await F.evaluate(() => ({ fx: __fx, y: Math.round(scrollY), kind: document.querySelector('.ph-head').dataset.kind }));
  record('closing the last job while scrolled down to it: the spark still flies there', y > 260 && f2.kind === 'all' && f2.fx.some(x => x[0] === 'fly'), J([y, f2]));
  const said = await words;
  record('every job closed: the new headline comes at once, the space is not left empty first', said.length === 3 && said[0] > 0 && said[0] <= 150 && said[2] <= 320, J(said));

  }
  await Promise.all([cards(), motion()]);
  // ---------- 7) every job type has its own colour on the card, the same as its filter chip ----------
  for (const w of [320, 360]) {
    const TYPES = ['งานทั่วไป', 'งานเร่งด่วน', 'งานเพิ่มเติม', 'งานแก้ไข', 'งานนัดหมาย'], when = { scheduledDate: '2099-12-31', scheduledTime: '10:30' };
    const m6 = mockWith([...TYPES.map((category, i) => ['HA' + (11 + i), 9 - i, { category, ...(i === 4 ? when : {}) }]), ...TYPES.map((category, i) => ['MW0' + i, 60 + i, { category, ...(i === 4 ? day(-130) : {}) }]), ['N1', 40, { booth: '', category: 'งานเพิ่มเติม' }], ['K1', 41, { ...DOING, category: 'งานแก้ไข' }], ['K2', 42, { ...DONE, category: 'งานนัดหมาย', ...when }]]);
    const H = await open(m6, 'H' + w, 'มายด์', 'กลุ่ม Counter', { size: { width: w, height: 740 } }); await still(H);
    await H.evaluate(() => document.querySelectorAll('.job-slot, .glass-ticket-card, [data-job-card]').forEach(e => { e.style.contentVisibility = 'visible'; }));
    const t = await H.evaluate(async (TYPES) => {
      const rgb = (c) => c.match(/[\d.]+/g).map(Number), hue = ([r, g, b]) => { const M = Math.max(r, g, b), d = M - Math.min(r, g, b); return d < 30 ? null : Math.round(((M === r ? (g - b) / d + 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60) % 360); };
      const strong = (e) => { const s = getComputedStyle(e), b = rgb(s.backgroundColor); return (b[3] ?? 1) > .6 ? b : rgb(s.color); }; // filled label, or a soft one with coloured text
      const cards = jobs.map(j => { const c = document.querySelector(`[data-job-card="${j.id}"]`), e = c.querySelector('.ph-cat'); if (!e) return { type: j.category }; const r = e.getBoundingClientRect(), side = c.querySelector('.ph-side').getBoundingClientRect(), num = c.querySelector('.jt-booth-num, .ph-nob').getBoundingClientRect(); return { type: j.category, says: e.textContent, once: c.innerText.split(j.category).length === 2, hue: hue(strong(e)), clear: (r.right <= side.left || [...c.querySelector('.ph-side').children].every(k => { const q = k.getBoundingClientRect(); return q.left >= r.right || q.top >= r.bottom; })) && r.bottom <= num.top + 6 && r.left >= 0 && e.scrollWidth <= e.clientWidth + 1 }; });
      const chip = Object.fromEntries([...document.querySelectorAll('.glass-category-tile')].map(b => [TYPES.find(t => b.textContent.includes(t)), b.querySelector('span')]).filter(x => x[0]).map(([t, d]) => [t, hue(rgb(getComputedStyle(d).backgroundColor))]));
      const form = {}; // Counter's form: the chosen type fills its button with the same colour
      for (const k of TYPES) { selectNewJobCategory(k); await new Promise(r => setTimeout(r, 350)); form[k] = hue(strong([...document.querySelectorAll('#categoryPillsContainer > button')].find(b => b.textContent.trim() === k))); }
      return { cards, chip, form };
    }, TYPES);
    const by = Object.fromEntries(TYPES.map(k => [k, [...new Set(t.cards.filter(c => c.type === k).map(c => c.hue))]])), hues = TYPES.map(k => by[k][0]);
    const near = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
    record(`${w} px: every job type has its own colour, also without a booth, in progress and closed`, t.cards.length === 13 && t.cards.every(c => c.says === c.type && c.once && c.clear && typeof c.hue === 'number') && TYPES.every(k => by[k].length === 1) && hues.every((h, i) => hues.every((g, k) => i === k || near(h, g) >= 15)), J([by, t.cards.length, t.cards.filter(c => !c.clear || !c.once || c.says !== c.type || typeof c.hue !== 'number')]));
    record(`${w} px: the label has the colour of its filter chip`, Object.keys(t.chip).length === 4 && Object.entries(t.chip).every(([k, h]) => near(h, by[k][0]) <= 20), J([t.chip, by]));
    record(`${w} px: choosing a type in Counter's form shows that colour`, TYPES.every(k => typeof t.form[k] === 'number' && near(t.form[k], by[k][0]) <= 20), J(t.form));
    const dull = await H.evaluate((TYPES) => { const lum = (c) => { const f = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; }, bad = [];
      const check = (e, what) => { const s = getComputedStyle(e), n = (c) => c.match(/[\d.]+/g).map(Number), b = n(s.backgroundColor), a = b[3] ?? 1, back = [0, 1, 2].map(i => b[i] * a + [122, 90, 30][i] * (1 - a)), x = lum(n(s.color).slice(0, 3)), y = lum(back), k = (Math.max(x, y) + .05) / (Math.min(x, y) + .05); if (k < 4.5) bad.push(what + ' ' + k.toFixed(1)); };
      document.querySelectorAll('.ph-cat').forEach(e => check(e, e.textContent)); return bad; }, TYPES);
    record(`${w} px: every type label is easy to read`, !dull.length, J(dull));
    await H.context().close();
  }
  record('no page errors', errors.length === 0, errors.slice(0, 4).join(' | '));
  await browser.close();
  const ok = results.filter(r => r.ok).length;
  console.log(`\n${ok}/${results.length} passed`);
  process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
