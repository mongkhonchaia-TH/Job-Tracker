// อ่าน DXF แบบตัวหนังสือ ทีละก้อน ไม่โหลดทั้งไฟล์เป็นข้อความก้อนเดียว
function readDxf(bytes, step) {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200000)); if (head.startsWith('AutoCAD Binary DXF')) throw new Error('DXF_BINARY'); if (!/^\s*(999|0)\s*\r?\n/.test(head)) throw new Error('DXF_BAD'); if (!/EOF\s*$/.test(new TextDecoder('latin1').decode(bytes.subarray(-200)).replace(/\0+$/, ''))) throw new Error('DXF_BAD'); // ไม่มีท้ายไฟล์ = โหลดมาไม่ครบ บูธจะหายเงียบ ๆ
  const ver = (/\$ACADVER\s+1\s+(AC\d+)/.exec(head) || [])[1] || 'AC1021', cp = (/\$DWGCODEPAGE\s+3\s+ANSI_(\d+)/.exec(head) || [])[1];
  let dec; try { dec = new TextDecoder(ver >= 'AC1021' ? 'utf-8' : cp ? 'windows-' + cp : 'windows-874'); } catch (e) { dec = new TextDecoder('windows-874'); }
  const ents = [], blocks = {}, base = {}; let sec = '', want = false, code = null, cur = null, block = null, host = null, carry = '', named = false, top = false;
  const N = parseFloat, out = e => { if (!e || e.paper) return; if (block !== null) (blocks[block] = blocks[block] || []).push(e); else if (sec === 'ENTITIES') ents.push(e); };
  const flush = () => { const e = cur; cur = null; if (!e) return; const l = e[8] || '0', paper = e[67] === '1';
    if (e.t === 'VERTEX' && host) { host.v.push([N(e[10]), N(e[20])]); return; } if (e.t === 'SEQEND') { if (host && host.k === 'P') { if (host.closed && host.v.length) host.v.push(host.v[0]); if (host.v.length > 1 && host.v.length < 42) out(host); } else if (host) out(host); host = null; return; }
    if (e.t === 'ATTRIB' && host && host.k === 'I') { host.at.push({ k: 'T', s: e[1] || '', x: N(e[10]), y: N(e[20]), h: N(e[40]) || 0, l }); return; }
    if (host && host.k === 'I') { out(host); host = null; }
    if (e.t === 'TEXT') { const al = (e[72] && e[72] !== '0') || (e[73] && e[73] !== '0'); out({ k: 'T', s: e[1] || '', x: N(al && e[11] ? e[11] : e[10]), y: N(al && e[21] ? e[21] : e[20]), h: N(e[40]) || 0, l, paper }); }
    else if (e.t === 'MTEXT') out({ k: 'T', s: (e.m || '') + (e[1] || ''), x: N(e[10]), y: N(e[20]), h: N(e[40]) || 0, l, paper });
    else if (e.t === 'CIRCLE') out({ k: 'C', x: N(e[10]), y: N(e[20]), r: N(e[40]), l, paper });
    else if (e.t === 'LINE') out({ k: 'L', v: [[N(e[10]), N(e[20])], [N(e[11]), N(e[21])]], l, paper });
    else if (e.t === 'LWPOLYLINE') { const v = e.v; if (v.length > 1 && v.length <= 40 && v.every(p => p.length === 2)) { if (+e[70] & 1) v.push(v[0]); out({ k: 'P', v, l, paper }); } }
    else if (e.t === 'POLYLINE') host = { k: 'P', v: [], closed: +e[70] & 1, l, paper };
    else if (e.t === 'INSERT') { const o = { k: 'I', b: e[2], x: N(e[10]), y: N(e[20]), sx: N(e[41] || 1), sy: N(e[42] || 1), r: N(e[50] || 0) * Math.PI / 180, at: [], l, paper }; if (e[66] === '1') host = o; else out(o); } };
  const KIND = { TEXT: 1, MTEXT: 1, CIRCLE: 1, LINE: 1, LWPOLYLINE: 1, POLYLINE: 1, VERTEX: 1, SEQEND: 1, INSERT: 1, ATTRIB: 1 };
  const pair = (c, v) => {
    if (c === 0) { flush(); top = false; v = v.trim(); if (v === 'ENDSEC') { sec = ''; if (host) { out(host); host = null; } } else if (v === 'SECTION') want = true; else if (v === 'BLOCK') { block = ''; named = false; top = true; } else if (v === 'ENDBLK') { if (host) { out(host); host = null; } block = null; } else if ((sec === 'ENTITIES' || (sec === 'BLOCKS' && block)) && KIND[v]) cur = { t: v, v: [] }; return; }
    if (want && c === 2) { sec = v.trim(); want = false; return; }
    if (sec === 'BLOCKS' && block !== null && !named && c === 2) { block = v.trim(); named = true; return; }
    if (top && block && (c === 10 || c === 20)) { (base[block] = base[block] || [0, 0])[c === 10 ? 0 : 1] = N(v) || 0; return; } // จุดอ้างอิงของบล็อก
    if (!cur) return;
    if (cur.t === 'LWPOLYLINE' && (c === 10 || c === 20)) { if (c === 10) cur.v.push([N(v)]); else cur.v[cur.v.length - 1].push(N(v)); return; }
    if (c === 3 && cur.t === 'MTEXT') { cur.m = (cur.m || '') + v; return; } if (cur[c] === undefined) cur[c] = c === 1 ? v : v.trim();
  };
  const CH = 1 << 20;
  for (let at = 0; at < bytes.length; at += CH) {
    if (step) step(at / bytes.length); const s = carry + dec.decode(bytes.subarray(at, at + CH), { stream: true }); let i = 0, j;
    while ((j = s.indexOf('\n', i)) >= 0) { const line = s.charCodeAt(j - 1) === 13 ? s.slice(i, j - 1) : s.slice(i, j); i = j + 1; if (code === null) code = parseInt(line, 10); else { pair(code, line); code = null; } }
    carry = s.slice(i);
  }
  if (code !== null && carry) pair(code, carry); flush(); if (host) out(host); if (!ents.length) throw new Error('DXF_EMPTY'); return { ents, blocks, base };
}
