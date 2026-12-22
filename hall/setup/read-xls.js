// อ่านรายชื่อบูธจาก Excel: หาแถวหัวตารางเอง ไม่ยึดเลขคอลัมน์ ข้ามแถวที่ซ่อนและแถวรวม
const CODE = /^([A-Z]{1,3})0*(\d{1,3})(?:\.0*(\d{1,2})|([A-Z]))?$/;
const thNum = s => String(s).replace(/[๐-๙]/g, d => d.charCodeAt(0) - 3664);
// กุญแจเทียบชื่อ: "a-01" "A 1" "A01" เป็นบูธเดียวกัน แต่ A1 กับ A10 และ A5 กับ A5.1 ต้องไม่ใช่
function boothKey(s) { s = thNum(s).toUpperCase().replace(/^(BOOTH|บูธ)\s*(NO\.?)?\s*/, '').replace(/\s+/g, '').replace(/^([A-Z]+)[-_.](?=\d)/, '$1').replace(/(\d)[-_/.](\d)/, '$1.$2'); const m = CODE.exec(s); return m ? m[1] + +m[2] + (m[3] ? '.' + +m[3] : m[4] || '') : null; }
const PITNAME = /^(\d{1,2})([A-Z])([1-4])?$/; // แถว + เส้น + ช่องย่อย เช่น 4D2
function pitKey(s) { const m = PITNAME.exec(thNum(s).toUpperCase().replace(/[\s\-.]/g, '')); return m ? +m[1] + m[2] + (m[3] || '') : null; }
// "4D1, 4D2" "4D1-2" "4D1/2" -> ทีละช่อง ถ้ามีส่วนที่อ่านไม่ออก คืนข้อความเดิมไว้บอกคน
function pitsOf(s) {
  const t = thNum(s).toUpperCase().replace(/หลุม|PIT|NO\.|และ|\bAND\b/g, ' , '), ok = [];
  const rest = t.replace(/(^|[^\dA-Z])(\d{1,2})[\s\-.]*([A-Z])(?:[\s\-.]*([1-4]))?((?:\s*[-–\/,&+]\s*[1-4](?!\s*[\dA-Z]))*)(?![\dA-Z])/g, (m, pre, r, l, a, more) => { const b = +r + l; if (!a) { if (more) return m; ok.push(b); return ' '; } ok.push(b + a); let last = +a; more.replace(/([-–\/,&+])\s*([1-4])/g, (q, sep, d) => { if (/[-–]/.test(sep)) for (let i = last + 1; i < +d; i++) ok.push(b + i); ok.push(b + d); last = +d; }); return ' '; });
  return { ok: [...new Set(ok)], bad: /[\dA-Zก-๙]/.test(rest) ? String(s).trim().slice(0, 40) : '' };
}
const TOTAL = /^(grand\s*|sub\s*-?\s*)?totals?\s*([:=(\d].*)?$|^total\s+(add|extra|order)|^(ยอด)?รวม(\s|:|ทั้ง|ทุก|โซน|บูธ|พื้นที่|จำนวน|\d|$)/i, ENDS = /^(grand\s*)?total|^ยอดรวม|^รวมทั้ง/i, COMMON = /ส่วนกลาง|common\s*area|public\s*area|organi[sz]er/i, WAITS = /รอ(ตำแหน่ง|เลขบูธ)|waiting|pending|\bTB[AC]\b/i;
function readXls(XLSX, bytes) {
  let wb; try { wb = XLSX.read(bytes, { type: 'array', cellStyles: true, cellHTML: false, cellFormula: false, cellText: false }); } catch (e) { throw new Error('XLS_OPEN'); }
  const rows = [], sheets = [], titles = []; let hidden = 0;
  wb.SheetNames.forEach((name, si) => {
    const ws = wb.Sheets[name]; if (!ws || !ws['!ref']) return; if (((wb.Workbook || {}).Sheets || [])[si] && wb.Workbook.Sheets[si].Hidden) return;
    const R = XLSX.utils.decode_range(ws['!ref']), W = Math.min(R.e.c, 120), H = Math.min(R.e.r, 5000), at = (r, c) => { const x = ws[XLSX.utils.encode_cell({ r, c })]; return x && x.v !== undefined && x.v !== null ? String(x.v).trim() : ''; };
    let hr = -1, bc = -1; for (let r = 0; r <= Math.min(H, 30) && hr < 0; r++) for (let c = 0; c <= W; c++) if (/^(booth|บูธ|stand)\s*(no|number|code|name)?\.?$|^(เลข|หมายเลข|เลขที่|รหัส|ชื่อ)\s*บูธ$|booth\s*(no|number)/i.test(at(r, c))) { hr = r; bc = c; break; }
    if (hr < 0) { // ไม่มีหัวตาราง: หาคอลัมน์ที่มีเลขบูธมากที่สุด
      let best = 4; for (let c = 0; c <= Math.min(W, 20); c++) { let n = 0; for (let r = 0; r <= H; r++) if (boothKey(at(r, c))) n++; if (n > best) { best = n; bc = c; } } if (bc < 0) return; while (hr < H && !boothKey(at(hr + 1, bc))) hr++;
    }
    let first = hr + 1; while (first <= H && !boothKey(at(first, bc))) first++; if (first > H) return;
    const size = {}, one = [], pit = []; // หัวคอลัมน์อาจกินหลายแถว ตั้งแต่แถวหัวตารางถึงแถวก่อนบูธแรก
    for (let c = 0; c <= W; c++) for (let r = Math.max(0, hr - 1); r < first; r++) { const t = at(r, c), m = /^(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)/i.exec(t); if (m && c !== bc) size[c] = [+m[1], +m[2]]; else if (/^(size|ขนาด)/i.test(t)) one.push(c); else if (/^(pit(\s*no\.?)?|หลุม|เลขหลุม|หลุมไฟ|หลุมจริง)$/i.test(t)) pit.push(c); }
    { let t = ''; for (let r = 0; r < hr && !t; r++) for (let c = 0; c <= Math.min(W, 12) && !t; c++) { const v = at(r, c); if (/^(show|event|งาน|ชื่องาน|project)\s*:?$/i.test(v)) { for (let k = c + 1; k <= c + 6 && !t; k++) t = at(r, k); } else if (v.length > 7 && !/^(duration|date|note|วันที่|หมายเหตุ)/i.test(v)) t = v.replace(/^(show|event|งาน|ชื่องาน)\s*:\s*/i, ''); } t = t.replace(/\s+/g, ' ').slice(0, 60); if (t && !titles.includes(t)) titles.push(t); }
    let sec = '', used = 0, ended = false;
    for (let r = first; r <= H; r++) {
      const v = at(r, bc); if (!v) continue; if (TOTAL.test(v)) { ended = ended || ENDS.test(v); continue; } if (ended && (COMMON.test(v) || WAITS.test(v))) ended = false; if (ended && !boothKey(v)) continue; /* รวมย่อยกลางตารางต้องอ่านต่อ */ const ri = (ws['!rows'] || [])[r]; if (ri && ri.hidden) { hidden++; continue; }
      const sz = []; for (const c in size) { const q = parseFloat(at(r, +c)); if (q > 0) for (let i = 0; i < Math.min(q, 20); i++) sz.push(size[c]); }
      if (!sz.length) for (const c of one) { const m = /(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)/i.exec(at(r, c)); if (m) { sz.push([+m[1], +m[2]]); break; } }
      const key = boothKey(v), row = { sheet: name, r: r + 1, n: v.replace(/\s+/g, ' '), key, size: sz, kind: 0 };
      { const all = [], bad = []; for (const c of pit) { const p = pitsOf(at(r, c)); all.push(...p.ok); if (p.bad) bad.push(p.bad); } if (all.length) row.pit = [...new Set(all)].join(', '); if (bad.length) row.badpit = bad.join(', '); }
      if (!key) { // ไม่ใช่เลขบูธ: หัวข้อโซน หรือพื้นที่ส่วนกลาง
        if (COMMON.test(v) && !sz.length) { sec = 'common'; continue; } if (WAITS.test(v) && !sz.length) { sec = 'wait'; continue; }
        if (sec === 'common') row.kind = 1; else if (sec === 'wait') row.kind = 3; else if (sz.length) row.kind = 2; else continue; }
      else { row.n = key.replace(/^([A-Z]+)(\d+)/, (m, a, b) => a + b.padStart(2, '0')); if (sec) sec = ''; }
      rows.push(row); used++;
    }
    sheets.push({ name, rows: used });
  });
  if (!rows.some(r => r.key)) throw new Error('XLS_NOBOOTH'); return { rows, sheets, hidden, title: titles.slice(0, 2).join(' + ') };
}
