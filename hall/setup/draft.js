// แบบร่างของงาน = ผลอ่านไฟล์ + คำตอบของคน รวมกันเป็นงานที่ใช้จริง (แก้คำตอบทีหลังได้เสมอ ไม่ต้องอ่านไฟล์ใหม่)
const boxOf = size => { if (!size || !size.length) return { w: 3, d: 3 }; if (size.length === 1) return { w: size[0][0], d: size[0][1] }; const d = Math.min(...size.map(s => s[1])); return { w: r2(size.reduce((a, s) => a + s[0] * s[1], 0) / d), d }; };
const newDraft = res => ({ base: res.ev, issues: res.issues, notes: res.notes, spare: res.spare || [], ans: {}, place: {}, move: {}, name: res.notes.title || '' });
function compile(d) {
  const ev = { v: 1, w: d.base.w, h: d.base.h, dots: d.base.dots, grid: d.base.grid && { ...d.base.grid }, booths: d.base.booths.map(b => ({ ...b })), off: [] }, out = new Set(), add = (n, p, k, pit) => ev.booths.push({ n, x: p.x, y: p.y, w: p.w, d: p.d, k: k || 0, ...(pit ? { pit } : {}) }), away = i => { ev.off.push(i.n); if (i.pit) (ev.offpit = ev.offpit || {})[i.n] = i.pit; };
  for (const i of d.issues) {
    const a = d.ans[i.id], at = n => d.place[n];
    if (i.t === 'split') { if (a === 'one') { const ps = [...new Set(ev.booths.filter(b => b.from === i.id && b.pit).flatMap(b => b.pit.split(', ')))].join(', '); ev.booths = ev.booths.filter(b => b.from !== i.id); add(i.whole, i.box, 0, ps); if (i.names.includes(i.whole)) ev.off.push(...i.names.filter(n => n !== i.whole)); } else if (a) ev.booths.forEach(b => { if (b.from !== i.id) return; if (/x/.test(a)) b.x = r2(2 * i.box.x - b.x); if (/y/.test(a)) b.y = r2(2 * i.box.y - b.y); }); }
    else if (i.t === 'missing' || i.t === 'wait') { const p = at(i.n); if (p) add(i.n, p, i.t === 'wait' ? 2 : i.k, i.pit); else away(i); }
    else if (i.t === 'noframe') { const p = at(i.n) || (a === 'off' ? null : { x: i.x, y: i.y, ...boxOf(i.size) }); if (p) add(i.n, p, 0, i.pit); else away(i); }
    else if (i.t === 'twice' && a > 0) { const b = ev.booths.find(b => b.n === i.n); if (b) Object.assign(b, i.at[a]); }
    else if ((i.t === 'extra' || i.t === 'zone') && a === 'no') out.add(i.id);
    else if (i.t === 'pitname' && a && ev.grid) Object.assign(ev.grid, a);
  }
  ev.booths = ev.booths.filter(b => !out.has(b.from)); ev.booths.forEach(b => { const m = d.move[b.n]; if (m) { b.x = m.x; b.y = m.y; if (m.w) { b.w = m.w; b.d = m.d; } } delete b.from; });
  ev.booths.sort((a, b) => (a.k > 0) - (b.k > 0) || a.n.localeCompare(b.n, 'en', { numeric: true })); nearPits(ev);
  const bad = [...(d.notes.badpit || [])]; if (ev.grid) { const M = pitMap(ev), only = (n, s) => { const l = s.split(', '), good = l.filter(p => pitAt(M, p)); if (good.length < l.length) bad.push([n, l.filter(p => !good.includes(p)).join(', ')]); return good.join(', '); }; ev.booths.forEach(b => { if (b.pit && !(b.pit = only(b.n, b.pit))) delete b.pit; }); for (const n in ev.offpit) if (!(ev.offpit[n] = only(n, ev.offpit[n]))) delete ev.offpit[n]; } if (bad.length) ev.badpit = bad; // เลขหลุมใน Excel ที่แปลนไม่มี ไม่นับว่ายืนยันแล้ว
  return ev;
}
// เลขหลุม -> จุดบนแปลน (7B4 = ช่อง 4 ของหลุม 7B)
function pitAt(M, p) { const m = /^(\d+[A-Z])(\d)?(?=,|$)/.exec(p || ''), q = m && M[m[1]]; if (!q) return null; return m[2] ? q.s[m[2] - 1] || null : [q.x, q.y]; }
// เลือกไฟล์ใหม่ของงานเดิม: ของที่คนวางหรือตอบไว้ยังอยู่ ถ้าแปลนใหม่ยังมีเรื่องเดียวกัน
function adopt(d, from) {
  const was = Object.fromEntries(from.base.booths.map(b => [b.n, b])), both = d.base.booths.filter(b => was[b.n]); if (both.length < d.base.booths.length * .5) return d;
  const sx = median(both.map(b => b.x - was[b.n].x)), sy = median(both.map(b => b.y - was[b.n].y)), sh = p => ({ ...p, x: r2(p.x + sx), y: r2(p.y + sy) }), same = (p, q) => p && q && Math.hypot(p.x + sx - q.x, p.y + sy - q.y) < .5, old = Object.fromEntries(from.issues.map(i => [i.id, i])), now = Object.fromEntries(d.base.booths.map(b => [b.n, b]));
  d.issues.forEach(i => { const o = old[i.id], a = from.ans[i.id]; if (o && o.t === i.t && a !== undefined && (i.t !== 'twice' || same(o.at[a], i.at[a]))) d.ans[i.id] = a; if (/^(missing|wait|noframe)$/.test(i.t) && from.place[i.n]) d.place[i.n] = sh(from.place[i.n]); });
  for (const n in from.move) if (same(was[n], now[n])) d.move[n] = sh(from.move[n]); return d;
}
// แปลนใหม่ของงานเดิม: หลุมที่ช่างยืนยันแล้วอยู่ต่อ ถ้าบูธย้ายเกิน 3 เมตรให้เช็กอีกครั้ง บูธที่หายไปแต่มีใบงานยังเลือกได้
function carry(ev, old, pits, busy) {
  const P = {}, moved = [], gone = [], by = Object.fromEntries(ev.booths.map(b => [b.n, b])), was = Object.fromEntries(((old && old.booths) || []).map(b => [b.n, b])), shift = (() => { const dx = [], dy = []; for (const n in by) if (was[n]) { dx.push(by[n].x - was[n].x); dy.push(by[n].y - was[n].y); } return [median(dx), median(dy)]; })();
  const N = pitMap(ev), O = old ? pitMap(old) : {};
  for (const n in pits) { const a = by[n], b = was[n], p = pits[n]; if (p.by === 'Excel' && old && (a || ev.off.includes(n))) { if (!(a ? a.pit : (ev.offpit || {})[n])) continue; } else if (old) { const far = b && (!a || Math.hypot(a.x - b.x - shift[0], a.y - b.y - shift[1]) > 3), u = pitAt(O, p.p), v = pitAt(N, p.p), hole = ev.grid && (!v || u && Math.hypot(v[0] - u[0] - shift[0], v[1] - u[1] - shift[1]) > 1); if ((far || hole) && !p.old) { P[n] = { ...p, old: true }; if (a) moved.push(n); continue; } } P[n] = p; } // ชื่อหลุมเดิมอาจกลายเป็นคนละรูในแปลนใหม่ จึงเทียบตำแหน่งรูด้วย
  [...new Set(busy)].forEach(n => { if (!by[n] && !ev.off.includes(n)) { gone.push(n); ev.off.push(n); } }); ev.booths.forEach(b => { if (b.pit && (!P[b.n] || P[b.n].by === 'Excel')) P[b.n] = { p: b.pit, by: 'Excel' }; }); for (const n in ev.offpit) if (!P[n] || P[n].by === 'Excel') P[n] = { p: ev.offpit[n], by: 'Excel' }; return { pits: P, moved, gone };
}
