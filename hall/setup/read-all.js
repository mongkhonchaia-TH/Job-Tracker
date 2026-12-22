// ทำงานใน worker.js: รับไฟล์ทีละชิ้น บอกความคืบหน้า แล้วจับคู่ ทำในนี้ทั้งหมดหน้าจอจึงไม่ค้าง
async function gunzip(buf) { // ป้อนตรงเข้าตัวแตกไฟล์
  buf = new Uint8Array(buf); if (buf[0] !== 0x1F || buf[1] !== 0x8B) return buf; // เซิร์ฟเวอร์แตกมาให้แล้ว
  if (typeof DecompressionStream === 'undefined') throw new Error('OLD_BROWSER'); const z = new DecompressionStream('gzip'), w = z.writable.getWriter(), r = z.readable.getReader(), o = []; let n = 0; w.write(buf).catch(() => {}); w.close().catch(() => {});
  for (;;) { const { done, value } = await r.read(); if (done) break; o.push(value); n += value.length; } const u = new Uint8Array(n); n = 0; for (const c of o) { u.set(c, n); n += c.length; } return u;
}
// ไลบรารีโหลดเมื่อต้องใช้เท่านั้น (DWG รวมกันราว 2.5 MB) เลขหลัง ?v= คือรุ่นของไลบรารี
const S = { plan: null, xls: null }, G = self, LIB = '../../vendor/', net = () => { throw new Error('NET'); }, use = f => { try { importScripts(LIB + f); } catch (e) { net(); } };
const wasm = async () => { try { const r = await fetch(LIB + 'libredwg/dwg.wasm.gz?v=0.9.16'); if (r.ok) return await r.arrayBuffer(); } catch (e) {} net(); };
async function work(d, say) {
  if (d.t === 'xls') { if (!G.XLSX) use('xlsx.js?v=0.18.5'); S.xls = readXls(G.XLSX, d.bytes); return { codes: S.xls.rows.filter(r => r.key).length, areas: S.xls.rows.filter(r => !r.key).length, sheets: S.xls.sheets.length }; }
  if (d.t === 'plan') {
    S.plan = null; const k = kindOf(d.bytes); if (k === 'dxf') S.plan = readDxf(d.bytes, p => say(p));
    else { const z = wasm(); z.catch(() => {}); if (!G.createModule) use('libredwg/dwg.js?v=0.9.16'); const m = await G.createModule({ wasmBinary: await gunzip(await z), print() {}, printErr() {} }), L = G['libredwg-web'], lib = L.LibreDwg.createByWasmInstance(m); say(.2); S.plan = readDwg(lib, L, d.bytes, p => say(.5 + p * .5)); }
    return { items: S.plan.ents.length };
  }
  if (d.t === 'match') return matchPlan(S.plan, S.xls);
}
