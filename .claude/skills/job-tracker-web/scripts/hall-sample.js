// A made-up event: builds a floor plan (DXF) and a booth list, used to test the hall setup screen with many kinds of plans
function sampleEvent(o = {}) {
  o = { u: 1, layer: 'BOOTH-NO', pits: 1, names: 1, ox: 5200, oy: 910, mtext: 0, block: 0, lines: 0, ver: 'AC1027', ...o }; const E = [], B = [], rows = [], U = o.u, X = v => ((v + o.ox) * U).toFixed(4), Y = v => ((v + o.oy) * U).toFixed(4), H = v => (v * U).toFixed(4);
  const text = (s, x, y, h, l) => E.push(o.mtext ? `0\nMTEXT\n8\n${l}\n10\n${X(x)}\n20\n${Y(y)}\n40\n${H(h)}\n71\n5\n1\n\\pxqc;{\\fArial|b0|i0|c0|p34;${s}}` : `0\nTEXT\n8\n${l}\n10\n${X(x)}\n20\n${Y(y)}\n40\n${H(h)}\n1\n${s}`);
  const rect = (x, y, w, d, l) => { const P = [[x, y], [x + w, y], [x + w, y + d], [x, y + d]]; if (o.lines) P.forEach((p, i) => { const q = P[(i + 1) % 4]; E.push(`0\nLINE\n8\n${l}\n10\n${X(p[0])}\n20\n${Y(p[1])}\n11\n${X(q[0])}\n21\n${Y(q[1])}`); }); else E.push(`0\nLWPOLYLINE\n8\n${l}\n90\n4\n70\n1\n` + P.map(p => `10\n${X(p[0])}\n20\n${Y(p[1])}`).join('\n')); };
  const truth = {}, sizes = {}; const booth = (n, x, y, w, d, xls = [[w, d]], plan = 1) => {
    truth[n] = [x + w / 2, y + d / 2, w, d]; if (plan) { if (o.block) { const k = `B${w}x${d}`; if (!sizes[k]) { sizes[k] = 1; B.push(`0\nBLOCK\n8\n0\n2\n${k}\n10\n0\n20\n0\n0\nLWPOLYLINE\n8\nX\n90\n4\n70\n1\n10\n0\n20\n0\n10\n${H(w)}\n20\n0\n10\n${H(w)}\n20\n${H(d)}\n10\n0\n20\n${H(d)}\n0\nENDBLK\n8\n0`); } E.push(`0\nINSERT\n8\n${o.layer}\n66\n1\n2\n${k}\n10\n${X(x)}\n20\n${Y(y)}\n0\nATTRIB\n8\n${o.layer}\n10\n${X(x + w / 2)}\n20\n${Y(y + d / 2)}\n40\n${H(.4)}\n1\n${n}\n2\nNO\n0\nSEQEND\n8\n0`); } else { rect(x, y, w, d, 'OUTLINE'); text(n, x + w * .3, y + d * .45, .4, o.layer); } } if (xls) rows.push([n, xls]); };
  // แถวบูธ M N P Q R คั่นด้วยทางเดิน 3 เมตร
  'MNPQ'.split('').forEach((z, r) => { for (let i = 0; i < 10; i++) for (const k of [0, 1]) booth(z + String(i * 2 + k + 1).padStart(2, '0'), 4 + i * 3 + (i > 4 ? 3 : 0), 5 + r * 9 + k * 3, 3, 3); });
  booth('R01', 40, 5, 6, 6); booth('R02', 40, 14, 6, 6); booth('R03', 40, 23, 6, 3, [[3, 3], [3, 3]]);
  rect(40, 29, 6, 3, 'OUTLINE'); text('R05', 41.5, 30.2, .4, o.layer); truth['R05.1'] = [41.5, 30.5, 3, 3]; truth['R05.2'] = [44.5, 30.5, 3, 3]; rows.push(['R05.1', [[3, 3]]], ['R05.2', [[3, 3]]]);
  rows.push(['R06', [[3, 3]]]); booth('R07', 40, 33, 3, 3, null); // R06 อยู่ใน Excel อย่างเดียว R07 อยู่ในแปลนอย่างเดียว
  rect(8, 43, 18, 8, 'OUTLINE'); text('MAIN STAGE', 13, 47, .8, o.layer); rect(30, 43, 9, 6, 'OUTLINE'); text('INFORMATION', 32, 46, .6, o.layer); rows.push(['ไฟส่วนกลาง'], ['Main Stage'], ['Information']);
  if (o.outside) ['M01', 'M02', 'N01'].forEach((n, i) => { rect(120 + i * 4, 5, 3, 3, 'OUTLINE'); text(n, 121 + i * 4, 6, .4, o.layer); });
  if (o.twice) { rect(20, 39, 3, 3, 'OUTLINE'); text('M05', 21, 40, .4, o.layer); }
  if (o.share) { rect(30, 53, 6, 3, 'OUTLINE'); text('S01', 31, 54.2, .4, o.layer); text('S02', 34, 54.2, .4, o.layer); rows.push(['S01', [[3, 3]]], ['S02', [[3, 3]]]); }
  if (o.badsize) rows.find(r => r[0] === 'N05')[1] = [[2, 2]];
  if (o.pits) for (let r = 0; r < 8; r++) for (let i = 0; i < 6; i++) for (const [a, b] of [[-.3, -.35], [-.3, .35], [.3, -.35], [.3, .35]]) E.push(`0\nCIRCLE\n8\nFLOOR\n10\n${X(3 + i * 9 + a)}\n20\n${Y(3 + r * 7 + b)}\n40\n${H(.1)}`);
  if (o.pits && o.names) { for (let r = 0; r < 8; r++) text(String(r + 1), -1.5, 3 + r * 7, 1, 'FLOOR'); for (let i = 0; i < 6; i++) text('ABCDEF'[i], 3 + i * 9, -.5, 1, 'FLOOR'); }
  for (let i = 0; i < 40; i++) E.push(`0\nLINE\n8\nWALL\n10\n${X(-3)}\n20\n${Y(i * 1.5)}\n11\n${X(-2.6)}\n21\n${Y(i * 1.5)}`); text('FIRE EXIT', -2, 20, .4, 'ROOM'); text('12', 50, 60, .4, 'DIM');
  const dxf = `0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\n${o.ver}\n9\n$DWGCODEPAGE\n3\nANSI_874\n0\nENDSEC\n0\nSECTION\n2\nBLOCKS\n${B.length ? B.join('\n') + '\n' : ''}0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${E.join('\n')}\n0\nENDSEC\n0\nEOF\n`;
  const keys = [...new Set(rows.flatMap(r => (r[1] || []).map(s => s.join('x'))))], table = [['งานตัวอย่าง Hall 3'], [], ['No.', 'BOOTH No.', ...keys, 'COMPANY', 'Pit'], ...rows.map((r, i) => [i + 1, r[0], ...keys.map(k => { const n = (r[1] || []).filter(s => s.join('x') === k).length; return n || ''; }), r[1] ? 'บริษัทตัวอย่าง ' + (i + 1) : '', r[0] === 'M02' ? '1A3' : '']), [], ['', 'Total', ...keys.map(() => 1)]];
  return { dxf, table, truth };
}
// two files a test can hand to the setup screen: the plan (DXF) and the booth list (Excel)
function sampleFiles(o) {
  const s = sampleEvent(o), XLSX = require('../../../../vendor/xlsx.js'), wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s.table), 'booth');
  return { truth: s.truth, plan: { name: 'plan.dxf', mimeType: 'application/octet-stream', buffer: Buffer.from(s.dxf, 'latin1') }, xls: { name: 'งานตัวอย่าง.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })) } };
}
module.exports = { sampleEvent, sampleFiles };
