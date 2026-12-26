// Builds the staff guide: one 1080x1920 PNG per page (for LINE) and one PDF with every page.
// Screenshots come from shots.js (sample data on the tests' mock). Run: node build.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const DIR = __dirname;
const SHOTS = path.join(DIR, 'shots');
const OUT = path.join(DIR, 'out');
fs.mkdirSync(OUT, { recursive: true });
const rects = JSON.parse(fs.readFileSync(path.join(SHOTS, 'rects.json'), 'utf8'));
const SITE = 'mongkhonchaia-th.github.io/Job-Tracker';
const FONT_DIR = path.resolve(__dirname, '../../fonts');
const fontCss = [400, 500, 600, 700].map(w => ['thai', 'latin'].map(sub => {
  const b64 = fs.readFileSync(path.join(FONT_DIR, `ibm-plex-sans-thai-${sub}-${w}-normal.woff2`)).toString('base64');
  return `@font-face{font-family:'Plex';font-weight:${w};src:url(data:font/woff2;base64,${b64}) format('woff2');}`;
}).join('')).join('');
const img64 = {};
const shotSrc = (name) => (img64[name] ||= 'data:image/png;base64,' + fs.readFileSync(path.join(SHOTS, name + '.png')).toString('base64'));

const C = { ink: '#0E1526', tint: '#1D5FE0', mark: '#FF2D55' };
const TAGS = { all: ['สำหรับทุกคน', '#E8ECF4', '#0E1526'], counter: ['สำหรับ Counter', '#FFD23F', '#141B2A'], elec: ['สำหรับช่าง Electrical', '#FFD23F', '#141B2A'], pc: ['ใช้บนคอมพิวเตอร์', '#E8ECF4', '#0E1526'] };
const b = (t, kind = 'ghost') => `<span class="btn ${kind}">${t}</span>`; // a button name as it looks in the app
const num = (n) => `<span class="n">${n}</span>`;

// part of a screenshot that holds the named boxes (plus some room around them)
function around(name, keys, pad = 12, more = {}) {
  const r = rects[name], bs = keys.map(k => { if (!r[k]) throw new Error(`no box ${name}.${k}`); return r[k]; }), P = { t: pad, b: pad, l: pad, r: pad, ...more }, S = r._size;
  const x = more.full ? 0 : Math.max(0, Math.min(...bs.map(q => q.x)) - P.l), y = Math.max(0, Math.min(...bs.map(q => q.y)) - P.t);
  const x2 = more.full ? S.width : Math.min(S.width, Math.max(...bs.map(q => q.x + q.w)) + P.r), y2 = Math.min(S.height, Math.max(...bs.map(q => q.y + q.h)) + P.b);
  return { x, y, w: x2 - x, h: y2 - y };
}
// screenshot crop with numbered marks: marks = [[number, box name, side of the box, options]]
function shotBox(name, crop, width, marks = [], style = '') {
  const s = width / crop.w, r = rects[name], R = 15;
  const marksHtml = marks.map(([n, key, side = 'l', o = {}]) => {
    const q = key.includes('+') ? key.split('+').map(k => r[k]).reduce((a, c) => { const x = Math.min(a.x, c.x), y = Math.min(a.y, c.y); return { x, y, w: Math.max(a.x + a.w, c.x + c.w) - x, h: Math.max(a.y + a.h, c.y + c.h) - y }; }) : r[key]; if (!q) throw new Error(`no box ${name}.${key}`);
    const pad = o.pad ?? 3, x = (q.x - crop.x) * s - pad, y = (q.y - crop.y) * s - pad, w = q.w * s + pad * 2, h = q.h * s + pad * 2;
    let [cx, cy] = { tl: [x, y], tr: [x + w, y], bl: [x, y + h], br: [x + w, y + h], l: [x - 11, y + h / 2], r: [x + w + 11, y + h / 2], t: [x + w / 2, y - 5], b: [x + w / 2, y + h + 5] }[side];
    cx += o.dx || 0; cy += o.dy || 0;
    return `${o.noBox ? '' : `<div class="mk-box" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"></div>`}<div class="mk" style="left:${cx - R}px;top:${cy - R}px">${n}</div>`;
  }).join('');
  return `<div class="shot" style="width:${width}px;height:${crop.h * s}px;${style}"><div class="shot-img" style="background-image:url(${shotSrc(name)});background-size:${r._size.width * s}px auto;background-position:${-crop.x * s}px ${-crop.y * s}px"></div>${marksHtml}</div>`;
}
const steps = (list) => `<ol class="steps">${list.map(([n, html]) => `<li>${n === '' ? '<span class="n dot"></span>' : num(n)}<div>${html}</div></li>`).join('')}</ol>`;
const tip = (html) => `<div class="tip">${html}</div>`;
const pages = [];
const page = (tag, title, sub, body, toc) => pages.push({ tag, title, sub, body, toc: toc || title });

page('all', 'คู่มือใช้งาน<br>ระบบรับ-ปิดใบงาน', 'แจ้งงานไฟ รับงาน ปิดงาน และคุยกับทีม ทุกเครื่องเห็นพร้อมกัน', () => `
  <div class="site">เปิดเว็บ: <b>${SITE}</b></div>
  <h3>ใครทำอะไร</h3>
  <div class="clr">${[['Counter', 'ส่งใบงาน ตามงาน แก้ไข ยกเลิก'], ['Electrical (ช่าง)', 'รับใบงาน แล้วปิดงานเมื่อทำเสร็จ'], ['ผู้เยี่ยมชม', 'ดูใบงานได้อย่างเดียว']].map(([n, s]) => `<div><b>${n}</b><span>${s}</span></div>`).join('')}</div>
  <h3>ในคู่มือนี้มีอะไร</h3>
  <div class="toc">${[['ทุกคนอ่านก่อน', 2, 6], ['Counter', 7, 9], ['ช่าง Electrical', 10, 12], ['ใช้ได้ทุกคน', 13, 18]].map(([g, a, z]) => `<span class="g">${g}</span>` + pages.slice(a - 1, z).map((p, i) => `<div><i>${a + i}</i>${p.toc}</div>`).join('')).join('')}</div>`);

page('all', 'เข้าสู่ระบบครั้งแรก', 'ทำครั้งเดียว ครั้งต่อไปเปิดเว็บแล้วใช้งานต่อได้เลย', () => `
  ${shotBox('login-role', around('login-role', ['line', 'go'], 14, { l: 22, r: 22 }), 400, [[1, 'line'], [2, 'name', 'tr'], [3, 'role'], [4, 'go']])}
  ${steps([[1, `กด ${b('เข้าสู่ระบบด้วย LINE', 'line')} แล้วกด <b>อนุญาต</b>`], [2, 'ชื่อและรูปจาก LINE ขึ้นให้เอง'], [3, 'เลือกกลุ่มงานของตัวเอง <b>ถ้าเลือกผิด</b> กด “ออก” แล้วเข้าใหม่ได้'], [4, `กด ${b('เข้าสู่ระบบ', 'blue')}`]])}
  <div class="pair">${shotBox('login-again', around('login-again', ['go', 'other'], 10, { t: 100, l: 24, r: 24 }), 200)}<div class="side"><b class="h">ถ้าเคยกด “ออก” จะเจอหน้านี้</b>เป็นชื่อเรา กด ${b('เข้าสู่ระบบ', 'blue')} ได้เลย<br>เลือกกลุ่มผิด กด <b>เปลี่ยนกลุ่ม</b> ก่อน<br>เป็นชื่อคนอื่น กด ${b('ไม่ใช่ฉัน · เปลี่ยนผู้ใช้')} แล้วเริ่มจากข้อ ${num(1)}</div></div>`, 'เข้าสู่ระบบ');

page('all', 'ติดตั้งและเปิดแจ้งเตือน', 'มีงานใหม่ มือถือจะเตือน แม้ปิดเว็บไปแล้ว', () => `
  <div class="two"><div class="col"><div class="ch">iPhone</div>${steps([[1, 'คัดลอกลิงก์เว็บ ไปเปิดใน <b>Safari</b> (ไม่ใช่ในแอป LINE)'], [2, 'กดปุ่มแชร์ (สี่เหลี่ยมมีลูกศรชี้ขึ้น)'], [3, 'เลื่อนลงมา กด <b>เพิ่มไปยังหน้าจอโฮม</b>'], [4, 'เปิดเว็บจากไอคอนบนหน้าจอ แล้วเข้าสู่ระบบ']])}</div>
  <div class="col"><div class="ch">Android</div>${steps([[1, 'คัดลอกลิงก์เว็บ ไปเปิดใน <b>Chrome</b> (ไม่ใช่ในแอป LINE)'], [2, 'กดเมนู ⋮ มุมขวาบน'], [3, 'กด <b>ติดตั้งแอป</b> หรือ <b>เพิ่มลงในหน้าจอหลัก</b>'], [4, 'เปิดเว็บจากไอคอนบนหน้าจอ']])}</div></div>
  <h3>จากนั้นทำเหมือนกันทั้งสองแบบ</h3>
  ${shotBox('settings', around('settings', ['install', 'push', 'save'], 12, { t: 40, l: 24, r: 24 }), 356, [[6, 'push']])}
  ${steps([[5, 'กด <b>ตั้งค่า</b> ที่แถบล่าง แล้วเลื่อนลงไปที่ข้อ 6'], [6, `กด ${b('เปิดการแจ้งเตือนบนเครื่องนี้', 'blue')} แล้วกด <b>อนุญาต</b>`], [7, `ปุ่มจะเปลี่ยนเป็น ${b('ทดสอบแจ้งเตือน')} กดแล้วมีข้อความเด้งขึ้นมา แปลว่าใช้ได้`]])}`, 'ติดตั้ง + แจ้งเตือน');

page('all', 'รู้จักหน้าแรก', 'เปิดมาแล้วเห็นอะไรบ้าง', () => `
  ${shotBox('home', { x: 0, y: 0, w: 390, h: 498 }, 340, [[1, 'live', 'l', { dx: -3 }], [2, 'hall', 'b'], [3, 'left', 'l'], [4, 'reset', 'r'], [5, 'push', 'l']], 'border-radius:16px')}
  ${shotBox('home', around('home', ['bar'], 2, { full: true, b: 6 }), 340, [])}
  ${steps([[1, '<b>ออนไลน์</b> = เน็ตปกติ ถ้าขึ้น “ออฟไลน์ (รอสัญญาณ)” แปลว่าเน็ตหลุด'], [2, `${b('ฮอลล์ 3D')} ดูผังฮอลล์ว่างานอยู่บูธไหน (หน้า 15)`], [3, 'ตัวเลขใหญ่ = ใบงานที่ยังไม่เสร็จ'], [4, `${b('รีเซ็ตนับ 1', 'red')} <b>ล้างใบงาน แชท และผังฮอลล์ทั้งหมด</b> สำหรับหัวหน้าตอนจบงาน คนอื่นห้ามกด (ปุ่มนี้มีเฉพาะ Counter)`], [5, `ป้ายเปิดแจ้งเตือน กด ${b('เปิด', 'blue')} ได้จากตรงนี้`], ['', '<b>แถบล่าง:</b> ใบงาน • สรุป • ส่งใบงาน (เฉพาะ Counter) • แชท • ตั้งค่า']])}`);

page('all', 'อ่านใบงาน 1 ใบ', 'ทุกใบหน้าตาเหมือนกัน ดูตามเลขนี้', () => `
  ${shotBox('card', around('card', ['card'], 6), 388, [[1, 'type', 'r', { dx: 3 }], [2, 'booth', 'l'], [3, 'status', 'l', { dx: -3 }], [4, 'what', 'r'], [5, 'draw', 'l'], [6, 'note', 'l'], [7, 'edit+cancel', 'l'], [8, 'line', 'l']])}
  ${steps([[1, 'ประเภทงาน (สีไหนคืออะไร ดูหน้า 6)'], [2, 'เลขบูธ กดที่เลขเพื่อดูประวัติของบูธนั้น'], [3, 'สถานะ และเวลาที่ผ่านไป (งานนัดหมายนับจากเวลานัด)'], [4, 'ต้องทำอะไร ตรงไหน'], [5, 'แบบติดตั้งของบูธ (มีเฉพาะบูธที่ใส่แบบไว้) กด <b>เปิดดู</b>'], [6, 'คุยหรือส่งรูปเฉพาะเรื่องของใบงานนี้'], [7, 'ปุ่มสั่งงาน: Counter กับช่างเห็นปุ่มต่างกัน'], [8, `${b('แชร์ LINE')} ส่งใบงานนี้เข้าแชท LINE`]])}`);

page('all', 'สีของใบงาน', 'เห็นสีก็รู้ว่างานไปถึงไหน และเป็นงานแบบไหน', () => `
  <h3>สีบอกสถานะ (มุมขวาบนของใบงาน)</h3>
  <div class="clr">${[['#D98200', 'รอรับใบงาน', 'ส่งแล้ว แต่ยังไม่มีช่างรับ'], ['#2563EB', 'กำลังทำ', 'มีช่างรับแล้ว ชื่อช่างอยู่ในใบงาน'], ['#128050', 'งานเสร็จแล้ว', 'ปิดงานแล้ว ดูหมายเหตุและรูปได้'], ['#DC3B1E', 'ล่าช้าเกิน 30 นาที', 'ยังไม่เสร็จและเกิน 30 นาที ให้รีบไปดูก่อน'], ['#7B8597', 'ยกเลิกใบงาน', 'ไม่ต้องทำแล้ว Counter กู้คืนได้']].map(([c, n, s]) => `<div><i style="background:${c}"></i><b>${n}</b><span>${s}</span></div>`).join('')}</div>
  <h3>สีบอกประเภทงาน (ป้ายข้างคำว่า “บูธ”)</h3>
  <div class="clr">${[['#23160C;box-shadow:inset 0 0 0 1.5px #FB923C', 'งานทั่วไป', 'งานปกติ', '#FFC48F'], ['#DC2626', 'งานเร่งด่วน', 'ลูกค้ารออยู่ ทำก่อน', 1], ['#22D3EE', 'งานเพิ่มเติม', 'ขอเพิ่มจากของเดิม เช่น เพิ่มปลั๊ก'], ['#2563EB', 'งานแก้ไข', 'ของเดิมเสียหรือใช้ไม่ได้', 1], ['#FACC15', 'งานนัดหมาย', 'มีวันและเวลานัด ระบบเตือนเมื่อถึงเวลา']].map(([c, n, s, w]) => `<div><b class="pl" style="background:${c};color:${w === 1 ? '#fff' : w || '#141B2A'}">${n}</b><span>${s}</span></div>`).join('')}</div>
  <h3>ตัวอย่าง</h3>
  <div class="pair">${shotBox('card', around('card', ['type', 'status', 'what'], 14, { full: true, b: 4 }), 286, [[1, 'type', 'r', { dx: 2 }], [2, 'status', 'l', { dx: -2 }]])}<div class="side">${steps([[1, 'ป้ายซ้าย = ประเภทงาน'], [2, 'ป้ายขวา = สถานะ สีเหมือนกันได้ แต่คนละความหมาย']])}</div></div>`);

page('counter', 'ส่งใบงานแบบพิมพ์', 'แตะปุ่ม + “ส่งใบงาน” ที่แถบล่าง', () => `
  ${shotBox('new-text', around('new-text', ['text', 'submit'], 14, { l: 26, r: 26, full: false }), 368, [[1, 'text', 'l'], [2, 'cats', 'l'], [3, 'booth', 'l'], [4, 'details', 'l'], [5, 'submit', 'l']])}
  ${steps([[1, `เลือก ${b('แบบพิมพ์')}`], [2, 'เลือกประเภทงาน'], [3, 'ใส่เลขบูธ <b>ตรวจให้ตรงก่อนส่ง</b>'], [4, 'พิมพ์สั้น ๆ ว่าอะไรเสีย และอยู่ตรงไหน เช่น “ไฟเพดานดับทั้งหมด หน้าบูธ”'], [5, `ดูประเภทงานและเลขบูธอีกครั้ง แล้วกด ${b('ส่งใบงานแบบพิมพ์ทันที', 'blue')}`]])}`, 'ส่งใบงานแบบพิมพ์');

page('counter', 'ส่งรูป วางจาก LINE นัดเวลา', 'อีก 3 วิธีที่ช่วยให้ส่งงานเร็วขึ้น', () => `
  <h3>ส่งพร้อมรูป</h3>
  <div class="pair">${shotBox('new-photo', around('new-photo', ['box', 'submit'], 8), 262, [[1, 'cam', 'l', { dx: 4 }], [2, 'submit', 'l', { dx: 6 }]])}<div class="side">เลือก ${b('แบบรูปภาพ')} เลือกประเภทงาน ใส่เลขบูธ แล้ว<br>${num(1)} กด ${b('ถ่ายรูปสด', 'blue')} หรือ ${b('เลือกรูป')} ใส่ได้หลายรูป<br>${num(2)} กดปุ่มส่ง</div></div>
  <h3>ลูกค้าแจ้งมาใน LINE</h3>
  ${shotBox('new-text', around('new-text', ['paste', 'details'], 10, { l: 14, r: 14 }), 380, [[4, 'paste', 'l']])}
  ${steps([[3, 'ใน LINE กดค้างที่ข้อความ แล้วกด <b>คัดลอก</b>'], [4, `กลับมาที่เว็บ กด ${b('วางจาก LINE')} ถ้าเครื่องถาม ให้กด วาง หรือ อนุญาต`], [5, 'ระบบกรอกให้เอง <b>ตรวจเลขบูธก่อน</b> แล้วค่อยกดส่ง']])}
  <h3>ลูกค้านัดเวลา</h3>
  <div class="pair">${shotBox('new-appt', around('new-appt', ['time'], 10), 270, [[6, 'time', 'l', { dx: -3 }]])}<div class="side">เลือก <b>งานนัดหมาย</b> แล้วใส่วันและเวลา ${num(6)} ใกล้ถึงเวลา ระบบจะเตือนที่เครื่องของช่าง</div></div>`, 'ส่งรูป / LINE / นัดเวลา');

page('counter', 'แก้ไข ตามงาน ยกเลิก', 'ปุ่มอยู่ด้านล่างของใบงานแต่ละใบ', () => `
  ${shotBox('card', around('card', ['edit', 'follow', 'cancel', 'line'], 14, { l: 24, r: 24 }), 420, [[1, 'edit', 't'], [2, 'follow', 't'], [3, 'cancel', 't']])}
  ${steps([[1, `${b('แก้ไข')} แก้เลขบูธ ประเภท หรือรายละเอียด แล้วกด ${b('บันทึกทันที', 'blue')} พิมพ์ผิดก็แก้ใบเดิมได้ ไม่ต้องส่งใหม่`], [2, `${b('ตามงาน')} งานไม่คืบหน้า กดปุ่มนี้ ถ้าช่างเปิดเว็บอยู่จะมีเสียงเตือนจนกว่าจะกดรับทราบ ถ้าปิดเว็บ มือถือจะเด้งแจ้งเตือน`], [3, `${b('ยกเลิกใบงาน', 'red')} เลือกเหตุผล แล้วกด ${b('ยืนยันยกเลิกทันที', 'red')}`]])}
  <h3>ยกเลิกผิดใบ</h3>
  ${shotBox('cancelled', around('cancelled', ['card'], 6), 330, [[4, 'back', 'l']])}
  ${steps([[4, `กดปุ่มกรอง “งานทั้งหมด” แล้วพิมพ์เลขบูธในช่องค้นหา เจอใบเดิมแล้วกด ${b('กู้คืนใบงาน')}`]])}`);

page('elec', 'รับใบงาน', 'งานใหม่เป็นสีส้ม “รอรับใบงาน”', () => `
  ${shotBox('e-wait', around('e-wait', ['card'], 6), 352, [[1, 'what', 'l'], [2, 'accept', 'l']])}
  ${steps([[1, 'อ่านเลขบูธและรายละเอียดก่อน'], [2, `กด ${b('รับใบงาน', 'blue')} หรือปัดใบงานไปทางขวา`], ['', 'ใบงานเปลี่ยนเป็นสีน้ำเงิน “กำลังทำ” และขึ้นชื่อเรา เพื่อนจะได้ไม่รับซ้ำ']])}
  <div class="pair">${shotBox('alert-follow', around('alert-follow', ['box'], 4), 236, [[3, 'ok', 'l', { dx: 4 }]])}<div class="side"><b class="h">ถ้ามีหน้าต่างเด้งพร้อมเสียง</b>แปลว่ามีคนตามงาน ถึงเวลานัด หรืองานช้าเกิน 30 นาที<br>กด ${num(3)} ${b('รับทราบและหยุดเสียงเตือน', 'blue')} เสียงจะหยุด แล้วรีบไปดูงาน (มีหลายเรื่อง กดทีละเรื่อง)</div></div>`);

page('elec', 'ปิดงานเมื่อทำเสร็จ', 'กดปุ่มเขียว “ปิดงาน” ที่ใบงาน', () => `
  <div class="pair" style="gap:24px">${shotBox('close-photo', { x: 0, y: 32, w: 390, h: 978 }, 252, [[1, 'quick', 'r'], [2, 'row', 'r', { pad: 1 }], [3, 'brk', 'r', { pad: 1 }], [4, 'none', 'r'], [5, 'pics', 'r', { pad: 1 }], [6, 'ok', 'r']])}<div class="side">${steps([[1, 'เลือกข้อความสำเร็จรูป หรือพิมพ์หมายเหตุเอง'], [2, '<b>ของที่ใช้จริง</b><br>แตะชื่อของเพื่อเพิ่ม<br>แล้วกด + หรือ −<br>ให้ตรงจำนวน'], [3, '<b>เบรกเกอร์</b><br>แตะขนาด เช่น Ⓑ 60/T<br>แล้วเลือก <b>Power</b><br><b>Lighting</b> หรือ <b>NCC</b>']])}
    ${shotBox('close-ask', { x: 28, y: 350, w: 334, h: 218 }, 212, [[3, 'ask', 'r', { pad: 1, dx: -1 }]], 'margin:2px 0 12px')}
    ${steps([[4, 'ไม่ได้ใช้ของเลย<br>ติ๊ก “ไม่ได้ใช้ของ”'], [5, `กด ${b('ถ่ายรูปหน้างาน', 'green')} หรือ ${b('เลือกรูปจากเครื่อง')}<br>ใส่ได้หลายรูป`], [6, `กด ${b('ยืนยันปิดงานทันที', 'green')}`]])}</div></div>
  ${tip('ปิดงานแล้ว ใบงานเป็นสีเขียว “งานเสร็จแล้ว” Counter เห็นหมายเหตุ<br>ของที่ใช้ และรูปทันที')}`, 'ปิดงาน');

page('elec', 'คุยในใบงาน และดูแบบติดตั้ง', 'เรื่องของบูธไหน คุยในใบงานของบูธนั้น', () => `
  ${shotBox('e-doing', around('e-doing', ['draw', 'close'], 12, { l: 26, r: 24 }), 400, [[1, 'note', 'l'], [2, 'draw', 'l']])}
  ${steps([[1, 'พิมพ์ข้อความในช่องแชทของใบงาน หรือกดรูปกล้องเพื่อถ่ายรูปหน้างานส่ง ปัดใบงานไปทางซ้ายก็เริ่มพิมพ์ได้'], [2, `ถ้ามีแถบ <b>มีแบบติดตั้ง</b> กด <b>เปิดดู</b>`]])}
  <div class="pair" style="margin-top:12px">${shotBox('drawing', { x: 0, y: 0, w: 390, h: 590 }, 218, [[3, 'plus', 't', { dy: 2 }], [4, 'save', 'l']])}<div class="side" style="padding-top:8px"><b class="h">ในหน้าแบบติดตั้ง</b>${steps([[3, 'กด + เพื่อขยาย กด − เพื่อย่อ'], [4, `กด ${b('บันทึกรูป')} เก็บไว้ในเครื่อง เผื่อเน็ตหน้างานไม่ดี`], ['', 'บูธที่ไม่มีแถบนี้ คือยังไม่มีแบบในระบบ ให้ถามหัวหน้า']])}</div></div>`, 'แชทในใบงาน + แบบ');

page('all', 'แชททีม และใครอ่านแล้ว', 'แตะ “แชท” ที่แถบล่าง คุยได้ทั้ง Counter และช่าง', () => `
  ${shotBox('chat', around('chat', ['widget'], 0, { full: true }), 296, [[1, 'sticker', 'b'], [2, 'cam+pic', 'b', { dx: 2 }], [3, 'send', 'b'], [4, 'read', 'tr', { dy: 4, dx: -4 }], [5, 'min', 'b']])}
  ${steps([[1, 'ส่งสติกเกอร์'], [2, 'รูปกล้อง = ถ่ายรูปสด ข้าง ๆ กัน = เลือกรูปจากเครื่อง'], [3, 'พิมพ์แล้วกดลูกศรเพื่อส่ง'], [4, 'บอกว่าใครอ่านแล้ว <b>แตะที่บรรทัดนี้</b> เพื่อดูรายชื่อ'], [5, 'กด <b>ย่อ</b> เพื่อปิดแชท']])}
  ${shotBox('readers', { ...around('readers', ['title', 'body'], 8, { full: true, b: 2 }) }, 300)}`, 'แชททีม');

page('all', 'ค้นหางาน และประวัติบูธ', 'งานเยอะ ไม่ต้องเลื่อนหาทีละใบ', () => `
  ${shotBox('search', around('search', ['search', 'title'], 10, { full: true, b: 10 }), 372, [[1, 'search', 'tl', { dx: 8 }], [2, 'chips', 'bl', { dx: 14, noBox: true }]])}
  ${steps([[1, 'พิมพ์เลขบูธ ชื่อคน หรือรายละเอียด (ค้นในปุ่มกรองที่เลือกอยู่)'], [2, 'กดปุ่มกรอง เช่น “รอรับใบงาน” ปัดแถบไปทางซ้ายมีปุ่มอื่นอีก หาไม่เจอให้กด “งานทั้งหมด”']])}
  <h3>บูธนี้เคยทำอะไรไปแล้ว</h3>
  ${shotBox('history', around('history', ['all', 'list', 'line'], 12, { full: true, t: 12 }), 316, [[3, 'all', 'r', { dx: 4 }], [4, 'line', 'l']])}
  ${steps([[3, 'กดเลขบูธตัวใหญ่ในใบงาน เลือก <b>เพิ่ม / เก็บ</b> (เฉพาะของที่เพิ่มหรือเก็บออก) หรือ <b>ทุกงาน</b>'], [4, 'คัดลอกประวัติไปวางใน LINE ได้']])}`, 'ค้นหา + ประวัติบูธ');

page('all', 'ฮอลล์ 3D', 'กดปุ่ม “ฮอลล์ 3D” ที่หน้าแรก', () => `
  <div class="pair" style="justify-content:center;gap:26px">${shotBox('hall', { x: 0, y: 0, w: 390, h: 844 }, 216, [[1, 'files', 'r', { dx: 6, noBox: true }], [2, 'filters', 'l'], [3, 'job', 'l'], [6, 'back', 'l']])}${shotBox('hall-job', { x: 0, y: 0, w: 390, h: 844 }, 216, [[4, 'open', 'l'], [5, 'all', 'l']])}</div>
  ${steps([['', 'ป้ายสีบนผัง = บูธที่มีงานยังไม่ปิด นิ้วเดียว = หมุน สองนิ้ว = เลื่อนและขยาย'], [1, 'ดูรายชื่อบูธที่มีแบบติดตั้ง'], [2, 'เลือกดูเฉพาะงาน เช่น รอรับ กำลังทำ ล่าช้า'], [3, 'กดใบงาน กล้องจะพาไปที่บูธนั้น'], [4, `กด ${b('เปิดใบงาน', 'blue')} เพื่อไปที่ใบงานเต็ม`], [5, `กด ${b('ดูทั้งฮอลล์')} เพื่อกลับไปเห็นทั้งผัง`], [6, 'กดลูกศร เพื่อกลับหน้างาน']])}`);

page('all', 'สรุปงาน ส่งเข้า LINE', 'แตะ “สรุป” ที่แถบล่าง', () => `
  ${shotBox('summary', { x: 0, y: 84, w: 390, h: 760 }, 290, [[1, 'filter', 'l'], [2, 'line', 'l'], [3, 'pdf', 'l'], [4, 'csv', 'r'], [5, 'hist', 'b', { dy: -5 }]])}
  ${steps([[1, 'เลือกดูเฉพาะบางสถานะได้'], [2, `${b('คัดลอกสรุปละเอียดส่ง LINE', 'line')} แล้วไปวางในกลุ่ม LINE`], [3, 'บันทึกเป็น PDF หรือพิมพ์รายงาน'], [4, 'ดาวน์โหลดไปเปิดใน Excel'], [5, 'ดูประวัติของแต่ละบูธ']])}`, 'สรุปงาน');

page('pc', 'ใช้บนคอมพิวเตอร์', 'เปิดเว็บเดียวกัน หน้าตาและปุ่มเหมือนบนมือถือ', () => `
  ${shotBox('desk', { x: 0, y: 0, w: 1440, h: 900 }, 492, [[1, 'send', 'l'], [2, 'chat', 'tr']])}
  <div class="two"><div class="col"><div class="ch">ด้านบน</div>งานที่เหลือวันนี้ ช่องค้นหา และปุ่มกรองครบทุกปุ่ม</div><div class="col"><div class="ch">ตรงกลาง</div>ใบงานเรียง 2–3 คอลัมน์ ปุ่มในใบงานเหมือนบนมือถือ</div><div class="col"><div class="ch">ด้านซ้าย (Counter)</div>แบบฟอร์มส่งใบงาน เลื่อนดูใบงานอยู่ก็ยังส่งงานได้</div><div class="col"><div class="ch">เมนูล่าง</div>ใบงาน สรุป แชท และตั้งค่า เหมือนบนมือถือ</div></div>
  ${steps([[1, `Counter กรอกแบบฟอร์ม แล้วกด ${b('ส่งใบงานแบบพิมพ์ทันที', 'blue')}`], [2, `กด <b>แชท</b> แชททีมเปิดค้างไว้ด้านขวา กดอีกครั้งเพื่อปิด`], ['', 'รูปที่คัดลอกไว้ วางในช่องแชทได้ด้วย Ctrl + V'], ['', 'ใช้มือถือและคอมพร้อมกันได้ ข้อมูลตรงกันทุกเครื่อง']])}`);

page('all', 'ปัญหาที่เจอบ่อย', 'ลองตามนี้ก่อน ถ้ายังไม่หายให้บอกหัวหน้า', () => `
  <div class="faq">${[['ขึ้น “มีเวอร์ชันใหม่ของแอป”', `กด ${b('โหลดใหม่', 'dark')} ได้เลย ใบงานไม่หาย`], ['ขึ้น “ออฟไลน์ (รอสัญญาณ)”', 'เน็ตหลุด เปิด Wi-Fi หรือเน็ตมือถือ รอให้ขึ้น “ออนไลน์” ก่อนแล้วค่อยส่งงาน'], ['ไม่มีแจ้งเตือน', 'ดูว่าเปิดเว็บจากไอคอนบนหน้าจอโฮม ไม่ใช่ในแอป LINE แล้วทำหน้า 3 อีกครั้ง'], ['ไม่มีเสียง', 'เปิดเสียงมือถือก่อน แล้วไปที่ <b>ตั้งค่า</b> ข้อ 1 ดูว่าเปิดสวิตช์อยู่ แล้วกด <b>ทดสอบ</b>'], ['ไม่มีปุ่ม “ส่งใบงาน” หรือ “รับใบงาน”', `เลือกกลุ่มงานผิด กด ${b('ออก')} แล้วกด “เปลี่ยนกลุ่ม” ที่หน้าเข้าสู่ระบบ`], ['หาใบงานไม่เจอ', 'ล้างช่องค้นหา แล้วกดปุ่มกรอง “งานทั้งหมด”'], ['รูปยังไม่ขึ้นในเครื่องอื่น', 'เครื่องที่ส่งอาจยังอัปโหลดอยู่ เปิดเว็บค้างไว้สักครู่'], ['หน้าเว็บค้างหรือแสดงแปลก ๆ', 'ปิดแล้วเปิดใหม่ ใบงานอยู่ในระบบ ไม่หาย']].map(([q, a]) => `<div class="q">${q}</div><div class="a">${a}</div>`).join('')}</div>
  ${tip(`<b>ห้ามกด “รีเซ็ตนับ 1”</b> ถ้าไม่ใช่หัวหน้า เพราะจะล้างใบงาน แชท ผังฮอลล์ และแบบติดตั้งทั้งหมด`)}
  ${tip('ดูวิดีโอสอน 4 ตอน (ตอนละ 1–2 นาที) ประกอบได้')}`);
const TOTAL = pages.length;

const css = `${fontCss}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Plex',sans-serif;color:${C.ink};-webkit-font-smoothing:antialiased}
.page{width:540px;height:960px;position:relative;overflow:hidden;background:#F3F5F9;display:flex;flex-direction:column;page-break-after:always}
.hd{background:radial-gradient(90% 150% at 0 0,#1D5FE0 0,#123A9C 38%,#0A1330 82%);color:#fff;padding:22px 26px 20px;position:relative}
.hd .top{display:flex;align-items:center;justify-content:space-between;font-size:12.5px;color:rgba(255,255,255,.66);font-weight:500}
.hd .brand{display:flex;align-items:center;gap:8px}
.hd .bolt{width:22px;height:22px;border-radius:7px;background:${C.tint};display:grid;place-items:center}
.hd .tag{font-size:13px;font-weight:600;padding:4px 11px;border-radius:999px}

.hd h1{font-size:32px;line-height:1.22;font-weight:700;margin-top:12px;letter-spacing:-.2px}
.hd p{font-size:15px;line-height:1.45;color:rgba(255,255,255,.78);margin-top:5px}
.cover .hd{padding-bottom:22px}.cover .hd h1{font-size:40px;margin-top:14px}
.bd{flex:1;padding:16px 26px 0;display:flex;flex-direction:column;align-items:center;gap:12px}
.bd{min-height:0}.bd>*{width:100%;flex-shrink:0}
.ft{height:40px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:0 26px;font-size:12px;color:#8A94A6;font-weight:500}
.shot{position:relative;border-radius:16px;overflow:visible;flex:none;align-self:center}
.shot-img{position:absolute;inset:0;border-radius:16px;background-repeat:no-repeat;box-shadow:0 10px 28px -12px rgba(14,21,38,.45),0 0 0 1px rgba(14,21,38,.1)}
.mk-box{position:absolute;border:2.5px solid ${C.mark};border-radius:10px;box-shadow:0 0 0 2px rgba(255,255,255,.85)}
.mk{position:absolute;min-width:30px;height:30px;padding:0 7px;border-radius:999px;background:${C.mark};color:#fff;font-weight:700;font-size:16px;display:flex;align-items:center;justify-content:center;border:2.5px solid #fff;box-shadow:0 3px 8px rgba(0,0,0,.3);white-space:nowrap}
.mk:empty{min-width:18px;width:18px;height:18px;padding:0}
.steps{list-style:none;display:flex;flex-direction:column;gap:7px}
.steps li{display:flex;gap:10px;align-items:flex-start;font-size:16.5px;line-height:1.5}
.n{display:inline-flex;align-items:center;justify-content:center;min-width:25px;height:25px;padding:0 5px;border-radius:999px;background:${C.mark};color:#fff;font-weight:700;font-size:14px;flex:none;margin-top:1px;vertical-align:1px}
.n.dot{min-width:10px;width:10px;height:10px;margin:8px 8px 0 7px;background:#AAB3C2}
.btn{display:inline-block;padding:0 8px;border-radius:7px;font-weight:600;font-size:15px;line-height:24px;white-space:nowrap;background:#E7ECF5;color:${C.ink}}
.btn.blue{background:${C.tint};color:#fff}.btn.line{background:#05843a;color:#fff}.btn.green{background:#128050;color:#fff}
.btn.dark{background:${C.ink};color:#fff}.btn.red{background:#fff;color:#DC2626;box-shadow:inset 0 0 0 1.5px #FCA5A5}
.btn.ghost{background:#fff;box-shadow:inset 0 0 0 1.5px #D5DBE6}
.tip{background:#fff;border-radius:14px;padding:11px 14px;font-size:15px;line-height:1.5;box-shadow:inset 0 0 0 1.5px #E1E6EF}
.tip .url{color:${C.tint};font-weight:600;font-size:13.2px;white-space:nowrap;margin-top:6px;background:#EEF3FF;border-radius:8px;padding:5px 8px;letter-spacing:-.1px}
h3{font-size:17px;font-weight:700;margin-top:2px}
.site{background:#fff;border-radius:14px;padding:12px 14px;font-size:16px;box-shadow:inset 0 0 0 1.5px #E1E6EF}.site b{color:${C.tint}}
.legend{display:flex;flex-wrap:wrap;gap:8px}
.legend span{display:inline-flex;align-items:center;gap:7px;background:#fff;border-radius:999px;padding:6px 13px 6px 10px;font-size:15px;font-weight:600;color:var(--c);box-shadow:inset 0 0 0 1.5px #E1E6EF}
.legend span::before{content:'';width:10px;height:10px;border-radius:50%;background:var(--c)}
.toc{display:grid;grid-template-columns:1fr 1fr;gap:4px 12px;font-size:15px;line-height:21px}
.toc div{display:flex;gap:8px;align-items:center}
.toc i{font-style:normal;font-weight:700;width:24px;height:21px;border-radius:7px;background:#E1E8F7;color:#1446B0;display:grid;place-items:center;font-size:13px;flex:none}
.two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.col{background:#fff;border-radius:14px;padding:12px 11px;box-shadow:inset 0 0 0 1.5px #E1E6EF}
.col .ch{font-weight:700;font-size:17px;margin-bottom:7px}
.col .steps li{font-size:14.5px;gap:7px;line-height:1.45}
.col .btn{font-size:13px;line-height:21px;white-space:normal;padding:1px 6px}
.col .n{min-width:22px;height:22px;font-size:12.5px}
.small{font-size:12.5px;color:#5A6578;margin-top:8px;line-height:1.4}
.ico{display:inline-block;padding:0 5px;border-radius:5px;background:#E7ECF5;font-weight:700;color:${C.tint}}
.row{display:flex;gap:16px;align-items:center}
.row .side{flex:1}
.row .steps li{font-size:15.5px}
.faq{display:flex;flex-direction:column}
.faq .q{font-weight:700;font-size:16.5px;margin-top:10px;display:flex;align-items:center;gap:8px}
.faq .q:first-child{margin-top:0}
.faq .q.warn{color:#C2410C}
.faq .a{font-size:15.5px;line-height:1.5;color:#2A3447;margin-top:2px}

.legend.t span{color:#fff;background:var(--c);box-shadow:none;padding:6px 14px}.legend.t span::before{display:none}.legend.t .dk{color:#141B2A}
.pair{display:flex;gap:14px;align-items:flex-start}.pair .side{flex:1;font-size:15px;line-height:1.5}.pair .side b.h{display:block;font-size:16.5px;margin-bottom:3px}
.toc .g{grid-column:1/-1;font-weight:700;font-size:14.5px;color:#5A6578;margin-top:3px;display:block}
.toc a{display:flex;gap:8px;align-items:center;color:inherit;text-decoration:none}
.clr{background:#fff;border-radius:14px;box-shadow:inset 0 0 0 1.5px #E1E6EF;padding:4px 14px}.clr div{display:flex;align-items:center;gap:10px;padding:7px 0;font-size:15px}.clr div+div{border-top:1px solid #EDF0F6}.clr i{width:14px;height:14px;border-radius:50%;flex:none}.clr b{width:138px;flex:none}.clr .pl{width:auto;min-width:104px;text-align:center;border-radius:99px;padding:3px 12px;margin-right:22px}.clr span{color:#3A465C;line-height:1.4}
`;


function pageHtml(p, i) {
  const tag = TAGS[p.tag];
  return `<section class="page${i === 0 ? ' cover' : ''}">
    <div class="hd">
      <div class="top"><span class="brand"><span class="bolt"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></svg></span>คู่มือ ระบบรับ-ปิดใบงาน</span>
      <span class="tag" style="background:${tag[1]};color:${tag[2]}">${tag[0]}</span></div>
      <h1>${p.title}</h1>${p.sub ? `<p>${p.sub}</p>` : ''}
    </div>
    <div class="bd">${p.body()}</div>
    <div class="ft"><span>${i === 0 ? 'เก็บรูปนี้ไว้ดูได้ตลอด' : SITE}</span><span>หน้า ${i + 1}/${TOTAL}</span></div>
  </section>`;
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const only = process.argv[2] ? Number(process.argv[2]) : 0;
  for (let i = 0; i < pages.length; i++) {
    if (only && only !== i + 1) continue;
    await page.setContent(`<!doctype html><html lang="th"><head><meta charset="utf-8"><style>${css}</style></head><body>${pageHtml(pages[i], i)}</body></html>`);
    await page.evaluate(() => document.fonts.ready);
    const over = await page.evaluate(() => {
      const bd = document.querySelector('.bd'); const ft = document.querySelector('.ft');
      const last = [...bd.children].pop();
      return Math.round(last.getBoundingClientRect().bottom - ft.getBoundingClientRect().top);
    });
    const fname = `คู่มือ-${String(i + 1).padStart(2, '0')}.png`;
    await page.screenshot({ path: path.join(OUT, fname) });
    console.log(fname, over > 0 ? `OVERFLOW ${over}px` : `space ${-over}px`);
  }
  if (!only) {
    await page.setContent(`<!doctype html><html lang="th"><head><meta charset="utf-8"><style>${css}@page{size:540px 960px;margin:0}</style></head><body>${pages.map(pageHtml).join('')}</body></html>`);
    await page.evaluate(() => document.fonts.ready);
    await page.pdf({ path: path.join(OUT, 'คู่มือระบบรับ-ปิดใบงาน.pdf'), width: '540px', height: '960px', printBackground: true });
    console.log('pdf done');
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
