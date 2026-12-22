// เลขบูธที่คนพิมพ์ในใบงาน -> ชื่อบูธในแปลน (B2 = B02, C2.2 = C02.2, "ตระวันสรีทอง" = "ตะวันสีทอง PAVILION")
// จับผิดบูธแย่กว่าจับไม่ได้: อะไรที่ไม่ชัดจะคืนว่าไม่เจอ หรือคืนพร้อม sure:false ให้หน้าจอบอกว่าเป็นการเดา
// ใช้ boothKey กับ thNum จาก setup/read-xls.js (ตัวเดียวกับตอนอ่าน Excel)
function boothFinder(names) {
  const byKey = {}, parts = {}, areas = [];
  const clean = s => thNum(String(s || '')).normalize('NFC').replace(/เเ/g, 'แ').replace(/\u0E4D\u0E32/g, 'ำ').replace(/\s+/g, ' ').trim();
  const plain = s => clean(s).toLowerCase().replace(/[^a-z0-9ก-๙]/g, '');
  names.forEach(n => { const k = boothKey(n); if (!k) return areas.push(area(n)); byKey[k] = n; const m = /^(.+)\.\d+$/.exec(k); if (m) (parts[m[1]] = parts[m[1]] || []).push(n); });

  // ----- ชื่อพื้นที่ -----
  function area(n) {
    const s = clean(n).toLowerCase().replace(/^(booth|บูธ|บู๊ท|บู้ท|บูท|พื้นที่|โซน)\s*/, ''), core = s.replace(/\b(pavilion|stage|zone|area|booth|counter|hall)\b/g, ' ');
    const forms = [...new Set([plain(s), plain(core), plain(s).replace(/[a-z0-9]/g, ''), plain(core).replace(/[^a-z]/g, '')])].filter(f => f.length >= 6);
    // ตัวเลขกับตัวอักษรเดี่ยวต้องตรงเป๊ะ: Hall 1 ไม่ใช่ Hall 2, Stage A ไม่ใช่ Stage B
    return { n, full: plain(s), forms, mark: (s.match(/\d+|(?:^|\s)[a-zก-ฮ](?=\s|$)/g) || []).map(x => x.trim().replace(/^0+(?=\d)/, '')).sort().join() };
  }
  function far(a, b) { // จำนวนตัวอักษรที่ต่างกัน
    let r = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(r[j] + 1, q[j - 1] + 1, r[j - 1] + (a[i - 1] !== b[j - 1])); r = q; }
    return r[b.length];
  }
  function findArea(text) {
    const q = area(text); if (q.full.length < 4) return null; const same = areas.filter(a => a.full === q.full); if (same.length === 1) return { names: [same[0].n], sure: true };
    const score = areas.filter(a => a.mark === q.mark).map(a => ({ n: a.n, s: Math.max(0, ...a.forms.flatMap(f => q.forms.map(g => 1 - far(f, g) / Math.max(f.length, g.length)))) })).sort((a, b) => b.s - a.s);
    return score[0] && score[0].s >= .75 && (!score[1] || score[1].s <= score[0].s - .1) ? { names: [score[0].n], sure: false } : null;
  }

  // ----- เลขบูธ -----
  const TOKEN = /(^|[^A-Z0-9])([A-Z]{1,3})([\s\-_.]{0,3})(\d{1,3})(?:([\-_/.])(\d{1,2})(?!\d)|([A-Z])(?![A-Z]))?(?![A-Z0-9])/g;
  function tokens(text) { const o = [], s = clean(text).toUpperCase(); let m; TOKEN.lastIndex = 0; while ((m = TOKEN.exec(s))) { o.push({ at: m.index + m[1].length, end: TOKEN.lastIndex, z: m[2], gap: m[3], a: +m[4], sep: m[5], b: m[6] === undefined ? null : +m[6], x: m[7] || '' }); } return { s, list: o }; }
  function named(t) { // เลขหนึ่งตัว -> บูธในแปลน
    const k = t.z + t.a, full = t.b === null ? k + t.x : `${k}.${t.b}`; if (byKey[full]) return { names: [byKey[full]], sure: true };
    if (t.sep === '-' && t.b > t.a && t.b - t.a <= 12 && byKey[k] && byKey[t.z + t.b]) return { names: run(t.z, t.a, t.b), sure: true }; // A1-3
    if (t.b === null && !t.x && parts[k]) return { names: parts[k], sure: false }; // พิมพ์ C02 แต่แปลนแยกเป็น C02.1 กับ C02.2
    return null;
  }
  const run = (z, a, b) => { const o = []; for (let i = a; i <= b; i++) if (byKey[z + i]) o.push(byKey[z + i]); return o; };
  function inField(text) {
    const { s, list } = tokens(text), out = []; let sure = true;
    list.forEach((t, i) => { const r = named(t), p = list[i - 1]; if (!r) return void (sure = false); if (p && p.z === t.z && p.b === null && t.b === null && t.a > p.a && t.a - p.a <= 12 && /^\s*(-|–|ถึง|TO)\s*$/.test(s.slice(p.end, t.at))) out.push(...run(t.z, p.a, t.a)); out.push(...r.names); if (!r.sure) sure = false; });
    return out.length ? { names: [...new Set(out)], sure } : null;
  }
  function inDetails(text) {
    const { s, list } = tokens(text), strong = [], weak = new Set(); let last = null;
    list.forEach(t => {
      const r = named(t), before = s.slice(Math.max(0, t.at - 24), t.at), after = s.slice(t.end, t.end + 6);
      if (/(BOOTH|บูธ|บู๊ท|บู้ท|บูท)\s*(NO\.?|เลขที่|หมายเลข|เลข|ที่)?\s*$/.test(before) || last !== null && /^\s*(,|\/|&|\+|และ|กับ|-|ถึง)\s*(BOOTH|บูธ)?\s*$/.test(s.slice(last, t.at))) { last = t.end; if (r) strong.push(...r.names); return; }
      last = null; if (r && r.sure && !t.gap && t.b !== 0 && !/(เบรกเกอร์|เบรคเกอร์|เซอร์กิต|ลูกย่อย|หลอด|ปลั๊ก|กระดาษ|ขนาด|รุ่น|สาย|หลุม|BREAKER|MCB|SIZE|TYPE|MODEL|PIT)\s*$/.test(before) && !/^\s*(แอมป์|AMP|A\b|วัตต์|KW|W\b|V\b)/.test(after)) r.names.forEach(n => weak.add(n));
    });
    if (strong.length) return { names: [...new Set(strong)], sure: false }; if (weak.size === 1) return { names: [...weak], sure: false };
    const p = plain(text), hit = areas.filter(a => a.full.length >= 6 && p.includes(a.full)).sort((a, b) => b.full.length - a.full.length)[0]; return hit ? { names: [hit.n], sure: false } : null;
  }

  // from: อ่านเจอจากช่องบูธ (booth) หรือจากรายละเอียด (details)
  return (booth, details) => {
    const b = clean(booth); let r = b && (inField(b) || findArea(b)); if (r) return { ...r, from: 'booth' };
    r = inDetails(details); return r ? { ...r, from: 'details' } : { names: [], sure: false, from: '' };
  };
}
