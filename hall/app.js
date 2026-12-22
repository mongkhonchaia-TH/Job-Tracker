// หน้าฮอลล์ 3 มิติ (อยู่ใน iframe ที่ index.html เปิดให้ ดู JTHall ใน index.html)
// ใบงานทั้งหมดมาจากหน้าเว็บหลักผ่าน Px หน้านี้ไม่ต่อเรียลไทม์เอง อ่านฐานข้อมูลเฉพาะแปลน (event_plans)
const Px = parent.JTHall;
const $ = s => document.querySelector(s), esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const wide = matchMedia('(min-width:980px)'), flat = matchMedia('(max-width:979px) and (max-height:500px) and (orientation:landscape)');
const ic = { list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01', sum: 'M5 20V10M12 20V4M19 20v-7', plug: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4', back: 'M15 5l-7 7 7 7', up: 'M12 20V5M6 11l6-6 6 6', map: 'M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2zM9 4v14M15 6v14', tick: 'M5 13l4 4L19 7', job: 'M7 3h10v18l-5-3-5 3zM10 8h4M10 12h4', pap: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h4', go: 'M9 5l7 7-7 7' };
const svg = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${ic[n]}"/></svg>`;
const keep = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } } };
const KEY = 'jt_hall_plan', me = Px.me();
const min = t => Math.max(0, Math.floor((Date.now() - t) / 60000)), ago = t => { const m = min(t); return m < 60 ? `${m} น.` : m < 1440 ? `${Math.floor(m / 60)} ชม.` : `${Math.floor(m / 1440)} วัน`; };
const day = t => new Date(t).toDateString() === new Date().toDateString() ? '' : new Date(t).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) + ' ', hm = t => day(t) + new Date(t).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false }) + ' น.';

// ---------- แปลนของงาน ----------
let PLAN = null, state = 'load', B0 = {}, PM = {}, find = null, spotted = new Map(); // state: load กำลังโหลด | ok มีแปลน | none ยังไม่มี | fail โหลดไม่ได้
const isCode = n => /^[A-Z]{1,3}\d{1,3}(\.\d{1,2}|[A-Z])?$/.test(n);
function useEvent() {
  const ev = PLAN && PLAN.ev; Hall.use(ev); B0 = Object.fromEntries(Hall.BOOTHS.map(b => [b.name, b])); PM = ev ? pitMap(ev) : {}; ((ev && ev.off) || []).forEach(n => { B0[n] = { name: n, zone: isCode(n) ? /^[A-Z]+/.exec(n)[0] : 'ส่วนกลาง', com: isCode(n) ? 0 : 1, off: true }; });
  find = ev ? boothFinder(Object.keys(B0)) : null; spotted.clear(); place();
}
const bi = n => B0[n] || { name: n, zone: 'อื่น ๆ', com: isCode(n) ? 0 : 1, off: true }, zoneOf = n => bi(n).zone, com = n => bi(n).com, tag = n => com(n) === 2 ? 'ร้าน' : 'กลาง', bname = n => com(n) ? n : 'บูธ ' + n;
const evCount = ev => { const k = ev.booths.filter(b => b.k).length; return [`${ev.booths.length - k} บูธ`, k && `${k} พื้นที่`, ev.off.length && `ยังไม่มีตำแหน่ง ${ev.off.length}`].filter(Boolean).join(' · '); };
const soon = (p, ms) => Promise.race([p, new Promise((r, no) => setTimeout(() => no(new Error('TIMEOUT')), ms))]);
async function ask(col) { const sb = Px.sb(); if (!sb) throw new Error('OFFLINE'); const { data, error } = await soon(sb.from('event_plans').select(col).eq('id', 'plan').maybeSingle(), 15000); if (error) throw error; return data; }
let turn = 0; // กันคำตอบเก่ามาทับแปลนที่เพิ่งบันทึก
async function checkPlan() { // ถามแค่เลขแปลนก่อน (ไม่กี่ไบต์) เปลี่ยนแล้วจึงโหลดทั้งแปลน
  const t = ++turn, a = await ask('pid:data->>id'), id = a ? a.pid : null; if (t !== turn) return; if (state === 'ok' ? id === PLAN.id : state === 'none' && !id) return;
  const p = id ? (await ask('data') || {}).data || null : null; if (t === turn) newPlan(p);
}
function newPlan(p, msg) {
  const was = state; if (p && !(p.ev && Array.isArray(p.ev.booths))) p = null; PLAN = p; state = p ? 'ok' : 'none'; keep.set(KEY, p); if (!up) return; if (Setup.on) return void (Setup.stale = true); cur = curB = pp = null; tab = 'jobs';
  if (!wide.matches) snap('half'); if (hallUp()) H.rise(); homeBtn(false); render(); toast(msg || (p ? (was === 'ok' ? 'แปลนเปลี่ยนแล้ว เปิดแปลนใหม่ให้' : 'เปิดแปลนของงานนี้แล้ว') : 'แปลนถูกล้างแล้ว'));
}

// ---------- ใบงานจริง ----------
const ST = { wait: 'รอรับ', work: 'กำลังทำ', late: 'ล่าช้า', done: 'ปิดแล้ว' }, order = { late: 0, wait: 1, work: 2, done: 3 };
let jobs = [], raw = '', all = [], AT = {}, PITS = {}, tab = 'jobs', cur = null, curB = null, filt = null, more = 60, H = null, up = false, pp = null, pmain = null, ptyped = '';
const job = id => jobs.find(j => j.id === id), at = n => AT[n] || [], lead = n => at(n)[0], cnt = s => jobs.filter(j => j.st === s).length, code = n => com(n) ? tag(n) : n;
const byNeed = (a, z) => order[a.st] - order[z.st] || (z.doneAt || z.t) - (a.doneAt || a.t);
function pull() { // true = มีอะไรเปลี่ยน
  const l = Px.jobs(), s = JSON.stringify(l); if (s === raw) return false; const had = all.length; raw = s; all = l; place(); if (had && !all.length) checkPlan().catch(() => {}); return true; // ใบงานหายหมด = น่าจะเพิ่งรีเซ็ต แปลนก็ไปด้วย
}
function place() { // วางใบงานลงบูธ
  jobs = all.filter(j => j.st !== 'off').map(j => { const k = j.booth + '\n' + j.d; let r = spotted.get(k); if (!r) spotted.set(k, r = find ? find(j.booth, j.d) : { names: [], sure: false, from: '' }); return { ...j, bs: r.names, sure: r.sure, from: r.from }; }).sort(byNeed);
  AT = {}; jobs.forEach(j => j.bs.forEach(n => (AT[n] = AT[n] || []).push(j))); // เรียงแล้ว ใบแรกของบูธคือใบที่ด่วนสุด
  PITS = {}; const ev = PLAN && PLAN.ev; if (!ev) return; ev.booths.forEach(b => { if (b.pit) PITS[b.n] = { p: b.pit, by: 'Excel', t: 0 }; }); for (const n in ev.offpit) PITS[n] = { p: ev.offpit[n], by: 'Excel', t: 0 };
  all.forEach(j => { for (const n in j.pits || {}) { const q = j.pits[n], t = q && +q.t || 0; if (q && B0[n] && typeof q.p === 'string' && PITNAME.test(q.p) && !(PITS[n] && PITS[n].t >= t && PITS[n].by !== 'Excel')) PITS[n] = { p: q.p, by: String(q.by || ''), t }; } }); // หลุมที่ช่างใส่ไว้ ใช้อันล่าสุดของบูธนั้น
  const re = PLAN.recheck || {}; for (const n in PITS) if (PITS[n].by !== 'Excel' && ev.grid && (!spot(PITS[n].p) || re[n] >= PITS[n].t)) PITS[n].old = true;
}
// ---------- แบบติดตั้ง / แบบหลุมไฟ: รายการกับหน้าดูแบบอยู่ที่หน้าเว็บหลัก (Px.draws) ----------
let dv = -1, DR = new Set();
function pullDraws() { if (Px.draws.ver === dv) return false; dv = Px.draws.ver; DR = new Set(Px.draws.names()); if (H) H.marks([...DR]); return true; }
const hasDraw = j => j.bs.some(n => DR.has(n));
const drawBtn = n => DR.has(n) ? `<button class="key drawb" data-a="draw">${svg('pap')}ดู${esc(Px.draws.kind(n))}<small>${Px.draws.pages(n)} แผ่น</small></button>` : '';
const drawBar = () => DR.size ? `<button class="dbar" data-a="draws">${svg('pap')}<span><b>มีแบบ ${DR.size} บูธ</b><small>${esc(Px.draws.kind())}</small></span>${svg('go')}</button>` : '';
let shown = {}, shownPit = {};
function syncHall(ani) { // เปลี่ยนเฉพาะบูธที่ต่างจากที่แสดงอยู่
  if (!H) return; const now = {}; for (const n in AT) if (H.byName[n]) now[n] = lead(n).st + (lead(n).who ? '+' : ''); let k = 0;
  for (const n in PITS) if (H.byName[n] && shownPit[n] !== PITS[n].p) { shownPit[n] = PITS[n].p; const s = spot(PITS[n].p); if (s) H.confirm(n, s); }
  for (const n in { ...shown, ...now }) if (shown[n] !== now[n]) H.status(n, now[n] ? now[n].replace('+', '') : null, /\+$/.test(now[n] || ''), ani && !document.hidden && ++k < 6); shown = now;
}
// เลขหลุม -> จุดบนแปลน (7B4 = ช่องย่อย 4 ของหลุม 7B)
function spot(p) { const s = pitAt(PM, p); return s && { x: s[0], y: s[1] }; }
const pitVal = n => { const c = PITS[n], b = bi(n); return c ? { t: 'หลุมที่ใช้จริง', v: c.p, by: c.by === 'Excel' ? 'จากไฟล์ Excel' : `${c.by} ยืนยัน`, old: c.old, ok: 1 } : b.off ? { t: 'ตำแหน่ง', v: 'ยังไม่มีในแปลน', long: 1 } : b.area ? { t: 'หลุมในพื้นที่', v: Hall.PIT[n], long: 1 } : Hall.PIT[n] ? { t: 'หลุมใกล้บูธ (คาดเดา)', v: Hall.PIT[n], alt: Hall.PIT2[n] } : { t: 'หลุม', v: 'แปลนไม่มีข้อมูล', long: 1 }; };
const pitTxt = n => { const p = pitVal(n); return p.ok ? `หลุม ${p.v}` : bi(n).off ? 'ยังไม่มีตำแหน่งในแปลน' : bi(n).area ? `หลุมในพื้นที่ ${p.v}` : Hall.PIT[n] ? `ใกล้หลุม ${p.v}` : ''; };

// ---------- จังหวะภาพ: ภาษาเดียวกับฉากเปิด (เก่าปัดออกแบบเร่ง ใหม่เข้ามาแบบผ่อน คำโผล่ทีละคำจากเบลอ) ----------
const RM = matchMedia('(prefers-reduced-motion: reduce)'), IN = 'cubic-bezier(.16,1,.3,1)', OUT = 'cubic-bezier(.4,0,1,1)';
const A = (el, kf, ms, delay = 0, ease = IN) => el && el.animate && !RM.matches ? el.animate(kf, { duration: ms, delay, easing: ease, fill: 'backwards' }) : null;
const cutter = window.Intl && Intl.Segmenter ? new Intl.Segmenter('th', { granularity: 'word' }) : null;
function words(el, delay = 0, step = 45) {
  if (!el || RM.matches) return; const t = el.textContent, l = cutter ? [...cutter.segment(t)].map(x => x.segment) : [t]; if (l.length > 24) return A(el, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], 320, delay);
  el.innerHTML = l.map(x => x.trim() ? `<span class="w">${esc(x)}</span>` : ' ').join('');
  el.querySelectorAll('.w').forEach((w, i) => A(w, [{ opacity: 0, transform: 'translateY(10px)', color: 'transparent', textShadow: '0 0 14px #9CC4FF' }, { opacity: 1, offset: .45 }, { opacity: 1, transform: 'none' }], 420, delay + i * step));
}
function reveal(el, delay = 0) {
  if (RM.matches) return; const l = [...el.children].flatMap(c => c.id === 'rows' || c.matches('.sum') ? [...c.children] : [c]).slice(0, 16);
  l.forEach((c, i) => A(c, [{ opacity: 0, transform: 'translateX(18px)' }, { opacity: 1, transform: 'none' }], 300, delay + i * 30));
  el.querySelectorAll('h3').forEach(x => words(x, delay + 40));
  el.querySelectorAll('.z>i>i').forEach((x, i) => A(x, [{ transform: 'scaleX(0)' }, { transform: 'none' }], 520, delay + 160 + i * 70));
  el.querySelectorAll('[data-count]').forEach(x => count(x, 0, +x.dataset.count, delay + 80));
}
function count(el, a, b, delay = 0) { if (RM.matches || a === b) { el.textContent = b; return; } const t0 = performance.now() + delay, f = t => { const k = Math.max(0, Math.min(1, (t - t0) / 520)); el.textContent = Math.round(a + (b - a) * (1 - Math.pow(1 - k, 3))); if (k < 1 && el.isConnected) requestAnimationFrame(f); }; el.textContent = a; requestAnimationFrame(f); }
function sweep(el) { // ถ่ายภาพของเก่าไว้แล้วปัดออก ของใหม่ใช้งานได้ทันที ไม่ต้องรอ
  if (RM.matches || !el.firstElementChild || !el.offsetWidth) return; el.parentNode.querySelectorAll('.ghost').forEach(x => x.remove()); const g = el.cloneNode(true); [g, ...g.querySelectorAll('*')].forEach(x => { x.removeAttribute('id'); for (const k of Object.keys(x.dataset || {})) delete x.dataset[k]; }); g.className = 'ghost'; g.inert = true; g.setAttribute('aria-hidden', 'true');
  const v = getComputedStyle(el); Object.assign(g.style, { padding: v.padding, overflow: 'hidden', display: v.display, flexDirection: v.flexDirection }); el.parentNode.append(g); g.scrollTop = el.scrollTop; const a = A(g, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-22px)' }], 125, 0, OUT); if (a) a.onfinish = () => g.remove(); else g.remove();
}

// ---------- หน้าจอ ----------
let cv = $('#cv');
function inset() {
  const w = innerWidth, h = innerHeight; if (wide.matches) return { l: 436, r: 404, t: 84, b: 30 }; if (flat.matches) return { l: 4, r: w / 2 + 4, t: 58, b: 4 };
  return { l: 4, r: 4, t: 62, b: h - ($('#sheet').classList.contains('low') ? h - 172 : h * .46) + 6 };
}
const who = j => j.st === 'done' ? `${j.closer || j.who || 'ช่าง'} ปิดงาน` : j.who ? `${j.who} รับแล้ว` : `${j.by || 'Counter'} ส่ง`;
const row = j => { const n = j.bs[0]; return `<button class="row" data-j="${esc(j.id)}" aria-current="${cur === j.id}"><span class="bn ${n ? j.st : 'no'}">${n ? esc(code(n)) : '?'}${j.bs.length > 1 ? `<small>+${j.bs.length - 1}</small>` : ''}</span><span class="d">${esc(j.d || (j.pics ? `ใบงานรูปภาพ ${j.pics} รูป` : 'ไม่มีรายละเอียด'))}</span><span class="tm">${hasDraw(j) ? `<svg class="i pap" viewBox="0 0 24 24" role="img" aria-label="มีแบบ"><path d="${ic.pap}"/></svg>` : ''}${ago(j.st === 'done' && j.doneAt || j.due)}</span><span class="m">${!n && j.booth ? `<b style="color:var(--ink)">${esc(j.booth)}</b> ` : n && com(n) ? `<b style="color:var(--ink)">${esc(n)}</b> ` : ''}${esc(who(j))} ${esc(j.type)}</span><span class="st ${j.st}">${ST[j.st]}</span></button>`; };
const IS = { open: j => j.st !== 'done', wait: j => j.st === 'wait', work: j => j.st === 'work', late: j => j.st === 'late', done: j => j.st === 'done' };
const nowFilt = () => filt || (jobs.some(IS.open) || !jobs.length ? 'open' : 'done');
function emptyHtml() {
  if (state === 'fail') return `<div class="empty"><b>โหลดแปลนไม่ได้</b><p>เช็กเน็ตแล้วลองใหม่ ใบงานในหน้าหลักยังใช้ได้ตามปกติ</p><button class="key blue wide" data-a="retry">ลองใหม่</button></div>`;
  return `<div class="empty"><b>ยังไม่มีแปลนของงานนี้</b><p>${me.role === 2 ? 'พอหัวหน้าใส่แปลนกับรายชื่อบูธ บูธจะขึ้นในฮอลล์นี้' : 'ใส่แปลนกับรายชื่อบูธ แล้วใบงานจะขึ้นที่บูธในฮอลล์ให้เอง'}</p>${me.role === 2 ? '' : '<button class="key blue wide" data-a="setup" style="min-height:54px;font-size:17px">ตั้งค่างานใหม่</button>'}</div>`;
}
function listHtml() {
  if (!PLAN) return emptyHtml(); const ev = `<p class="evn">${esc(PLAN.name || 'งานปัจจุบัน')}<br><span>${evCount(PLAN.ev)}</span></p>`; if (!jobs.length) return `<h3>ใบงาน</h3>${ev}${drawBar()}<p class="none">ยังไม่มีใบงาน พอมีใบแรก จะขึ้นที่บูธในฮอลล์เอง</p>`;
  const now = nowFilt(), l = jobs.filter(IS[now]), on = l.filter(j => j.bs.length), off = l.filter(j => !j.bs.length);
  return `<h3>ใบงาน</h3>${ev}${drawBar()}<div class="sw" role="group" aria-label="กรองสถานะ">${[['open', 'ยังไม่ปิด'], ['wait', 'รอรับ'], ['work', 'กำลังทำ'], ['late', 'ล่าช้า'], ['done', 'ปิดแล้ว']].map(x => `<button data-f="${x[0]}" aria-pressed="${now === x[0]}">${x[1]} <b>${jobs.filter(IS[x[0]]).length}</b></button>`).join('')}</div><div id="rows">${on.slice(0, more).map(row).join('') || (off.length ? '' : `<p class="none">${now === 'open' ? 'ปิดครบทุกใบแล้ว' : 'ไม่มีใบงานในกลุ่มนี้'}</p>`)}</div>${on.length > more ? `<button class="key wide more" data-a="more">แสดงอีก ${Math.min(60, on.length - more)} ใบ</button>` : ''}
  ${off.length ? `<h4 class="sep">ไม่พบบูธในแปลน ${off.length} ใบ</h4><p class="note">แก้เลขบูธในใบงาน แล้วจะขึ้นที่บูธเอง</p>${off.slice(0, 60).map(row).join('')}` : ''}`;
}
// ---------- หลุมที่ใช้จริง: ช่างแตะช่องที่ต่อสายครั้งเดียว ใบต่อไปของบูธนี้ขึ้นเลขจริงเลย ----------
const can = () => me.role === 1;
function factsHtml(n) {
  const p = pitVal(n); return `<div class="facts"><dl><dt>${p.t}</dt><dd class="${p.long ? '' : 'mono '}${p.ok ? 'real' : ''}" style="font-size:${p.long ? 15 : 20}px">${esc(p.v)}${p.alt ? `<span class="or"> หรือ ${esc(p.alt)}</span>` : ''}</dd>${p.by ? `<dd class="pby">${esc(p.by)}</dd>` : ''}</dl>
  ${p.old ? '<p class="warn">แปลนเปลี่ยนจากตอนที่ใส่เลขนี้ เช็กหลุมอีกครั้ง</p>' : ''}${can() && pp !== n ? `<button class="key pitb" data-a="pit">${svg('plug')}${p.ok ? 'แก้เลขหลุม' : 'ใส่หลุมที่ใช้จริง'}</button>` : ''}${drawBtn(n)}</div>${can() && pp === n ? pickHtml(n) : ''}`;
}
const showFacts = () => { const f = document.querySelector('.pane .facts'); if (f) f.scrollIntoView({ block: 'nearest', behavior: 'auto' }); };
function pickHtml(n) {
  const b = bi(n), mainOf = p => (p || '').split(', ')[0].replace(/\d$/, ''), now = PITS[n] ? PITS[n].p : '', list = [...new Set([mainOf(now) || null, ...(b.area ? Hall.PIT[n].split(', ') : [Hall.PIT[n], Hall.PIT2[n]])].filter(m => PM[m]))], many = list.length > 3, show = pmain && PM[pmain] ? (many ? [pmain] : [...new Set([...list, pmain])]) : many ? [list[0]] : list;
  show.sort((p, q) => PM[q].y - PM[p].y || PM[p].x - PM[q].x); const g = PLAN.ev.grid, rows = new Set(show.map(m => PM[m].j)).size > 1, user = {}; Object.keys(PITS).forEach(k => { if (k !== n) PITS[k].p.split(', ').forEach(p => (user[p] = user[p] || []).push(k)); });
  const lo = show.length ? show.map(m => PM[m]) : [], jt = Math.max(...lo.map(q => q.j)), il = Math.min(...lo.map(q => q.i)), ir = Math.max(...lo.map(q => q.i)), ln = i => pitName(g, i, 0).slice(-1), head = lo.length && g && jt + 1 < g.ny ? `<p class="pkd">${svg('up')}ฝั่งแถว ${parseInt(pitName(g, 0, jt + 1))}</p>` : '', side = !g || !lo.length ? 'วางตามแปลน' : [il > 0 ? `ซ้ายคือฝั่งเส้น ${ln(il - 1)}` : '', ir + 1 < g.nx ? `ขวาคือฝั่งเส้น ${ln(ir + 1)}` : ''].filter(Boolean).join(' ');
  const pit = m => { const q = PM[m], cell = s => (s[1] > q.y ? 1 : 2) + '/' + (s[0] < q.x ? 1 : 2), one = Math.max(...q.s.map(s => s[1])) - Math.min(...q.s.map(s => s[1])) < .2 || new Set(q.s.map(cell)).size < q.s.length; return `<div class="pw"><b class="mono">${m}</b><div class="so"${one ? ` style="grid-template-columns:repeat(${q.s.length},1fr)"` : ''}>${q.s.map((s, i) => { const v = m + (i + 1), u = user[v]; return `<button type="button" data-p="${v}" aria-pressed="${now.split(', ').includes(v)}" aria-label="หลุม ${v}" style="grid-area:${one ? '1/' + (i + 1) : cell(s)}">${i + 1}${u ? `<small>${esc(u[0])}${u.length > 1 ? ' +' + (u.length - 1) : ''}</small>` : ''}</button>`; }).join('')}</div></div>`; };
  return `<div class="pk"><div class="pkh"><b>แตะช่องที่ต่อสายจริง</b><button type="button" data-a="pitx" class="tx">ปิด</button></div>${many ? `<div class="chips">${list.map(m => `<button type="button" data-m="${m}" aria-pressed="${m === show[0]}" class="mono">${m}</button>`).join('')}</div>` : ''}${show.length ? `${head}<div class="pks${rows ? ' stk' : ''}">${show.map(pit).join('')}</div><p class="pkn">${side}${Object.keys(user).some(k => show.includes(mainOf(k))) ? '<br>ตัวเล็กคือบูธที่ใช้ช่องนั้นอยู่' : ''}</p>` : ''}
  <form class="pf" id="pf"><input class="fld mono" id="pfi" aria-label="พิมพ์เลขหลุมเอง" placeholder="${show.length ? 'หลุมอื่น' : 'เลขหลุม'} เช่น 8C1" value="${esc(ptyped)}" autocomplete="off" autocapitalize="characters" enterkeyhint="done"><button class="key">ใช้หลุมนี้</button></form></div>`;
}
function setPit(n, v) {
  const m = v.replace(/\d$/, ''), q = PM[m]; if (!n || !can()) return; if (PLAN.ev.grid && !q) return toast(`แปลนนี้ไม่มีหลุม ${m}`); if (q && m === v && q.s.length > 1) { pmain = m; ptyped = ''; unfocus(); render(true); return toast(`แตะช่องของหลุม ${m} ต่อ`); } if (q && m !== v && !q.s[v.slice(-1) - 1]) return toast(`หลุม ${m} มีแค่ ${q.s.length} ช่อง`);
  if (!Px.setPit(cur, n, v)) return toast('บันทึกไม่ได้ ลองเปิดใบงานใหม่อีกครั้ง'); pp = pmain = null; ptyped = ''; try { navigator.vibrate && navigator.vibrate(25); } catch (e) {} unfocus(); if (!wide.matches) snap('half'); pull(); syncHall(true); toast(`บันทึกหลุม ${v} ของ${bname(n)} แล้ว`); render(true); showFacts(); document.querySelectorAll('.pane .real').forEach(x => A(x, [{ transform: 'scale(1.3)', transformOrigin: '0 50%' }, { transform: 'none', transformOrigin: '0 50%' }], 460));
}
const unfocus = () => { const e = document.activeElement; if (e && e.id === 'pfi') e.blur(); };
// ---------- ใบงานหนึ่งใบ ----------
function guessTxt(j) {
  if (!j.bs.length) return j.booth ? `ไม่พบ “${esc(j.booth)}” ในแปลน แก้เลขบูธในใบงาน แล้วจะขึ้นที่บูธเอง` : 'ใบงานนี้ไม่ได้ใส่บูธ ใส่เลขบูธในใบงาน แล้วจะขึ้นที่บูธเอง'; if (j.sure) return '';
  return j.from === 'details' ? `${j.booth ? `ไม่พบ “${esc(j.booth)}” ในแปลน` : 'ใบงานนี้ไม่ได้ใส่บูธ'} เว็บเดาจากรายละเอียดให้ ถ้าไม่ใช่ แก้ในใบงานได้` : `ในใบงานเขียนว่า “${esc(j.booth)}” น่าจะเป็น${j.bs.length > 1 ? 'บูธเหล่านี้' : 'ที่นี่'} ถ้าไม่ใช่ แก้ในใบงานได้`;
}
function detailHtml(j) {
  const n = curB, g = guessTxt(j), o = n ? at(n).filter(x => x.id !== j.id) : [], li = (t, v) => v ? `<dt>${t}</dt><dd>${esc(v)}</dd>` : '';
  return `<div class="dh"><button class="bk" data-a="back" aria-label="กลับไปรายการ">${svg('back')}</button><span class="plate ${n ? '' : 'no'}">${n ? esc(code(n)) : '?'}</span><div class="hd"><b>${esc(n && com(n) ? n : j.no)}</b><span>${n && com(n) ? esc(j.no) + ' ' : ''}${esc(j.type)}</span></div><span class="st ${j.st}">${ST[j.st]}</span></div>
  ${j.bs.length > 1 ? `<div class="chips bs" role="group" aria-label="บูธในใบงานนี้">${j.bs.map(b => `<button type="button" data-b="${esc(b)}" aria-pressed="${b === n}" class="${com(b) ? '' : 'mono'}">${esc(b)}</button>`).join('')}</div>` : ''}<p class="what">${esc(j.d || (j.pics ? `ใบงานรูปภาพ ${j.pics} รูป เปิดใบงานเพื่อดูรูป` : 'ไม่มีรายละเอียด'))}</p>${g ? `<p class="guess">${g}</p>` : ''}
  ${n ? factsHtml(n) : ''}<dl class="lst">${li('นัด', j.appt)}${li('ส่งโดย', `${j.by || '-'} ${hm(j.t)}`)}${li('รับโดย', j.who)}${j.st === 'done' ? li('ปิดโดย', `${j.closer || j.who || '-'}${j.doneAt ? ' ' + hm(j.doneAt) : ''}`) : ''}</dl>
  <div class="act"><button class="key blue wide" data-a="open">${svg('job')}เปิดใบงาน</button></div>${o.length ? `<div class="oth"><h4>ใบอื่นของ${esc(bname(n))}</h4>${o.slice(0, 20).map(row).join('')}</div>` : ''}`;
}
function sumHtml() {
  if (!PLAN) return emptyHtml(); if (!jobs.length) return '<h3>สรุปงานนี้</h3><p class="none">ยังไม่มีใบงานให้สรุป</p>';
  const d = cnt('done'), n = jobs.length, off = jobs.filter(j => !j.bs.length).length, z = zones(), by = {}; jobs.forEach(j => { if (j.st === 'done') { const w = j.closer || j.who || 'ไม่ระบุ'; by[w] = (by[w] || 0) + 1; } });
  return `<h3>สรุปงานนี้</h3><div class="big"><b data-count="${d}">${d}</b><span>ปิดแล้วจาก ${n} ใบ เหลือ ${n - d} ใบ</span></div><div class="sum">${z.map(x => `<div class="z"><b class="${/^[A-Z]+$/.test(x[0]) ? 'mono' : ''}">${esc(x[0])}</b><i><i style="width:${x[1] / x[2] * 100}%"></i></i><span>${x[1]} จาก ${x[2]}</span></div>`).join('')}${off ? `<p class="note" style="margin:0">ไม่พบบูธในแปลนอีก ${off} ใบ</p>` : ''}${d ? `<h4>ช่างที่ปิดงาน</h4><div>${Object.entries(by).sort((a, b) => b[1] - a[1]).map(w => `<div class="who"><span>${esc(w[0])}</span><b class="mono">${w[1]} ใบ</b></div>`).join('')}</div>` : ''}</div>`;
}
const zones = () => { const o = {}; jobs.forEach(j => { if (!j.bs.length) return; const z = o[zoneOf(j.bs[0])] = o[zoneOf(j.bs[0])] || [0, 0]; z[1]++; if (j.st === 'done') z[0]++; }); return Object.keys(o).sort((a, b) => /^[A-Z]+$/.test(b) - /^[A-Z]+$/.test(a) || a.localeCompare(b)).map(k => [k, ...o[k]]); };

let kB = '', kS = '', kN = '', late = false;
function render(stay) {
  if (document.activeElement && document.activeElement.id === 'pfi' && stay) return void (late = true); // กำลังพิมพ์เลขหลุม: รอให้พิมพ์เสร็จก่อนค่อยวาดใหม่
  late = false; const b = $('#body'), s = $('#side'), j = cur && job(cur), y = b.scrollTop, ys = s.scrollTop, det = !wide.matches && j, show = document.body.classList.contains('ready');
  const nB = det ? 'd' + cur : tab + (tab === 'jobs' ? nowFilt() : ''), nS = !wide.matches ? '' : j ? 'd' + cur : tab === 'sum' ? 'list' : 'sum', cB = nB !== kB, cS = nS !== kS, soft = kB.startsWith('jobs') && nB.startsWith('jobs'); // เปลี่ยนตัวกรอง: ไม่ปัดทั้งหน้า แค่แถวใหม่ไหลเข้า
  if (show && cB && !soft) sweep(b); if (show && cS) sweep(s); const e = document.activeElement, foc = e && e.closest('#body,#side') && Object.entries(e.dataset)[0], put = (el, h) => { if (el.html !== h) el.innerHTML = el.html = h; };
  put(b, det ? detailHtml(j) : tab === 'sum' ? sumHtml() : listHtml()); put(s, nS ? (j ? detailHtml(j) : tab === 'sum' ? listHtml() : sumHtml()) : ''); if (foc && !document.contains(e)) { const f = document.querySelector(`.pane [data-${foc[0]}="${CSS.escape(foc[1])}"]`); if (f) f.focus({ preventScroll: true }); }
  kB = nB; kS = nS; b.scrollTop = stay || !cB ? y : 0; s.scrollTop = stay || !cS ? ys : 0;
  if (show && cB) { if (soft) [...document.querySelectorAll('#body #rows .row')].slice(0, 10).forEach((r, i) => A(r, [{ opacity: 0, transform: 'translateX(16px)' }, { opacity: 1, transform: 'none' }], 280, i * 26)); else { b.html = null; reveal(b, 120); } } if (show && cS) { s.html = null; reveal(s, 120); }
  if (kN !== String(wide.matches)) { kN = String(wide.matches); $('#nav').innerHTML = '<i id="blob"></i>' + [['jobs', 'ใบงาน', 'list'], ['sum', 'สรุป', 'sum']].map(t => `<button data-n="${t[0]}">${svg(t[2])}${t[1]}</button>`).join(''); }
  document.querySelectorAll('#nav button').forEach(x => { if (x.dataset.n === tab) { x.setAttribute('aria-current', 'page'); Object.assign($('#blob').style, { width: x.offsetWidth + 'px', height: x.offsetHeight + 'px', transform: `translate(${x.offsetLeft}px,${x.offsetTop}px)` }); } else x.removeAttribute('aria-current'); });
  const open = jobs.filter(IS.open).length; $('#ttl').textContent = PLAN && PLAN.name || 'ฮอลล์ 3D'; $('#sub').textContent = !jobs.length ? 'ยังไม่มีใบงาน' : open ? `เหลือ ${open} ใบ${cnt('late') ? ` ล่าช้า ${cnt('late')} ใบ` : ''}` : `ปิดครบ ${jobs.length} ใบ`; $('#mng').hidden = me.role === 2; tags();
}
// ---------- ป้ายลอย ----------
let tagEls = {};
function tags() {
  const want = {}; if (tab === 'sum' && !cur) { if (H) H.barTops().forEach(b => want['z' + b.n] = { cls: 'bar', h: `<span>${esc(b.n)} ${b.d}/${b.d + b.o}</span>`, p: () => { const q = H.barTops().find(x => x.n === b.n) || b; return [q.x, q.y, q.z]; } }); }
  else { const bs = new Set(Object.keys(AT).filter(n => lead(n).st !== 'done')), c = curB; if (c) bs.add(c);
    bs.forEach(n => { const b = H && H.byName[n], j = lead(n), s = j ? j.st : '', k = at(n).filter(IS.open).length; if (b) want[n] = { cls: s + (c === n ? ' sel' : ''), h: `<span><i></i>${esc(n)}${s === 'late' ? ' ' + ago(j.due) : ''}${k > 1 ? ` <b>${k} ใบ</b>` : ''}</span>`, p: () => [b.x, s && s !== 'done' ? 1.6 : .7, b.z], hot: c === n, late: s === 'late' }; });
    if (c && H && H.byName[c] && (PITS[c] ? spot(PITS[c].p) : !B0[c].area && Hall.PIT[c])) want.pit = { cls: 'pitname', h: `<span>${esc(pitTxt(c))}</span>`, p: () => { const q = H.pit(c); return [q.x, .5, q.z]; }, hot: true, low: true }; }
  Object.keys(tagEls).forEach(k => { if (!want[k]) { tagEls[k].el.remove(); delete tagEls[k]; } });
  Object.entries(want).forEach(([k, w]) => { let t = tagEls[k]; if (!t) { const el = document.createElement('button'); el.dataset.tag = k; el.tabIndex = -1; $('#tags').append(el); t = tagEls[k] = { el }; } t.el.className = 'tag ' + w.cls; if (t.h !== w.h) { t.el.innerHTML = t.h = w.h; t.w = 0; } Object.assign(t, w); });
  if (H) H.wake(60);
}
function layTags() {
  if (!H) return; const used = [], ins = inset(); // ป้ายสำคัญวางก่อน ป้ายที่ทับกันขยับขึ้น
  Object.values(tagEls).sort((a, b) => (b.hot | 0) - (a.hot | 0) || (b.late | 0) - (a.late | 0)).forEach(t => {
    const [x, y, z] = t.p(), hidTop = wide.matches ? 0 : 62, q = H.project(x, y, z); if (!t.w) { t.w = t.el.offsetWidth; t.hh = t.el.offsetHeight; }
    const l = wide.matches ? ins.l - 4 : 4, r = innerWidth - (wide.matches ? ins.r - 4 : 4); let X = q.x < l || q.x > r ? q.x - t.w / 2 : Math.max(l, Math.min(r - t.w, q.x - t.w / 2)), Y = q.y - (t.low ? -12 : t.hh); for (let k = 0; k < 5; k++) { const c = used.find(u => X < u[0] + u[2] + 2 && X + t.w + 2 > u[0] && Y < u[1] + u[3] + 2 && Y + t.hh + 2 > u[1]); if (!c) break; Y = t.low ? c[1] + c[3] + 3 : c[1] - t.hh - 3; }
    used.push([X, Y, t.w, t.hh]); const off = !q.on || Y < hidTop || (flat.matches && q.x > innerWidth / 2 - 20) || q.y < ins.t - 30 || q.y > innerHeight - ins.b + 10 || (wide.matches && (q.x < ins.l - 12 || q.x > innerWidth - ins.r + 12));
    t.el.style.transform = `translate(${X.toFixed(1)}px,${Y.toFixed(1)}px)`; t.el.style.visibility = off ? 'hidden' : '';
  });
}
let tt; const toast = s => { const t = $('#toast'); t.textContent = s; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2800); };
const homeBtn = v => $('#homeBtn').classList.toggle('show', !!v);
function placeHome() { $('#homeBtn').style.bottom = (wide.matches ? 24 : inset().b + 8) + 'px'; }
function snap(s) { const e = $('#sheet'); e.classList.remove('low', 'full'); if (s !== 'half') e.classList.add(s); placeHome(); if (H && s !== 'full') H.setInset(inset()); }

// ---------- กด แตะ ลาก ----------
function openJob(id, from, n) {
  const j = job(id); if (!j) return; const sum = tab === 'sum'; cur = id; curB = n && j.bs.includes(n) ? n : j.bs.includes(curB) ? curB : j.bs[0] || null; pp = pmain = null; ptyped = ''; unfocus(); if (sum) { tab = 'jobs'; if (H) H.setMode('hall', 0); } if (!wide.matches && ($('#sheet').classList.contains('low') || $('#sheet').classList.contains('full'))) snap('half');
  render(); $('#side').scrollTop = 0; if (H) H.select(curB, undefined, from); homeBtn(!!curB);
}
function closeJob() { cur = curB = pp = null; ptyped = ''; unfocus(); render(); if (H) H.select(null); homeBtn(false); }
function bars() { const d = {}; zones().forEach(z => { d[z[0]] = [z[1], z[2] - z[1]]; }); H.summary(d); }
function go(t) {
  const was = tab; tab = t; cur = curB = pp = null; unfocus(); if (H) { H.select(null); if (t === 'sum') { H.setMode('sum'); bars(); } else if (was === 'sum') H.setMode('hall'); }
  if (!wide.matches) snap('half'); homeBtn(false); render();
}
function pick(n) { if (!n) return; const j = lead(n); if (j) return openJob(j.id, undefined, n); if (DR.has(n)) return Px.draws.open(n, pitTxt(n)); toast(`${bname(n)} ${pitTxt(n)} ไม่มีใบงาน`); }
function back() { // ปุ่มย้อนกลับของมือถือ: ปิดทีละชั้น คืน false เมื่อไม่มีอะไรให้ปิดแล้ว
  if (Setup.back()) return true; if (pp) { pp = null; unfocus(); render(true); return true; } if (cur) { closeJob(); return true; } if (tab === 'sum') { go('jobs'); return true; } return false;
}
document.addEventListener('click', e => {
  Px.touched(); const q = s => e.target.closest(s); let x; if (q('#setup,#dlg')) return;
  if (x = q('[data-j]')) { const r = x.getBoundingClientRect(), id = x.dataset.j, n = x.closest('.oth') ? curB : null, from = wide.matches ? [x.closest('#side') ? r.left - 6 : r.right + 6, r.top + r.height / 2] : flat.matches ? [innerWidth / 2, r.top + r.height / 2] : [Math.min(innerWidth - 40, e.clientX || r.left + 60), $('#sheet').getBoundingClientRect().top + 10];
    openJob(id, from, n); const z = document.querySelector(`#body .row[data-j="${CSS.escape(id)}"]`); if (z) { z.classList.add('zap'); setTimeout(() => z.classList.remove('zap'), 320); } return; }
  if (x = q('[data-f]')) { filt = x.dataset.f; more = 60; return render(); }
  if (x = q('[data-n]')) return go(x.dataset.n);
  if (x = q('[data-tag]')) return lead(x.dataset.tag) ? pick(x.dataset.tag) : undefined;
  if (x = q('[data-b]')) { curB = x.dataset.b; pp = pmain = null; render(true); if (H) H.select(curB); return homeBtn(true); }
  if (q('#homeBtn')) { homeBtn(false); if (cur) closeJob(); else if (H) H.home(); return; }
  if (q('#exit')) return Px.close(); if (q('#skin')) { keep.set('jt_hall_light', document.body.classList.toggle('light') ? 1 : null); return; }
  if (x = q('[data-p]')) return setPit(pp, x.dataset.p); if (x = q('[data-m]')) { pmain = x.dataset.m; return render(true); }
  if (!(x = q('[data-a]'))) return; const a = x.dataset.a;
  if (a === 'draw') return Px.draws.open(curB); if (a === 'draws') return Px.draws.open();
  if (a === 'open') return Px.openJob(cur); if (a === 'back') return closeJob(); if (a === 'more') { more += 60; return render(true); } if (a === 'setup') return Setup.open(); if (a === 'pitx') { pp = null; unfocus(); if (!wide.matches) snap('half'); render(true); return showFacts(); }
  if (a === 'retry') { x.disabled = true; x.textContent = 'กำลังโหลด'; return checkPlan().catch(() => { toast('ยังโหลดไม่ได้ เช็กเน็ตอีกครั้ง'); if (x.isConnected) { x.disabled = false; x.textContent = 'ลองใหม่'; } }); }
  if (a === 'pit') { pp = curB; pmain = null; if (!wide.matches) snap('full'); render(true); document.querySelectorAll('.pane .pk').forEach(k => { A(k, [{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], 240); k.scrollIntoView({ block: 'start', behavior: 'auto' }); }); }
});
$('#mng').onclick = () => Setup.open();
document.addEventListener('submit', e => { if (e.target.id !== 'pf') return; e.preventDefault(); const v = pitKey($('#pfi').value); if (!v) { $('#pfi').focus(); return toast('พิมพ์แบบนี้ เช่น 7B4'); } setPit(pp, v); });
document.addEventListener('input', e => { if (e.target.id === 'pfi') ptyped = e.target.value; });
document.addEventListener('focusin', e => { if (!wide.matches && e.target.id === 'pfi') snap('full'); });
document.addEventListener('focusout', e => { if (e.target.id === 'pfi') setTimeout(() => { if (late) render(true); }, 250); });
['dragover', 'drop'].forEach(t => document.addEventListener(t, e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); })); // วางไฟล์พลาดที่: อย่าให้เบราว์เซอร์เปิดไฟล์แทนแอป
$('#regl').addEventListener('click', () => { losses = []; backUp(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !back()) Px.close(); });
{ // ลากแผงรายการบนมือถือ
  const g = $('#grab'), s = $('#sheet'); let y0 = 0, t0 = 0, mv = 0, on = false;
  g.addEventListener('pointerdown', e => { on = true; y0 = e.clientY; t0 = s.getBoundingClientRect().top; mv = 0; g.setPointerCapture(e.pointerId); s.classList.add('drag'); });
  g.addEventListener('pointermove', e => { if (!on) return; mv = e.clientY - y0; s.style.top = Math.max(60, Math.min(innerHeight - 150, t0 + mv)) + 'px'; });
  const end = () => { if (!on) return; on = false; const t = s.getBoundingClientRect().top / innerHeight; s.classList.remove('drag'); void s.offsetHeight; s.style.top = ''; const c = s.classList.contains('full') ? 'full' : s.classList.contains('low') ? 'low' : 'half'; snap(Math.abs(mv) < 8 ? (c === 'half' ? 'full' : 'half') : mv < 0 ? (t < .4 ? 'full' : 'half') : (t > .55 ? 'low' : 'half')); };
  g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end); g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); snap(s.classList.contains('full') ? 'half' : 'full'); } });
}

// ---------- เริ่ม ----------
function hallDown() { if (H) H.dispose(); H = null; const c = cv.cloneNode(false); cv.replaceWith(c); cv = c; $('#tags').innerHTML = ''; tagEls = {}; shown = {}; shownPit = {}; }
function hallUp() { // สร้างฉากจากแปลนปัจจุบัน (ตอนเปิด และทุกครั้งที่แปลนเปลี่ยน)
  if (H || cv.jtUsed) hallDown(); cv.jtUsed = true; useEvent();
  try { H = Hall.create(cv, { frame: layTags, pick, near: () => homeBtn(true), urgent: () => { const j = jobs.find(j => j.st !== 'done' && j.bs.some(n => H.byName[n])); return j && j.bs.find(n => H.byName[n]); }, drag: () => homeBtn(true), lost }); } catch (e) { console.warn('3D:', e && e.message); H = null; }
  cv.hidden = !H; $('#nogl').hidden = !!H; if (!H) return false; H.setGroup(me.role, true); syncHall(false); H.marks([...DR]); H.setInsetOnly(inset()); H.resize(); return true;
}
// มือถือดึงหน่วยความจำกราฟิกคืน (เช่น สลับไปแอปอื่นนาน ๆ): สร้างฉากใหม่เอง ถ้าหลุดถี่เกินไปค่อยหยุดแล้วให้กดเอง
let losses = [];
function lost() {
  hallDown(); cv.hidden = true; if (Setup.on || !up) return; losses = losses.filter(t => Date.now() - t < 60000); losses.push(Date.now()); if (losses.length > 2) return void ($('#nogl').hidden = false);
  const again = () => document.hidden ? document.addEventListener('visibilitychange', again, { once: true }) : setTimeout(() => { if (up && !H && !Setup.on) backUp(); }, 400); again();
}
function backUp() { if (!hallUp()) return; H.powerOn(true); if (curB) H.select(curB); if (tab === 'sum') { H.setMode('sum'); bars(); } tags(); }
function tick() { if (document.hidden || !up) return; if (pullDraws()) render(true); if (pull()) { if (cur && !job(cur)) { cur = curB = pp = null; if (H) H.select(null); homeBtn(false); } else if (cur && !job(cur).bs.includes(curB)) { curB = job(cur).bs[0] || null; pp = null; if (H) H.select(curB); } syncHall(true); if (tab === 'sum' && H) bars(); render(true); } }
async function boot() {
  if (keep.get('jt_hall_light')) document.body.classList.add('light'); pull(); pullDraws(); const c = keep.get(KEY); if (c && c.ev && Array.isArray(c.ev.booths)) { PLAN = c; state = 'ok'; } placeHome();
  const net = checkPlan().then(() => true, e => { console.warn('แปลน:', e && e.message); return false; }); // เปิดครั้งก่อนมีแปลนเก็บไว้ ใช้ก่อนเลย แล้วเช็กกับเว็บทีหลัง
  await Promise.race([Promise.all(['600 20px "IBM Plex Sans Thai"', '700 20px "IBM Plex Sans Thai"', '600 20px "IBM Plex Mono"'].map(f => document.fonts.load(f, 'กA1'))).catch(() => {}), new Promise(r => setTimeout(r, 2500))]); if (state === 'load' && !await net) state = 'fail';
  up = true; pull(); if (hallUp()) H.rise(); render(true); document.body.classList.add('ready'); tags(); document.querySelectorAll('.tag').forEach((t, i) => t.style.setProperty('--d', 300 + i * 55 + 'ms'));
  A($('#top'), [{ opacity: 0, transform: 'translateY(-18px)' }, { opacity: 1, transform: 'none' }], 520); A($('#sheet'), [{ opacity: 0, transform: wide.matches ? 'translateX(-26px)' : flat.matches ? 'translateX(40px)' : 'translateY(60%)' }, { opacity: 1, transform: 'none' }], 620, 60); if (wide.matches) { A($('#nav'), [{ transform: 'translateX(-30px)' }, { transform: 'none' }], 520); A($('#sideP'), [{ opacity: 0, transform: 'translateX(34px)' }, { opacity: 1, transform: 'none' }], 620, 140); reveal($('#side'), 220); } reveal($('#body'), 140);
  Px.ready({ back, dispose: () => { up = false; Setup.quit(); if (H) H.dispose(); H = null; }, busy: () => Setup.busy }, window);
  // ตัวอ่านแปลน (ไฟล์เล็ก) โหลดตอนใช้ครั้งแรก: เก็บไว้ก่อนให้เป็นรุ่นเดียวกับหน้านี้ เผื่อเว็บอัปเดตระหว่างที่เปิดค้างไว้
  if (me.role !== 2 && navigator.serviceWorker && navigator.serviceWorker.controller) setTimeout(() => ['worker', 'read-all', 'read-dxf', 'read-dwg'].forEach(f => fetch(`hall/setup/${f}.js?v=${HALL_V}`).catch(() => {})), 4000);
  setInterval(tick, 1000); setInterval(() => { if (!document.hidden) render(true); }, 30000); const look = () => { if (!document.hidden && navigator.onLine) checkPlan().catch(() => {}); }; setInterval(look, 60000); document.addEventListener('visibilitychange', () => { tick(); look(); }); addEventListener('online', look);
  let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (document.activeElement && document.activeElement.matches('input')) return; if (H) { H.setInsetOnly(inset()); H.resize(); } placeHome(); render(true); }, 120); });
}
