// จับคู่แปลนกับ Excel: ไม่ยึดชื่อเลเยอร์ของคนเขียนแบบ ใช้เลขบูธใน Excel เป็นกุญแจหาป้ายในแปลน
const cleanText = s => String(s).replace(/\\U\+([0-9A-Fa-f]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16))).replace(/%%[uUoOkK]/g, '').replace(/\\P|\\N|\^J|\r?\n/g, ' ').replace(/\\~/g, ' ').replace(/\\[LlOoKk]/g, '').replace(/\\[A-Za-z][^;\\{}]*;/g, '').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
const r2 = v => Math.round(v * 100) / 100, median = a => { a = [...a].sort((x, y) => x - y); return a.length ? a[a.length >> 1] : 0; };
const plainName = s => String(s).toLowerCase().replace(/[^a-z0-9ก-๙]/g, '');
function alike(a, b) { a = plainName(a); b = plainName(b); if (!a || !b) return 0; if (a === b) return 1; if (Math.min(a.length, b.length) >= 5 && (a.includes(b) || b.includes(a))) return .9; const g = s => { const m = {}; for (let i = 0; i < s.length - 1; i++) m[s.slice(i, i + 2)] = (m[s.slice(i, i + 2)] || 0) + 1; return m; }, x = g(a), y = g(b); let n = 0; for (const k in x) n += Math.min(x[k], y[k] || 0); return 2 * n / (a.length + b.length - 2 || 1); }

// แตกบล็อกออกเป็นของบนแปลน (คนเขียนแบบบางคนทำบูธเป็นบล็อก)
function flatten(plan, cap = 400000) {
  const out = []; let left = cap;
  const go = (list, m, depth) => { for (const e of list) { if (left-- < 0) return; const p = (x, y) => m ? [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]] : [x, y], s = m ? Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) : 1;
    if (e.k === 'I') { if (e.at.length) for (const a of e.at) { const q = p(a.x, a.y); out.push({ ...a, x: q[0], y: q[1] }); } const b = plan.blocks[e.b]; if (!b || depth > 5) continue; const c = Math.cos(e.r), n = Math.sin(e.r), o = p(e.x, e.y), L = m || [1, 0, 0, 1, 0, 0], A = [c * e.sx, n * e.sx, -n * e.sy, c * e.sy]; const M = [L[0] * A[0] + L[2] * A[1], L[1] * A[0] + L[3] * A[1], L[0] * A[2] + L[2] * A[3], L[1] * A[2] + L[3] * A[3]], B = (plan.base || {})[e.b] || [0, 0]; go(b, [...M, o[0] - M[0] * B[0] - M[2] * B[1], o[1] - M[1] * B[0] - M[3] * B[1]], depth + 1); }
    else if (e.v) out.push(m ? { ...e, v: e.v.map(q => p(q[0], q[1])) } : e); else if (m) { const q = p(e.x, e.y); out.push({ ...e, x: q[0], y: q[1], ...(e.k === 'C' ? { r: e.r * s } : { h: e.h * s }) }); } else out.push(e); } };
  go(plan.ents, null, 0); return out;
}

function labelsOf(ents) { const o = []; for (const e of ents) if (e.k === 'T') { const s = cleanText(e.s); if (s && s.length < 80) o.push({ s, x: e.x, y: e.y, h: e.h, l: e.l, key: boothKey(s) }); } return o; }
function rectsOf(ents) { // กรอบ 4 มุมที่ขนานแกน
  const o = []; for (const e of ents) { if (e.k !== 'P') continue; let v = e.v; const n = v.length; if (n < 4 || n > 6) continue; let x0 = 1e18, x1 = -1e18, y0 = 1e18, y1 = -1e18; for (const p of v) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; } const w = x1 - x0, h = y1 - y0, t = Math.max(w, h) * .02; if (!(w > 0 && h > 0)) continue;
    const c = new Set(); let ok = true; for (const p of v) { const a = Math.abs(p[0] - x0) < t ? 0 : Math.abs(p[0] - x1) < t ? 1 : 9, b = Math.abs(p[1] - y0) < t ? 0 : Math.abs(p[1] - y1) < t ? 2 : 9; if (a + b > 3) { ok = false; break; } c.add(a + b); } if (ok && c.size === 4) o.push({ x0, x1, y0, y1, a: w * h }); }
  return o.sort((p, q) => p.a - q.a);
}
// จุดวางป้ายของ CAD อาจอยู่มุมซ้ายของข้อความ ซึ่งบางทีเลยขอบกรอบไปนิดหนึ่ง จึงลองจุดกลางข้อความด้วย
const spots = t => { const w = t.s.length * t.h * .32; return [[t.x, t.y], [t.x + w, t.y - t.h / 2], [t.x + w, t.y + t.h / 2], [t.x, t.y - t.h], [t.x - w, t.y - t.h / 2]]; };
const holds = (r, x, y, e = 0) => x > r.x0 - e && x < r.x1 + e && y > r.y0 - e && y < r.y1 + e;

// บูธที่วาดด้วยเส้นเดี่ยว ๆ ไม่ใช่กรอบปิด: หาเส้นที่ใกล้ป้ายที่สุดทั้งสี่ด้าน (ใช้ได้ทุกหน่วย)
function lineBoxes(ents, area) {
  let V = null, Z; const load = () => { V = []; Z = []; for (const e of ents) if (e.v) for (let i = 1; i < e.v.length; i++) { const a = e.v[i - 1], b = e.v[i]; if (area && !holds(area, a[0], a[1])) continue; const dx = Math.abs(a[0] - b[0]), dy = Math.abs(a[1] - b[1]); if (dx < dy * .01) V.push([a[0], Math.min(a[1], b[1]), Math.max(a[1], b[1])]); else if (dy < dx * .01) Z.push([a[1], Math.min(a[0], b[0]), Math.max(a[0], b[0])]); } };
  return t => { if (!V) load(); const m = (t.h || .4) * .6, L = m * 3; let x0 = null, x1 = null, y0 = null, y1 = null; for (const q of V) if (q[2] - q[1] > L && q[1] <= t.y + m && q[2] >= t.y - m) { if (q[0] <= t.x) { if (x0 === null || q[0] > x0) x0 = q[0]; } else if (x1 === null || q[0] < x1) x1 = q[0]; } for (const q of Z) if (q[2] - q[1] > L && q[1] <= t.x + m && q[2] >= t.x - m) { if (q[0] <= t.y) { if (y0 === null || q[0] > y0) y0 = q[0]; } else if (y1 === null || q[0] < y1) y1 = q[0]; } return x0 === null || x1 === null || y0 === null || y1 === null ? null : { x0, x1, y0, y1, a: (x1 - x0) * (y1 - y0) }; };
}

// ลองจากของที่วางตรง ๆ ก่อน ถ้าได้ไม่ครบและแปลนมีบล็อก ลองแตกบล็อกแล้วใช้แบบที่ได้มากกว่า
function matchPlan(plan, xls) {
  const seen = {}; xls.rows.forEach(r => { if (!r.key) return; const f = seen[r.key]; if (!f) seen[r.key] = r; else if (r.pit) f.pit = [...new Set([...(f.pit ? f.pit.split(', ') : []), ...r.pit.split(', ')])].join(', '); }); // บูธเดียวมีหลายแถว รวมเลขหลุมไว้ด้วยกัน
  let a = null, err = null; try { a = matchOn(plan, xls); } catch (e) { err = e; } if (a && a.notes.ok >= a.notes.total * .9 || !Object.keys(plan.blocks).length) { if (err) throw err; return a; }
  try { const b = matchOn({ ents: flatten(plan), blocks: {} }, xls); if (!a || b.notes.ok > a.notes.ok) a = b; } catch (e) { if (!a) throw err; } return a;
}
function matchOn(plan, xls) {
  const want = new Map(); xls.rows.forEach(r => { if (r.key && !want.has(r.key)) want.set(r.key, r); });
  const parents = new Set(); want.forEach((r, k) => { const m = /^(.*\d)(\.\d+|[A-Z])$/.exec(k); if (m && !want.has(m[1])) parents.add(m[1]); });
  const isWanted = k => k && (want.has(k) || parents.has(k));
  let ents = plan.ents, L = labelsOf(ents); const hits = l => new Set(l.filter(t => isWanted(t.key)).map(t => t.key)).size;
  if (hits(L) < want.size * .6 && Object.keys(plan.blocks).length) { const f = flatten(plan), l = labelsOf(f); if (hits(l) > hits(L)) { ents = f; L = l; } }
  if (hits(L) < Math.min(3, want.size)) throw new Error('NO_MATCH');
  // เลเยอร์ที่มีเลขบูธตรงกับ Excel มากที่สุดคือเลเยอร์ป้ายบูธ
  const per = {}; L.forEach(t => { if (isWanted(t.key)) (per[t.l] = per[t.l] || new Set()).add(t.key); }); const main = Object.keys(per).sort((a, b) => per[b].size - per[a].size)[0];
  const R = rectsOf(ents), wanted = L.filter(t => isWanted(t.key));
  // หน่วยของแปลน (เมตร / เซนติเมตร / มิลลิเมตร / นิ้ว / ฟุต) เทียบขนาดกรอบกับขนาดใน Excel
  const area = r => r.size.reduce((s, q) => s + q[0] * q[1], 0), probe = wanted.filter(t => want.has(t.key) && t.l === main).slice(0, 160).map(t => ({ t, e: area(want.get(t.key)), r: R.filter(r => holds(r, t.x, t.y)).slice(0, 6) }));
  let U = 1, us = -1; const units = () => { for (const u of [1, .01, .001, .3048, .0254]) { let s = 0; for (const p of probe) if (p.r.some(r => { const a = r.a * u * u; return p.e ? Math.abs(a / p.e - 1) < .12 : a > 3 && a < 60; })) s++; if (s > us) { us = s; U = u; } } };
  units(); let drawn = false; if (us < probe.length * .5) { drawn = true; const q = lineBoxes(ents); probe.forEach(p => { const r = q(p.t); if (r) p.r.push(r); }); units(); }
  if (us < Math.max(3, probe.length * .25)) throw new Error('NO_FRAMES');
  if (U !== 1) { ents = ents.map(e => e.v ? { ...e, v: e.v.map(p => [p[0] * U, p[1] * U]) } : { ...e, x: e.x * U, y: e.y * U, ...(e.k === 'C' ? { r: e.r * U } : { h: e.h * U }) }); L = labelsOf(ents); }
  const rects = (U === 1 ? R : rectsOf(ents)).filter(r => r.x1 - r.x0 >= 1.4 && r.y1 - r.y0 >= 1.4 && r.a < 2500);
  // ฮอลล์หลัก: กลุ่มป้ายบูธที่ใหญ่ที่สุด (ป้ายที่ก๊อปไว้นอกฮอลล์จะอยู่คนละกลุ่ม)
  const all = L.filter(t => isWanted(t.key)), cell = new Map(), G = 12, id = (a, b) => a + ',' + b; all.forEach(t => { const k = id(Math.floor(t.x / G), Math.floor(t.y / G)); (cell.get(k) || cell.set(k, []).get(k)).push(t); });
  const seen = new Set(); const groups = []; cell.forEach((v, k) => { if (seen.has(k)) return; const st = [k], got = []; seen.add(k); while (st.length) { const c = st.pop(), [a, b] = c.split(',').map(Number); got.push(...cell.get(c)); for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const q = id(a + i, b + j); if (cell.has(q) && !seen.has(q)) { seen.add(q); st.push(q); } } } groups.push({ got, k: new Set(got.map(t => t.key)) }); });
  groups.sort((a, b) => b.k.size - a.k.size); const hallT = groups[0].got.slice(), have = new Set(groups[0].k); groups.slice(1).forEach(g => { if ([...g.k].filter(k => !have.has(k)).length >= g.k.size * .5) { hallT.push(...g.got); g.k.forEach(k => have.add(k)); } }); // กลุ่มที่มีแต่เลขซ้ำคือป้ายที่ก๊อปไว้นอกฮอลล์
  const HB = { x0: Math.min(...hallT.map(t => t.x)) - 14, x1: Math.max(...hallT.map(t => t.x)) + 14, y0: Math.min(...hallT.map(t => t.y)) - 14, y1: Math.max(...hallT.map(t => t.y)) + 14 };
  const inHall = t => holds(HB, t.x, t.y), T = L.filter(inHall), RH = rects.filter(r => r.x1 > HB.x0 && r.x0 < HB.x1 && r.y1 > HB.y0 && r.y0 < HB.y1), issues = [], notes = { outside: new Set(L.filter(t => t.l === main && t.key && !inHall(t)).map(t => t.key)).size, unit: U, layer: main };
  const box = lineBoxes(ents, { x0: HB.x0 - 30, x1: HB.x1 + 30, y0: HB.y0 - 30, y1: HB.y1 + 30 }), byLines = t => { const r = box(t); return r && r.x1 - r.x0 >= 1.4 && r.y1 - r.y0 >= 1.4 && r.x1 - r.x0 < 25 && r.y1 - r.y0 < 25 ? r : null; };
  const frameOf = (t, need) => { let c = []; for (const [x, y] of spots(t)) { c = RH.filter(r => holds(r, x, y, .05) && r.a < 1200); if (c.length) break; } if (need) { const good = c.find(r => Math.abs(r.a / need - 1) < .12); if (good) return good; const l = byLines(t); if (l && Math.abs(l.a / need - 1) < .12) return l; const near = c.find(r => r.a > need * .45); return near || l || null; } return c.find(r => r.a < 400) || byLines(t); };

  // 1) ป้ายของแต่ละบูธ
  const T1 = T.filter(t => t.key), byKey = new Map(); T1.forEach(t => { const a = byKey.get(t.key) || byKey.set(t.key, []).get(t.key); if (!a.some(o => Math.hypot(o.x - t.x, o.y - t.y) < .4)) a.push(t); });
  const booths = [], put = (n, f, o) => { const b = { n, x: r2((f.x0 + f.x1) / 2), y: r2((f.y0 + f.y1) / 2), w: r2(f.x1 - f.x0), d: r2(f.y1 - f.y0), k: 0, ...o }; booths.push(b); return b; };
  const pickLabel = (key, need) => { let a = byKey.get(key); if (!a) return null; const m = a.filter(t => t.l === main); if (m.length) a = m; const c = a.map(t => ({ t, f: frameOf(t, need) })); const fit = c.filter(q => q.f && need && Math.abs(q.f.a / need - 1) < .12), ok = c.filter(q => q.f), best = fit[0] || ok[0] || c[0]; best.many = (fit.length || ok.length || c.length) > 1 ? (fit.length ? fit : ok.length ? ok : c) : null; return best; };
  const frameUse = new Map(), fk = f => [f.x0, f.y0, f.x1, f.y1].map(v => Math.round(v * 5)).join(); const sizeOff = [], missing = [];
  const count = {}; xls.rows.forEach(r => { if (r.key) (count[r.key] = count[r.key] || []).push(r); });
  want.forEach((r, k) => {
    const need = area(r), q = pickLabel(k, need), kids = /^(.*\d)(\.\d+|[A-Z])$/.exec(k);
    if (!q || !q.f) { if (!q && kids && parents.has(kids[1]) && byKey.has(kids[1])) return; missing.push(r); if (q) issues.push({ t: 'noframe', id: 'f' + r.n, n: r.n, x: r2(q.t.x), y: r2(q.t.y), size: r.size, pit: r.pit }); else issues.push({ t: 'missing', id: 'm' + r.n, n: r.n, size: r.size, pit: r.pit }); return; }
    const u = fk(q.f), g = frameUse.get(u); if (g) { g.rows.push(r); return; } frameUse.set(u, { f: q.f, rows: [r], t: q.t });
    if (q.many) issues.push({ t: 'twice', id: 'd' + r.n, n: r.n, at: q.many.map(c => c.f ? { x: r2((c.f.x0 + c.f.x1) / 2), y: r2((c.f.y0 + c.f.y1) / 2), w: r2(c.f.x1 - c.f.x0), d: r2(c.f.y1 - c.f.y0) } : { x: r2(c.t.x), y: r2(c.t.y), w: 3, d: 3 }) });
  });
  parents.forEach(p => { if (!byKey.has(p)) return; const kids = [...want.values()].filter(r => { const m = /^(.*\d)(\.\d+|[A-Z])$/.exec(r.key); return m && m[1] === p && !byKey.has(r.key); }); if (!kids.length) return; const q = pickLabel(p, kids.reduce((s, r) => s + area(r), 0)); if (!q || !q.f) { kids.forEach(r => issues.push({ t: 'missing', id: 'm' + r.n, n: r.n, size: r.size, pit: r.pit })); return; } frameUse.set(fk(q.f) + 'p', { f: q.f, rows: kids, parent: p.replace(/^([A-Z]+)(\d+)/, (m, a, b) => a + b.padStart(2, '0')) }); });
  frameUse.forEach(g => { if (g.rows.length === 1 && !g.parent) { const r = g.rows[0], need = area(r); if (need && Math.abs(g.f.a / need - 1) > .12) sizeOff.push({ n: r.n, plan: [r2(g.f.x1 - g.f.x0), r2(g.f.y1 - g.f.y0)], xls: r.size }); return void put(r.n, g.f, { pit: r.pit }); } const parts = splitFrame(g.f, g.rows); const id = 's' + g.rows[0].n; parts.forEach((f, i) => put(g.rows[i].n, f, { from: id, pit: g.rows[i].pit })); issues.push({ t: 'split', id, n: g.parent || g.rows.map(r => r.n).join(', '), names: g.rows.map(r => r.n), box: g.f, whole: g.parent || g.rows[0].n }); });
  Object.values(count).forEach(a => { if (a.length > 1) issues.push({ t: 'xldup', id: 'x' + a[0].n, n: a[0].n, rows: a.map(r => [r.sheet, r.r]) }); });

  // 2) บูธที่แปลนมีแต่ Excel ไม่มี
  const taken = (f, pad = .3) => booths.some(b => Math.min(f.x1, b.x + b.w / 2) - Math.max(f.x0, b.x - b.w / 2) > pad && Math.min(f.y1, b.y + b.d / 2) - Math.max(f.y0, b.y - b.d / 2) > pad);
  byKey.forEach((a, k) => { if (isWanted(k)) return; const t = a.find(t => t.l === main); if (!t) return; const f = frameOf(t); if (!f || f.a > 200 || taken(f)) return; const n = k.replace(/^([A-Z]+)(\d+)/, (m, p, b) => p + b.padStart(2, '0')); put(n, f, { from: 'e' + n }); issues.push({ t: 'extra', id: 'e' + n, n }); });

  // พาวิลเลียนที่ล้อมบูธย่อยไว้ข้างในถือว่าใช้ได้ แต่กรอบที่ทับบูธครึ่ง ๆ หรือเป็นกรอบของบูธเองใช้ไม่ได้
  const clash = f => { let sum = 0; for (const b of booths) { const x = Math.min(f.x1, b.x + b.w / 2) - Math.max(f.x0, b.x - b.w / 2), y = Math.min(f.y1, b.y + b.d / 2) - Math.max(f.y0, b.y - b.d / 2); if (x < .3 || y < .3) continue; if (x * y < b.w * b.d * .9) return true; sum += b.w * b.d; } return sum > f.a * .7; };

  // 3) พื้นที่ส่วนกลาง / ร้านที่ไม่มีเลขบูธ: ป้ายชื่อบนเลเยอร์เดียวกับเลขบูธ
  const zones = []; T.filter(t => t.l === main && !t.key && /[A-Za-zก-ฮ]{3}/.test(t.s) && !/^\d+(\.\d+)?\s*[x×*]\s*\d/i.test(t.s)).forEach(t => {
    let f = null; for (const [x, y] of spots(t)) if (f = RH.find(r => holds(r, x, y, .05) && r.a >= 6 && r.a < 900 && !(x !== t.x && clash(r)))) break;
    if (!f) { const s = T.map(q => ({ q, m: /^(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)/i.exec(q.s), d: Math.hypot(q.x - t.x, q.y - t.y) })).filter(q => q.m && q.d < 4).sort((a, b) => a.d - b.d)[0]; if (s) f = { x0: t.x - s.m[1] / 2, x1: t.x + +s.m[1] / 2, y0: t.y - s.m[2] / 2, y1: t.y + +s.m[2] / 2, a: s.m[1] * s.m[2], guess: true }; }
    if (!f && drawn) { const b = box(t); if (b && b.a >= 6 && b.a < 900) f = b; }
    if (!f) return; const z = zones.find(z => fk(z.f) === fk(f)); if (z) { z.t.push(t); z.s = [...z.t].sort((a, b) => b.y - a.y).map(q => q.s).join(' '); } else zones.push({ f, t: [t], s: t.s });
  });
  const free = zones.filter(z => !clash(z.f)), used = new Set(), named = new Map(); xls.rows.forEach(r => { if (!r.key && r.kind !== 3) { const k = r.kind + plainName(r.n); if (!named.has(k)) named.set(k, r); } });
  const near1 = [], pairs = []; [...named.values()].forEach(r => free.forEach(z => { const bare = r.n.replace(/\s*\d+$/, ''), s = Math.max(alike(r.n, z.s), alike(bare, z.s) * .98); if (s > .55) pairs.push({ r, z, s }); })); const got = new Map();
  pairs.sort((a, b) => b.s - a.s || a.z.f.x0 - b.z.f.x0 || b.z.f.y0 - a.z.f.y0).forEach(p => { if (used.has(p.z)) return; const g = got.get(p.r); if (!g) { got.set(p.r, [p.z]); used.add(p.z); } else if (p.s >= .9 && /[/,+&]/.test(p.r.n)) { g.push(p.z); used.add(p.z); } });
  named.forEach(r => { const g = got.get(r); if (!g) { missing.push(r); issues.push({ t: 'missing', id: 'm' + r.n, n: r.n, k: r.kind, size: r.size, pit: r.pit }); return; } const f = { x0: Math.min(...g.map(z => z.f.x0)), x1: Math.max(...g.map(z => z.f.x1)), y0: Math.min(...g.map(z => z.f.y0)), y1: Math.max(...g.map(z => z.f.y1)) }; const says = g.map(z => z.s).join(' + '); put(r.n, f, { k: r.kind, pit: r.pit }); if (g.some(z => plainName(z.s) !== plainName(r.n.replace(/\s*\d+$/, '')) && plainName(z.s) !== plainName(r.n))) near1.push({ n: r.n, plan: says }); });
  if (near1.length) issues.push({ t: 'alike', id: 'alike', list: near1 });
  free.filter(z => !used.has(z)).forEach(z => { let n = z.s, i = 2; while (booths.some(b => b.n === n)) n = z.s + ' ' + i++; const id = 'z' + n; put(n, z.f, { k: 1, from: id }); issues.push({ t: 'zone', id, n }); });
  xls.rows.filter(r => r.kind === 3).forEach(r => issues.push({ t: 'wait', id: 'w' + r.n, n: r.n, pit: r.pit }));
  const hb = { x0: Math.min(...booths.map(b => b.x - b.w / 2)) - 6, x1: Math.max(...booths.map(b => b.x + b.w / 2)) + 6, y0: Math.min(...booths.map(b => b.y - b.d / 2)) - 6, y1: Math.max(...booths.map(b => b.y + b.d / 2)) + 6 };
  const spare = [], sk = new Set(); for (const r of RH) { if (spare.length > 500) break; if (r.a < 3.5 || r.a > 420 || r.x1 - r.x0 < 1.8 || r.y1 - r.y0 < 1.8 || !holds(hb, (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2) || sk.has(fk(r)) || taken(r, .2)) continue; sk.add(fk(r)); spare.push(r); }
  if (sizeOff.length) issues.push({ t: 'size', id: 'size', list: sizeOff });

  // 4) ขอบฮอลล์ + หลุม
  const bx = { x0: Math.min(...booths.map(b => b.x - b.w / 2)), x1: Math.max(...booths.map(b => b.x + b.w / 2)), y0: Math.min(...booths.map(b => b.y - b.d / 2)), y1: Math.max(...booths.map(b => b.y + b.d / 2)) };
  const pits = findPits(ents, L, bx), O = { x: Math.min(bx.x0, pits ? pits.x0 : 1e9) - 2, y: Math.min(bx.y0, pits ? pits.y0 : 1e9) - 2 }, E1 = { x: Math.max(bx.x1, pits ? pits.x1 : -1e9) + 2, y: Math.max(bx.y1, pits ? pits.y1 : -1e9) + 2 };
  booths.forEach(b => { b.x = r2(b.x - O.x); b.y = r2(b.y - O.y); }); issues.forEach(i => { if (i.x !== undefined) { i.x = r2(i.x - O.x); i.y = r2(i.y - O.y); } if (i.at) i.at.forEach(p => { p.x = r2(p.x - O.x); p.y = r2(p.y - O.y); }); if (i.box) i.box = { x: r2((i.box.x0 + i.box.x1) / 2 - O.x), y: r2((i.box.y0 + i.box.y1) / 2 - O.y), w: r2(i.box.x1 - i.box.x0), d: r2(i.box.y1 - i.box.y0) }; });
  const grid = pits && { x: r2(pits.gx - O.x), dx: pits.dx, nx: pits.nx, y: r2(pits.gy - O.y), dy: pits.dy, ny: pits.ny, L0: pits.L0, R0: pits.R0, Ld: pits.Ld, Rd: pits.Rd, named: pits.named }, dots = pits ? pits.dots.map(d => [r2(d[0] - O.x), r2(d[1] - O.y)]) : [];
  if (!pits) issues.push({ t: 'nopit', id: 'nopit' }); else if (!pits.named) issues.push({ t: 'pitname', id: 'pitname' });
  const ev = { v: 1, w: r2(E1.x - O.x), h: r2(E1.y - O.y), booths: booths.sort((a, b) => a.k - b.k || a.n.localeCompare(b.n, 'en', { numeric: true })), grid, dots };
  nearPits(ev); const codes = [...want.values()]; notes.total = codes.length; notes.ok = codes.filter(r => ev.booths.some(b => b.n === r.n && !b.from)).length; notes.sheets = xls.sheets; notes.hidden = xls.hidden; notes.badpit = xls.rows.filter(r => r.badpit).map(r => [r.n, r.badpit]);
  if (notes.total > 9 && notes.ok < notes.total * .1) throw new Error('NO_MATCH');
  notes.title = xls.title || ''; return { ev, issues, notes, spare: spare.map(f => ({ x: r2((f.x0 + f.x1) / 2 - O.x), y: r2((f.y0 + f.y1) / 2 - O.y), w: r2(f.x1 - f.x0), d: r2(f.y1 - f.y0) })) };
}

// แบ่งกรอบเดียวเป็นหลายบูธตามขนาดใน Excel: ลองเรียงเป็นคอลัมน์ก่อน (ล่างขึ้นบน ซ้ายไปขวา แบบเดียวกับที่แปลนเรียงเลข)
function splitFrame(f, rows) {
  const W = f.x1 - f.x0, D = f.y1 - f.y0, n = rows.length, ar = rows.map(r => r.size.reduce((s, q) => s + q[0] * q[1], 0)), sum = ar.reduce((a, b) => a + b, 0), A = ar.every(a => a > 0) ? ar.map(a => a * W * D / sum) : ar.map(() => W * D / n); let best = null;
  for (const flip of [0, 1]) { const w = flip ? D : W, d = flip ? W : D; for (let c = 1; c <= n; c++) { const cw = w / c, o = []; let col = 0, y = 0, bad = 0; for (let i = 0; i < n; i++) { const h = A[i] / cw; if (y + h > d + .05) { bad += Math.abs(d - y); col++; y = 0; } if (col >= c) { bad = 1e9; break; } o.push([col * cw, y, cw, h]); y += h; } if (bad > .2 || col !== c - 1 || Math.abs(d - y) > .2) continue; const q = o.reduce((s, b, i) => s + Math.min(...(rows[i].size.length ? rows[i].size : [[Math.sqrt(A[i]), Math.sqrt(A[i])]]).map(z => Math.min(Math.abs(z[0] - b[2]) + Math.abs(z[1] - b[3]), Math.abs(z[1] - b[2]) + Math.abs(z[0] - b[3])))), 0) + flip * .01; if (!best || q < best.q) best = { q, o, flip }; } }
  if (!best) { const s = W > D ? 1 : 0; let p = 0; return A.map(a => { const k = a / (W * D), q = p; p += k; return s ? { x0: f.x0 + W * q, x1: f.x0 + W * p, y0: f.y0, y1: f.y1 } : { x0: f.x0, x1: f.x1, y0: f.y0 + D * q, y1: f.y0 + D * p }; }); }
  return best.o.map(([a, b, w, h]) => best.flip ? { x0: f.x0 + b, x1: f.x0 + b + h, y0: f.y0 + a, y1: f.y0 + a + w } : { x0: f.x0 + a, x1: f.x0 + a + w, y0: f.y0 + b, y1: f.y0 + b + h });
}

// หลุมไฟ: วงกลมขนาดเท่ากันที่เรียงเป็นตารางระยะเท่ากัน หลุมละ 1-4 จุด
function findPits(ents, L, bx) {
  const g = {}; for (const e of ents) if (e.k === 'C' && e.r > .02 && e.r < 1 && holds(bx, e.x, e.y, 6)) { const k = e.l + '|' + e.r.toFixed(2); (g[k] = g[k] || []).push([e.x, e.y]); }
  const cand = []; for (const k in g) { const u = []; const bk = new Map(); g[k].forEach(p => { const q = Math.round(p[0] / .15) + ',' + Math.round(p[1] / .15); if (!bk.has(q)) { bk.set(q, 1); u.push(p); } }); if (u.length < 12 || u.length > 6000) continue;
    const cl = [], cb = new Map(), S = 2.2; u.forEach(p => { let c = null; const a = Math.floor(p[0] / S), b = Math.floor(p[1] / S); for (let i = -1; i < 2 && !c; i++) for (let j = -1; j < 2 && !c; j++) for (const q of cb.get((a + i) + ',' + (b + j)) || []) if (Math.hypot(q.p[0][0] - p[0], q.p[0][1] - p[1]) < 1.6) { c = q; break; } if (c) c.p.push(p); else { c = { p: [p] }; cl.push(c); const q = a + ',' + b; (cb.get(q) || cb.set(q, []).get(q)).push(c); } });
    if (cl.length < 6 || cl.some(c => c.p.length > 12)) continue; cl.forEach(c => { c.x = (Math.min(...c.p.map(p => p[0])) + Math.max(...c.p.map(p => p[0]))) / 2; c.y = (Math.min(...c.p.map(p => p[1])) + Math.max(...c.p.map(p => p[1]))) / 2; });
    const axis = a => { const v = cl.map(c => c[a]).sort((p, q) => p - q), col = []; v.forEach(x => { const c = col[col.length - 1]; if (c && x - c.m < .9) { c.n++; c.m += (x - c.m) / c.n; } else col.push({ m: x, n: 1 }); }); const big = col.filter(c => c.n >= Math.max(2, median(col.map(q => q.n)) * .3)); if (big.length < 2) return null; const d = median(big.slice(1).map((c, i) => c.m - big[i].m)); if (d < 2 || d > 20) return null; const o = big[big.length >> 1].m; let f = 0, off = []; big.forEach(c => { const q = (c.m - o) / d, e = Math.abs(q - Math.round(q)); if (e < .12) { f++; off.push(c.m - Math.round(q) * d); } }); if (f < big.length * .7) return null; const b0 = median(off), n = big.map(c => Math.round((c.m - b0) / d)), lo = Math.min(...n); return { o: b0 + lo * d, d, n: Math.max(...n) - lo + 1 }; };
    const X = axis('x'), Y = axis('y'); if (!X || !Y) continue; const fit = cl.filter(c => Math.abs((c.x - X.o) / X.d - Math.round((c.x - X.o) / X.d)) < .15 && Math.abs((c.y - Y.o) / Y.d - Math.round((c.y - Y.o) / Y.d)) < .15); if (fit.length < cl.length * .7) continue; const score = fit.length * fit.length / cl.length; cand.push({ score, X, Y, fit }); }
  const all = cand.sort((a, b) => b.score - a.score).slice(0, 6).map(c => pitGrid(c, L, bx)); return all.find(p => p.named) || all[0] || null;
}
function pitGrid({ X, Y, fit }, L, bx) {
  const px = { ...X }, py = { ...Y };
  // ตัดหลุมของฮอลล์ข้าง ๆ ออก เหลือที่คลุมบูธ
  const cut = (A, lo, hi) => { let a = 0, b = A.n - 1; while (a < b && A.o + a * A.d < lo - A.d * .7) a++; while (b > a && A.o + b * A.d > hi + A.d * .45) b--; return { o: A.o + a * A.d, d: A.d, n: b - a + 1 }; }; X = cut(X, bx.x0, bx.x1); Y = cut(Y, bx.y0, bx.y1);
  const dots = []; fit.forEach(c => { const i = Math.round((c.x - X.o) / X.d), j = Math.round((c.y - Y.o) / Y.d); if (i >= 0 && i < X.n && j >= 0 && j < Y.n) dots.push(...c.p); });
  // ชื่อแถวกับชื่อเส้น: เลขเรียงแนวหนึ่ง ตัวอักษรเรียงอีกแนว
  const seq = (A, coord, other, conv) => { const by = {}; L.forEach(t => { const v = conv(t.s); if (v === null) return; const q = (t[coord] - A.o) / A.d, i = Math.round(q); if (Math.abs(q - i) > .3 || i < -1 || i > A.n) return; if (t[other] < Math.min(px.o, py.o) - 1e9) return; const g = Math.round(t[other] / 1.5); (by[g] = by[g] || new Map()).set(i, v); }); let b = null; for (const g in by) { const m = [...by[g]]; if (m.length < Math.max(3, A.n * .5)) continue; for (const d of [1, -1]) { const z = median(m.map(([i, v]) => v - d * i)), n = m.filter(([i, v]) => v - d * i === z).length; if (n >= m.length * .8 && (!b || n > b.n)) b = { n, z, d }; } } return b; };
  const num = s => /^\d{1,2}$/.test(s) ? +s : null, let1 = s => /^[A-Z]$/.test(s) ? s.charCodeAt(0) - 65 : null, near = t => holds({ x0: X.o - 14, x1: X.o + X.d * X.n + 14, y0: Y.o - 14, y1: Y.o + Y.d * Y.n + 14 }, t.x, t.y); L = L.filter(near);
  const rn = seq(Y, 'y', 'x', num), ln = seq(X, 'x', 'y', let1), ok = rn && ln && ln.z + (ln.d < 0 ? -(X.n - 1) : 0) >= 0;
  return { gx: X.o, dx: r2(X.d), nx: X.n, gy: Y.o, dy: r2(Y.d), ny: Y.n, L0: ok ? ln.z : 0, Ld: ok ? ln.d : 1, R0: ok ? rn.z : 1, Rd: ok ? rn.d : 1, named: !!ok, dots, x0: X.o - .5, x1: X.o + X.d * (X.n - 1) + .5, y0: Y.o - .5, y1: Y.o + Y.d * (Y.n - 1) + .5 };
}
const pitName = (g, i, j) => (g.R0 + g.Rd * j) + String.fromCharCode(65 + g.L0 + g.Ld * i);
// จุดย่อยในหลุม: คอลัมน์ซ้ายล่างขึ้นบน = 1, 2 คอลัมน์ขวา = 3, 4 ถ้ามีสองจุดเรียงแนวนอน = 1, 2 จากซ้ายไปขวา
function pitMap(ev) {
  const g = ev.grid, m = {}; if (!g) return m; ev.dots.forEach(([x, y]) => { const i = Math.round((x - g.x) / g.dx), j = Math.round((y - g.y) / g.dy); if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) return; const n = pitName(g, i, j), p = m[n] = m[n] || { n, i, j, x: g.x + i * g.dx, y: g.y + j * g.dy, s: [] }; p.s.push([x, y]); });
  Object.values(m).forEach(p => { if (p.s.length === 3) { const lo = Math.min(...p.s.map(q => q[1])), pair = p.s.filter(q => q[1] - lo < .2); if (pair.length === 2) p.s = pair; } // แบบหลุม 17C: คู่ล่างคือช่องจริง จุดที่สามคือสายเมนที่วาดทับ
    p.x = p.s.reduce((a, q) => a + q[0], 0) / p.s.length; p.y = p.s.reduce((a, q) => a + q[1], 0) / p.s.length; const flat = Math.max(...p.s.map(q => q[1])) - Math.min(...p.s.map(q => q[1])) < .2; p.s = [...p.s].sort((a, b) => flat ? a[0] - b[0] : (a[0] > p.x) - (b[0] > p.x) || a[1] - b[1]); }); return m;
}
function nearPits(ev) {
  const P = Object.values(pitMap(ev)); ev.booths.forEach(b => { delete b.near; delete b.area; if (!P.length) return; const a = { x0: b.x - b.w / 2, x1: b.x + b.w / 2, y0: b.y - b.d / 2, y1: b.y + b.d / 2 };
    if (b.k) { const q = P.filter(p => p.s.some(s => holds(a, s[0], s[1], .001))).sort((p, r) => (parseInt(p.n) - parseInt(r.n)) || (p.n.slice(-1) < r.n.slice(-1) ? -1 : 1)).map(p => p.n); if (q.length) { b.area = q; return; } }
    b.near = P.map(p => { let d = 1e9, e = 1e9; p.s.forEach(([x, y]) => { const h = r2(Math.hypot(Math.max(a.x0 - x, 0, x - a.x1), Math.max(a.y0 - y, 0, y - a.y1))), c = Math.hypot(x - b.x, y - b.y); if (h < d || h === d && c < e) { d = h; e = c; } }); return [d, e, p.n]; }).sort((p, q) => p[0] - q[0] || p[1] - q[1]).slice(0, 2).map(q => q[2]); });
}
