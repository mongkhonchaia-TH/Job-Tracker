// ฝั่งหน้าจอของตัวอ่านไฟล์: เปิด worker ส่งไฟล์ให้ แล้วรอผล
const Reader = (() => {
  let w = null, id = 0; const wait = new Map();
  const drop = code => { wait.forEach(p => p.no(new Error(code))); wait.clear(); if (w) { w.terminate(); w = null; } };
  function open() {
    if (w) return; if (typeof Worker === 'undefined') throw new Error('OLD_BROWSER'); const me = w = new Worker('hall/setup/worker.js?v=' + window.HALL_V); let alive = false;
    w.onmessage = ({ data: d }) => { alive = true; const p = wait.get(d.id); if (!p) return; if ('p' in d) return p.say && p.say(d.p); wait.delete(d.id); 'ok' in d ? p.ok(d.ok) : p.no(Object.assign(new Error(d.no), { why: d.why })); };
    w.onerror = e => { e.preventDefault && e.preventDefault(); if (w === me) drop(alive ? 'CRASH' : 'NET'); }; // ยังไม่เคยตอบเลย = โหลดตัวอ่านไม่สำเร็จ
  }
  const send = (d, say) => new Promise((ok, no) => { open(); d.id = ++id; wait.set(d.id, { ok, no, say }); w.postMessage(d); });
  return { xls: bytes => send({ t: 'xls', bytes }), plan: (bytes, say) => send({ t: 'plan', bytes }, say), match: () => send({ t: 'match' }), close: () => drop('CLOSED') };
})();
