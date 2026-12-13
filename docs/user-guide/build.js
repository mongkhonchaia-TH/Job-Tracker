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

const C = { ink: '#0E1526', tint: '#1D5FE0', wait: '#B76E00', done: '#128050', late: '#E2541E', cancel: '#7B8597', line: '#06C755', mark: '#FF2D55' };
const TAGS = {
  all: { text: 'ทุกคน', bg: '#E8ECF4', fg: C.ink },
  counter: { text: 'สำหรับกลุ่ม Counter', bg: '#DCE7FF', fg: '#1446B0' },
  elec: { text: 'สำหรับช่าง Electrical', bg: '#FFE9C7', fg: '#8A4E00' },
  line: { text: 'ใช้คู่กับ LINE', bg: '#D3F5E1', fg: '#05793A' }
};

// a button name as it looks in the app
const b = (t, kind = '') => `<span class="btn ${kind}">${t}</span>`;
const num = (n) => `<span class="n">${n}</span>`;

// screenshot crop with numbered marks. crop in CSS px of the 390-wide phone screen, width = shown width
function shotBox(name, crop, width, marks = [], extraStyle = '') {
  const s = width / crop.w;
  const r = rects[name] || {};
  const marksHtml = marks.map(m => {
    const box = m.box || r[m.key];
    if (!box) throw new Error(`no rect ${name}.${m.key}`);
    const pad = m.pad ?? 4;
    const x = (box.x - crop.x) * s - pad, y = (box.y - crop.y) * s - pad, w = box.w * s + pad * 2, h = box.h * s + pad * 2;
    const side = m.side || 'tl';
    const R = 15;
    let cx, cy;
    if (side === 'tl') { cx = x; cy = y; }
    else if (side === 'tr') { cx = x + w; cy = y; }
    else if (side === 'bl') { cx = x; cy = y + h; }
    else if (side === 'br') { cx = x + w; cy = y + h; }
    else if (side === 'l') { cx = x - R - 2; cy = y + h / 2; }
    else if (side === 'r') { cx = x + w + R + 2; cy = y + h / 2; }
    else if (side === 't') { cx = x + w / 2; cy = y - R - 2; }
    if (m.dx) cx += m.dx; if (m.dy) cy += m.dy;
    const outline = m.noBox ? '' : `<div class="mk-box" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"></div>`;
    return `${outline}<div class="mk" style="left:${cx - R}px;top:${cy - R}px">${m.n}</div>`;
  }).join('');
  const bgW = 390 * s;
  return `<div class="shot" style="width:${width}px;height:${crop.h * s}px;${extraStyle}">
    <div class="shot-img" style="background-image:url(${shotSrc(name)});background-size:${bgW}px auto;background-position:${-crop.x * s}px ${-crop.y * s}px"></div>
    ${marksHtml}</div>`;
}

function steps(list) {
  return `<ol class="steps">${list.map(([n, html]) => `<li>${n === '' ? '<span class="n dot"></span>' : num(n)}<div>${html}</div></li>`).join('')}</ol>`;
}

const pages = [];
const TOTAL = 11;
function page(tag, title, sub, body) { pages.push({ tag, title, sub, body }); }

// 1 ---------------------------------------------------------------- cover
page('all', 'คู่มือใช้งาน<br>ระบบรับ-ปิดใบงาน', 'ส่งใบงาน รับงาน ปิดงาน และคุยกับทีม ได้จากทุกเครื่องพร้อมกัน', `
  <div class="site">เปิดเว็บ: <b>${SITE}</b></div>
  <h3>ใครทำอะไร</h3>
  <div class="roles">
    <div class="role" style="border-color:#BFD2FF"><div class="rt" style="color:#1446B0">กลุ่ม Counter</div><div>ส่งใบงาน แก้ไข ยกเลิก และกดตามงาน</div></div>
    <div class="role" style="border-color:#FFD79A"><div class="rt" style="color:#8A4E00">Electrical (ช่าง)</div><div>รับใบงาน และปิดงานพร้อมรูป</div></div>
    <div class="role"><div class="rt">ผู้เยี่ยมชม</div><div>ดูสถานะอย่างเดียว</div></div>
  </div>
  <h3>สีบนการ์ดใบงาน</h3>
  <div class="legend">
    <span style="--c:${C.wait}">รอรับใบงาน</span><span style="--c:${C.tint}">กำลังทำ</span><span style="--c:${C.done}">งานเสร็จแล้ว</span>
    <span style="--c:${C.late}">ล่าช้าเกิน 30 นาที</span><span style="--c:${C.cancel}">ยกเลิกใบงาน</span>
  </div>
  <h3>ในคู่มือนี้</h3>
  <div class="toc">
    <div><i>2</i>เข้าสู่ระบบ</div><div><i>7</i>ช่าง: ปิดงาน</div>
    <div><i>3</i>ติดตั้งแอป + เปิดแจ้งเตือน</div><div><i>8</i>แชท</div>
    <div><i>4</i>Counter: ส่งใบงาน</div><div><i>9</i>หาใบงาน + สรุป</div>
    <div><i>5</i>Counter: ติดตามใบงาน</div><div><i>10</i>ใช้คู่กับ LINE</div>
    <div><i>6</i>ช่าง: รับงาน + เสียงเตือน</div><div><i>11</i>เจอปัญหา ทำอย่างไร</div>
  </div>
`);

// 2 ---------------------------------------------------------------- login
page('all', 'เข้าสู่ระบบ', 'ทำครั้งแรกครั้งเดียว เครื่องจะจำไว้ให้', `
  ${shotBox('login', { x: 0, y: 236, w: 390, h: 400 }, 430, [
    { key: 'lineBtn', n: 1, side: 'l' }, { key: 'role', n: 2, side: 'l' }, { key: 'go', n: 3, side: 'l' }])}
  ${steps([
    [1, `กด ${b('เข้าสู่ระบบด้วย LINE', 'line')} แล้วกด “อนุญาต” ในแอป LINE ชื่อและรูปจะขึ้นให้เอง`],
    [2, `เลือกกลุ่มงานของตัวเอง: Counter, Electrical หรือ ผู้เยี่ยมชม`],
    [3, `กด ${b('เข้าสู่ระบบ', 'blue')} ครั้งต่อไปกดปุ่มนี้ได้เลย`]
  ])}
  <div class="tip">ใช้เครื่องร่วมกับคนอื่น: ก่อนส่งเครื่องต่อ ให้กด ${b('ออก', 'ghost')} มุมขวาบน แล้วกด “ล้างค่าจำ” ที่หน้าเข้าสู่ระบบ</div>
`);

// 3 ---------------------------------------------------------------- install + push
page('all', 'ติดตั้งแอป + เปิดแจ้งเตือน', 'ทำครั้งเดียวต่อเครื่อง ใบงานใหม่จะเด้งเตือนแม้ปัดแอปออก (สำคัญมากสำหรับช่าง)', `
  <div class="two">
    <div class="col">
      <div class="ch">iPhone</div>
      ${steps([
        [1, `เปิดเว็บด้วย <b>Safari</b>`],
        [2, `กดปุ่มแชร์ <span class="ico">⬆︎</span> แล้วเลือก “เพิ่มไปยังหน้าจอโฮม”`],
        [3, `เปิดแอปจากไอคอน <b>“ใบงาน”</b> แล้วเข้าสู่ระบบ`],
        [4, `แตะ ${b('ตั้งค่า', 'ghost')} ที่แถบล่าง ข้อ 6 กด ${b('เปิดการแจ้งเตือนบนเครื่องนี้', 'blue')} แล้วกด “อนุญาต”`]
      ])}
      <div class="small">ต้องเป็น iOS 16.4 ขึ้นไป และต้องเปิดจากไอคอนบนหน้าจอโฮมเท่านั้น</div>
    </div>
    <div class="col">
      <div class="ch">Android</div>
      ${steps([
        [1, `เปิดเว็บด้วย <b>Chrome</b>`],
        [2, `กดเมนู ⋮ แล้วเลือก “ติดตั้งแอป” หรือ “เพิ่มลงในหน้าจอหลัก”`],
        [3, `เปิดแอปจากไอคอน <b>“ใบงาน”</b> แล้วเข้าสู่ระบบ`],
        [4, `แตะ ${b('ตั้งค่า', 'ghost')} ที่แถบล่าง ข้อ 6 กด ${b('เปิดการแจ้งเตือนบนเครื่องนี้', 'blue')} แล้วกด “อนุญาต”`]
      ])}
    </div>
  </div>
  ${shotBox('a-settings', { x: 20, y: 346, w: 350, h: 244 }, 400, [{ key: 'push', n: 4, side: 'l' }])}
  <div class="tip">เปิดแล้ว กด ${b('ทดสอบแจ้งเตือน', 'ghost')} ในข้อ 6 ได้ ถ้าเด้งขึ้นมาแปลว่าใช้ได้</div>
`);

// 4 ---------------------------------------------------------------- send job
page('counter', 'ส่งใบงาน', 'แตะปุ่ม + “ส่งใบงาน” ที่แถบล่าง', `
  ${shotBox('c-new-text', { x: 12, y: 74, w: 366, h: 460 }, 400, [
    { key: 'mode', n: 1, side: 'l', box: { x: 32, y: 84, w: 159, h: 44 } }, { key: 'cats', n: 2, side: 'l' },
    { key: 'booth', n: 3, side: 'l' }, { key: 'details', n: 4, side: 'l' }, { key: 'paste', n: 5, side: 'tl' }, { key: 'submit', n: 6, side: 'l' }])}
  ${steps([
    [1, `เลือก ${b('แบบพิมพ์', 'ghost')} หรือ ${b('แบบรูปภาพ', 'ghost')} (แบบรูปภาพ: กด “ถ่ายรูปสด” หรือ “เลือกรูป”)`],
    [2, `เลือกประเภทงาน ถ้าเป็น <b>งานนัดหมาย</b> ต้องใส่เวลานัดด้วย`],
    [3, `ใส่เลขบูธ`],
    [4, `พิมพ์รายละเอียดงาน หรือ ${num(5)} กด ${b('วางจาก LINE', 'line')} ให้ระบบกรอกให้ (หน้า 10)`],
    [6, `กด ${b('ส่งใบงาน…ทันที', 'blue')} ช่างทุกคนเห็นทันทีและได้รับแจ้งเตือน`]
  ])}
`);

// 5 ---------------------------------------------------------------- follow a job
page('counter', 'ติดตามใบงาน', 'ปุ่มบนการ์ดใบงานที่ยังไม่เสร็จ', `
  ${shotBox('c-card-open', { x: 12, y: 163, w: 366, h: 338 }, 420, [
    { key: 'status', n: 1, side: 'r' }, { key: 'chat', n: 2, side: 'tl' }, { key: 'edit', n: 3, side: 'tl' },
    { key: 'follow', n: 4, side: 'tl' }, { key: 'cancel', n: 5, side: 'tl' }, { key: 'line', n: 6, side: 'tl' }])}
  ${steps([
    [1, `สถานะงาน: รอรับใบงาน → กำลังทำ (ช่างกดรับ) → งานเสร็จแล้ว`],
    [2, `แชทในใบงานนี้: พิมพ์หรือส่งรูป คุยเฉพาะเรื่องงานนี้`],
    [3, `${b('แก้ไข', 'ghost')} บูธ ประเภท เวลานัด รายละเอียด หรือรูป`],
    [4, `${b('ตามงาน', 'dark')} เด้งเตือนช่างทันที มีเสียงจนกว่าช่างกดรับทราบ`],
    [5, `${b('ยกเลิกใบงาน', 'red')} เลือกเหตุผล แล้วกด “ยืนยันยกเลิกทันที” (ยกเลิกผิด กด “กู้คืนใบงาน” ได้)`],
    [6, `${b('แชร์ LINE', 'line')} ส่งใบงานพร้อมรูปเข้ากลุ่ม LINE`]
  ])}
`);

// 6 ---------------------------------------------------------------- accept + alerts
page('elec', 'รับงาน + เสียงเตือน', 'ใบงานใหม่จะเด้งเตือน แล้วขึ้นเป็นการ์ด “รอรับใบงาน”', `
  ${shotBox('e-card-wait', { x: 12, y: 137, w: 366, h: 390 }, 360, [
    { key: 'sched', n: 2, side: 'r', box: { x: 100, y: 204, w: 181, h: 73 } }, { key: 'accept', n: 1, side: 'tl' }])}
  ${steps([
    [1, `กด ${b('✓ รับใบงาน', 'blue')} หรือปัดการ์ดไปทางขวา ชื่อเราจะขึ้นเป็นผู้รับงาน Counter เห็นทันที`],
    [2, `งานนัดหมาย: ดูวันเวลานัดบนการ์ด ถึงเวลาระบบจะเตือนเอง`]
  ])}
  <div class="row">
    ${shotBox('e-alert-follow', { x: 25, y: 237, w: 340, h: 190 }, 250, [{ key: 'alertBtn', n: 3, side: 'tl', pad: 0 }])}
    <div class="side">
      ${steps([[3, `เตือนค้างพร้อมเสียง เมื่อ: Counter กดตามงาน, ถึงเวลานัด หรืองานเกิน 30 นาที กด <b>“รับทราบและหยุดเสียงเตือน”</b> แล้วรีบไปดูงาน`]])}
    </div>
  </div>
`);

// 7 ---------------------------------------------------------------- close job
page('elec', 'ปิดงาน', 'ทำเสร็จแล้ว กด “ปิดงาน” บนการ์ดใบงาน', `
  ${shotBox('e-close', { x: 8, y: 212, w: 374, h: 452 }, 410, [
    { key: 'quick', n: 1, side: 'tl', box: { x: 20, y: 290, w: 268, h: 44 } }, { key: 'note', n: 2, side: 'l' },
    { key: 'cam', n: 3, side: 'tl', box: { x: 33, y: 463, w: 222, h: 44 } }, { key: 'confirm', n: 4, side: 'tl' }])}
  ${steps([
    [1, `กดหมายเหตุสำเร็จรูป เช่น “ติดตั้งและทดสอบไฟปกติ”`],
    [2, `หรือพิมพ์หมายเหตุเอง`],
    [3, `${b('ถ่ายรูปหน้างาน', 'green')} หรือ ${b('เลือกรูปจากเครื่อง', 'ghost')} แนบได้หลายรูป`],
    [4, `กด ${b('ยืนยันปิดงานทันที', 'green')} การ์ดเป็นสีเขียว “งานเสร็จแล้ว” และทุกคนในทีมได้รับแจ้ง`]
  ])}
`);

// 8 ---------------------------------------------------------------- chat
page('all', 'แชท', 'แชททีม = คุยกันทุกคน / แชทในใบงาน = คุยเฉพาะงานนั้น', `
  ${shotBox('c-teamchat', { x: 10, y: 202, w: 370, h: 394 }, 420, [
    { key: 'shrink', n: 1, side: 'tl' }, { key: 'sticker', n: 2, side: 't', noBox: true, dy: 8 },
    { key: 'cam', n: 3, side: 't', noBox: true, dy: 8 }, { key: 'pic', n: 4, side: 't', noBox: true, dy: 8 }, { key: 'input', n: 5, side: 't', noBox: true, dy: 8 }, { key: 'send', n: 6, side: 't', noBox: true, dy: 8 },
    { key: 'box', n: 7, side: 'tl', box: { x: 20, y: 314, w: 340, h: 146 }, pad: 2 }])}
  ${steps([
    [1, `เปิดแชททีมจากปุ่ม ${b('แชท', 'ghost')} ที่แถบล่าง กด “ย่อ” เพื่อปิด`],
    [2, `ส่งสติ๊กเกอร์ &nbsp;${num(3)} ถ่ายรูป &nbsp;${num(4)} เลือกรูป &nbsp;${num(5)} พิมพ์ &nbsp;${num(6)} ส่ง`],
    [7, `ผู้ช่วยเตือนงานช้า: บอกในแชทเมื่องานเกิน 30 นาที กด “ดูงาน” เพื่อไปที่การ์ด`],
    ['', `แชทในใบงาน: พิมพ์ที่ช่องบนการ์ด หรือปัดการ์ดไปทางซ้าย`],
    ['', `แตะชื่อคนที่ “ออนไลน์” บนหัวเว็บ เพื่อแท็กชื่อในแชท หรือดูใบงานของคนนั้น`]
  ])}
`);

// 9 ---------------------------------------------------------------- find + summary
page('all', 'หาใบงาน + สรุป', 'กรอง ค้นหา ดูประวัติบูธ และส่งรายงาน', `
  ${shotBox('c-filters', { x: 12, y: 62, w: 366, h: 242 }, 420, [
    { key: 'chips', n: 1, side: 'tl' }, { key: 'search', n: 2, side: 'tl' },
    { key: 'booth', n: 3, side: 'tl', box: { x: 32, y: 255, w: 58, h: 49 } }])}
  ${steps([
    [1, `แตะหมวดเพื่อกรอง เช่น “รอรับใบงาน” หรือ “ล่าช้าเกิน 30 นาที” (เลื่อนแถบไปทางซ้ายได้)`],
    [2, `ค้นหาด้วยเลขใบงาน เลขบูธ รายละเอียด หรือชื่อคน`],
    [3, `แตะกล่องเลขบูธบนการ์ด ดูประวัติบูธ: ของที่เพิ่มหรือเก็บ และทุกงานของบูธนั้น`]
  ])}
  ${shotBox('c-summary-bottom', { x: 16, y: 552, w: 358, h: 102 }, 420, [
    { key: 'line', n: 4, side: 'tl' }, { key: 'pdf', n: 5, side: 'tr' }, { key: 'csv', n: 6, side: 'bl' }])}
  ${steps([
    [4, `ที่ ${b('สรุป', 'ghost')} (แถบล่าง): ${b('คัดลอกสรุปละเอียดส่ง LINE', 'line')} แล้วไปวางในกลุ่ม`],
    [5, `บันทึก PDF / พิมพ์รายงาน &nbsp;${num(6)} ดาวน์โหลดไฟล์ Excel`]
  ])}
`);

// 10 --------------------------------------------------------------- LINE
page('line', 'ใช้คู่กับ LINE', 'ไม่ต้องพิมพ์ซ้ำ ไม่ต้องย้ายรูปเอง', `
  <h3>รับงานจาก LINE มาเป็นใบงาน (Counter)</h3>
  ${shotBox('c-new-text', { x: 20, y: 348, w: 350, h: 114 }, 420, [{ key: 'paste', n: 2, side: 'tl' }])}
  ${steps([
    [1, `ใน LINE กดค้างที่ข้อความลูกค้า แล้วเลือก “คัดลอก”`],
    [2, `มาที่ ${b('ส่งใบงาน', 'ghost')} กด ${b('วางจาก LINE', 'line')} ระบบกรอกเลขบูธ ประเภท เวลานัดให้`],
    [3, `ตรวจให้ถูก แล้วกดส่งใบงาน`]
  ])}
  <h3>ส่งงานกลับเข้า LINE</h3>
  ${shotBox('e-card-done', { x: 12, y: 503, w: 366, h: 66 }, 420, [{ key: 'line', n: 4, side: 'tl' }])}
  ${steps([
    [4, `กด ${b('แชร์ LINE', 'line')} บนการ์ด แล้วเลือกกลุ่มใน LINE งานที่ปิดแล้วจะส่งเป็นรูปใบงานพร้อมรูปปิดงาน`]
  ])}
  <div class="tip">กดลิงก์เว็บในแชท LINE แล้วเว็บเปิดอยู่ในหน้าเว็บของ LINE: ใช้ดูได้ แต่ติดตั้งแอปและเปิดแจ้งเตือนจากตรงนั้นไม่ได้ ให้เปิดแอป “ใบงาน” จากหน้าจอแทน หรือใช้ลิงก์นี้ ซึ่ง LINE จะเปิดใน Safari/Chrome ให้เลย
    <div class="url">${SITE}/?openExternalBrowser=1</div></div>
`);

// 11 --------------------------------------------------------------- problems
page('all', 'เจอปัญหา ทำอย่างไร', '', `
  ${shotBox('c-home', { x: 12, y: 7, w: 240, h: 35 }, 300, [{ key: 'live', n: 1, side: 'r', pad: 3 }], 'margin:2px 0 6px')}
  <div class="faq">
    <div class="q">${num(1)} ป้ายข้างชื่อระบบไม่ใช่ “ออนไลน์”</div>
    <div class="a">ขึ้น “ออฟไลน์ (รอสัญญาณ)” แปลว่าเน็ตหลุด แตะป้ายเพื่อเชื่อมต่อใหม่ พอเน็ตกลับมา ระบบดึงใบงานและแชทล่าสุดให้เอง</div>
    <div class="q">ไม่เด้งเตือน</div>
    <div class="a">ดูหน้า 3 อีกครั้ง: เปิดแจ้งเตือนในข้อ 6 หรือยัง iPhone ต้องเปิดจากไอคอน “ใบงาน” บนหน้าจอโฮม แล้วลองกด “ทดสอบแจ้งเตือน”</div>
    <div class="q">ไม่มีเสียง หรืออยากให้อ่านออกเสียง</div>
    <div class="a">${b('ตั้งค่า', 'ghost')} ข้อ 1–3: เปิดหรือปิดเสียง เลือกเสียง และเปิดอ่านออกเสียงภาษาไทย</div>
    <div class="q">เข้าผิดกลุ่มงาน</div>
    <div class="a">กด ${b('ออก', 'ghost')} มุมขวาบน เลือกกลุ่มงานใหม่ แล้วกดเข้าสู่ระบบ</div>
    <div class="q">เว็บเพิ่งอัปเดต แต่เครื่องยังเหมือนเดิม</div>
    <div class="a">รีเฟรชหน้าเว็บ 1 ครั้ง ถ้าใช้แบบแอป ให้ปิดแอปแล้วเปิดใหม่</div>
    <div class="q">ใบงานขึ้นแล้ว แต่รูปยังไม่ขึ้น</div>
    <div class="a">ใบงานถึงทุกเครื่องก่อน รูปจะตามมาเมื่อเครื่องผู้ส่งอัปโหลดเสร็จ (เน็ตช้าจะรอนานขึ้น) ผู้ส่งอย่าเพิ่งปิดแอปทันที</div>
    <div class="q">ส่งใบงานซ้ำ</div>
    <div class="a">กด ${b('ยกเลิกใบงาน', 'red')} ที่ใบที่เกิน แล้วเลือกเหตุผล “ส่งใบงานซ้ำ”</div>
    <div class="q warn">ปุ่ม “รีเซ็ตนับ 1” (เห็นเฉพาะ Counter)</div>
    <div class="a">ใช้ล้างใบงานและแชททั้งหมดตอนจบงาน ต้องมีรหัสรีเซ็ต ถ้าไม่ได้รับมอบหมาย อย่ากด</div>
  </div>
`);

if (pages.length !== TOTAL) throw new Error('pages ' + pages.length);

const css = `${fontCss}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Plex',sans-serif;color:${C.ink};-webkit-font-smoothing:antialiased}
.page{width:540px;height:960px;position:relative;overflow:hidden;background:#F3F5F9;display:flex;flex-direction:column;page-break-after:always}
.hd{background:radial-gradient(120% 140% at 100% 0,#1D3F99 0,#0E1526 55%);color:#fff;padding:22px 26px 20px;position:relative}
.hd .top{display:flex;align-items:center;justify-content:space-between;font-size:12.5px;color:rgba(255,255,255,.66);font-weight:500}
.hd .brand{display:flex;align-items:center;gap:8px}
.hd .bolt{width:22px;height:22px;border-radius:7px;background:${C.tint};display:grid;place-items:center}
.hd .tag{font-size:13px;font-weight:600;padding:4px 11px;border-radius:999px}
.hd h1{font-size:31px;line-height:1.22;font-weight:700;margin-top:12px;letter-spacing:-.2px}
.hd p{font-size:15px;line-height:1.45;color:rgba(255,255,255,.78);margin-top:5px}
.cover .hd{padding-bottom:30px}.cover .hd h1{font-size:40px;margin-top:22px}
.bd{flex:1;padding:16px 26px 0;display:flex;flex-direction:column;align-items:center;gap:12px}
.bd>*{width:100%}
.ft{height:40px;display:flex;align-items:center;justify-content:space-between;padding:0 26px;font-size:12px;color:#8A94A6;font-weight:500}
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
.roles{display:flex;flex-direction:column;gap:8px}
.role{background:#fff;border-radius:14px;padding:11px 14px;font-size:16px;line-height:1.4;border:1.5px solid #E1E6EF;display:flex;gap:10px;align-items:baseline}
.role .rt{font-weight:700;min-width:142px}
.legend{display:flex;flex-wrap:wrap;gap:8px}
.legend span{display:inline-flex;align-items:center;gap:7px;background:#fff;border-radius:999px;padding:6px 13px 6px 10px;font-size:15px;font-weight:600;color:var(--c);box-shadow:inset 0 0 0 1.5px #E1E6EF}
.legend span::before{content:'';width:10px;height:10px;border-radius:50%;background:var(--c)}
.toc{display:grid;grid-template-columns:1fr 1fr;gap:7px 12px;font-size:15.5px}
.toc div{display:flex;gap:8px;align-items:center}
.toc i{font-style:normal;font-weight:700;width:24px;height:24px;border-radius:7px;background:#E1E8F7;color:#1446B0;display:grid;place-items:center;font-size:13px;flex:none}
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
`;

function pageHtml(p, i) {
  const tag = TAGS[p.tag];
  return `<section class="page${i === 0 ? ' cover' : ''}">
    <div class="hd">
      <div class="top"><span class="brand"><span class="bolt"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></svg></span>คู่มือ ระบบรับ-ปิดใบงาน</span>
      <span class="tag" style="background:${tag.bg};color:${tag.fg}">${tag.text}</span></div>
      <h1>${p.title}</h1>${p.sub ? `<p>${p.sub}</p>` : ''}
    </div>
    <div class="bd">${p.body}</div>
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
