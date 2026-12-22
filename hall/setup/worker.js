// ตัวอ่านแปลนกับ Excel ทำงานเบื้องหลัง หน้าจอไม่ค้าง ไฟล์ของงานอยู่ในเครื่องนี้ ไม่ถูกส่งไปไหน
self.global = undefined; // ไลบรารี DWG เช็กตัวนี้เพื่อดูว่าอยู่ใน Node หรือเปล่า
importScripts(...['kind', 'read-xls', 'read-dxf', 'read-dwg', 'match', 'read-all'].map(f => f + '.js' + location.search));
onmessage = async ({ data: d }) => {
  try { postMessage({ id: d.id, ok: await work(d, p => postMessage({ id: d.id, p })) }); }
  catch (e) { const m = String((e && e.message) || e); postMessage({ id: d.id, no: /^[A-Z_]+$/.test(m) ? m : /memory|alloc|OOM/i.test(m) ? 'MEMORY' : 'READ', why: m.slice(0, 200) }); }
};
postMessage({ id: 0 }); // บอกหน้าจอว่าโหลดเสร็จ พร้อมรับไฟล์
