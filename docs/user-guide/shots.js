// Screenshots for the staff guide. Uses the tests' in-memory Supabase only (never the real project).
// Output: shots/<name>.png (iPhone 13 viewport, 390x844 CSS px at 2x) + shots/rects.json (named boxes per shot, CSS px).
const ROOT = require('path').resolve(__dirname, '../..');
const S = ROOT + '/.claude/skills/job-tracker-web/scripts/';
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createMock } = require(S + 'mock');

const indexPath = ROOT + '/index.html';
const OUT = path.join(__dirname, 'shots');
fs.mkdirSync(OUT, { recursive: true });
const rects = {};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const TZ = 'Asia/Bangkok';
const hhmm = (t) => new Date(t).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
const ymd = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: TZ });

function avatar(letter, bg) {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' fill='${bg}'/><text x='50' y='67' font-size='50' font-weight='700' text-anchor='middle' fill='#fff' font-family='Loma, sans-serif'>${letter}</text></svg>`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}
const AV = { nun: avatar('น', '#E0569B'), ton: avatar('ต', '#2F6FE4'), boy: avatar('บ', '#16A34A') };

(async () => {
  const browser = await chromium.launch();

  // sample site photos (drawn, not real)
  const pic = await browser.newPage({ viewport: { width: 800, height: 600 } });
  async function photo(kind) {
    const scenes = {
      spot: `<div style="position:absolute;inset:0;background:linear-gradient(#2b2f38,#151821)"></div>
        <div style="position:absolute;left:0;right:0;top:40px;height:26px;background:#3b414d"></div>
        ${[120, 300, 480, 660].map((x, i) => `<div style="position:absolute;left:${x}px;top:66px;width:40px;height:44px;border-radius:8px;background:#9aa3b2"></div>
        <div style="position:absolute;left:${x - 70}px;top:100px;width:180px;height:420px;background:radial-gradient(ellipse at 50% 0,rgba(255,236,170,${i === 1 || i === 2 ? .15 : .55}),rgba(255,236,170,0) 70%)"></div>`).join('')}
        <div style="position:absolute;left:0;right:0;bottom:0;height:120px;background:#2a2320"></div>`,
      plug: `<div style="position:absolute;inset:0;background:linear-gradient(#e9e4dc,#cfc8bd)"></div>
        <div style="position:absolute;left:160px;top:250px;width:480px;height:110px;border-radius:20px;background:#fafafa;box-shadow:0 8px 20px rgba(0,0,0,.25)"></div>
        ${[0, 1, 2, 3].map(i => `<div style="position:absolute;left:${200 + i * 105}px;top:275px;width:60px;height:60px;border-radius:50%;background:#e4e4e4;box-shadow:inset 0 2px 4px rgba(0,0,0,.3)"></div>`).join('')}
        <div style="position:absolute;left:600px;top:283px;width:22px;height:22px;border-radius:50%;background:#ef4444"></div>
        <div style="position:absolute;left:630px;top:300px;width:200px;height:14px;background:#222;border-radius:7px"></div>`,
      done: `<div style="position:absolute;inset:0;background:linear-gradient(#f2efe9,#dcd6cc)"></div>
        <div style="position:absolute;left:160px;top:250px;width:480px;height:110px;border-radius:20px;background:#fff;box-shadow:0 8px 20px rgba(0,0,0,.2)"></div>
        ${[0, 1, 2, 3].map(i => `<div style="position:absolute;left:${200 + i * 105}px;top:275px;width:60px;height:60px;border-radius:50%;background:#e8e8e8;box-shadow:inset 0 2px 4px rgba(0,0,0,.3)"></div>`).join('')}
        <div style="position:absolute;left:600px;top:283px;width:22px;height:22px;border-radius:50%;background:#22c55e;box-shadow:0 0 18px #22c55e"></div>
        <div style="position:absolute;left:630px;top:300px;width:200px;height:14px;background:#222;border-radius:7px"></div>`
    };
    await pic.setContent(`<body style="margin:0;position:relative;width:800px;height:600px;overflow:hidden">${scenes[kind]}</body>`);
    return pic.screenshot({ type: 'jpeg', quality: 82 });
  }
  const JPG = { spot: await photo('spot'), plug: await photo('plug'), done: await photo('done') };
  fs.writeFileSync(path.join(OUT, 'sample-new-photo.jpg'), await photo('plug'));
  await pic.close();

  const mock = createMock({ indexPath });
  const SB = 'https://cptxntlllvexgywlteqi.supabase.co/storage/v1/object/public/job-media/';
  const now = Date.now();
  function media(name, buf) {
    const key = `media/${ymd(now)}/${name}.jpg`;
    mock.storage.set(key, { body: buf, contentType: 'image/jpeg', createdAt: now });
    return SB + key;
  }
  const P = { spot: media('guide_spot', JPG.spot), plug: media('guide_plug', JPG.plug), done: media('guide_done', JPG.done) };
  const M = 60000;
  const note = (who, minsAgo, text) => ({ sender: who === 'ton' ? 'ต้น' : 'นุ่น', role: who === 'ton' ? 'Electrical' : 'กลุ่ม Counter', time: hhmm(now - minsAgo * M), text, image: '', avatar: AV[who] });
  // appointment: about 2 hours from now, on the half hour
  const sched = Math.ceil((now + 110 * M) / (30 * M)) * 30 * M;
  const jobs = [
    { seq: 1, mode: 'text', booth: 'F08', cat: 'งานทั่วไป', details: 'ขอปลั๊กเพิ่ม 1 จุด ข้างทีวี', ago: 190, status: 'งานเสร็จแล้ว', acc: 180, done: 160, closeNote: 'ติดตั้งและทดสอบไฟปกติ' },
    { seq: 2, mode: 'text', booth: 'D02', cat: 'งานแก้ไข', details: 'ปลั๊กพ่วงช็อต ไฟตัดทั้งบูธ', ago: 85, status: 'งานเสร็จแล้ว', acc: 80, done: 52, closeNote: 'ดำเนินการแก้ไขเรียบร้อยแล้ว', closeImages: [P.done] },
    { seq: 3, mode: 'text', booth: 'E14', cat: 'งานทั่วไป', details: 'ขอไฟเพิ่ม 1 จุด หน้าบูธ', ago: 70, status: 'ยกเลิกใบงาน', cancelReason: 'ส่งใบงานซ้ำ', cancelAgo: 66 },
    { seq: 4, mode: 'text', booth: 'HA11', cat: 'งานเพิ่มเติม', details: 'เพิ่มปลั๊ก 2 ตัว ใต้เคาน์เตอร์', ago: 41, status: 'กำลังทำ', acc: 36 },
    { seq: 1, mode: 'photo', booth: 'C21', cat: 'งานแก้ไข', details: 'ไฟสปอตไลท์ดับ 2 ดวง ด้านหน้าบูธ', ago: 17, status: 'กำลังทำ', acc: 14, images: [P.spot],
      notes: [note('ton', 9, 'ถึงบูธแล้ว กำลังเช็คสายครับ'), note('nun', 8, 'ลูกค้ารออยู่หน้าบูธค่ะ')] },
    { seq: 5, mode: 'text', booth: 'B05', cat: 'งานนัดหมาย', details: 'เพิ่มสปอตไลท์ 4 ดวง หน้าบูธ', ago: 12, status: 'รอรับใบงาน', sched },
    { seq: 6, mode: 'text', booth: 'A12', cat: 'งานเร่งด่วน', details: 'ปลั๊กไฟไม่ติด 2 จุด หลังบูธ ลูกค้ารอใช้งาน', ago: 4, status: 'รอรับใบงาน' }
  ];
  for (const j of jobs) {
    const createdAt = now - j.ago * M;
    const id = `job_${createdAt}_${crypto.randomBytes(4).toString('hex')}`;
    const data = {
      seqNumber: j.seq, jobLabel: j.mode === 'photo' ? `ใบงานที่ ${j.seq}` : `ใบงานพิมพ์ครั้งที่ ${j.seq}`, jobMode: j.mode,
      booth: j.booth, category: j.cat, details: j.details,
      scheduledDate: j.sched ? ymd(j.sched) : '', scheduledTime: j.sched ? hhmm(j.sched) : '',
      status: j.status, createdBy: 'นุ่น', createdByRole: 'กลุ่ม Counter', createdAt, updatedAt: createdAt,
      images: j.images || [], closeImages: j.closeImages || [], notes: j.notes || [], followUpCount: 0
    };
    if (j.acc) Object.assign(data, { acceptedBy: 'ต้น', acceptedAt: now - j.acc * M });
    if (j.done) Object.assign(data, { completedBy: 'ต้น', completedAt: now - j.done * M, closeNote: j.closeNote });
    if (j.cancelReason) Object.assign(data, { cancelledBy: 'นุ่น', cancelledAt: now - j.cancelAgo * M, cancelledTimeStr: hhmm(now - j.cancelAgo * M), cancelReason: j.cancelReason });
    mock.db.jobs.set(id, { id, data, created_at: new Date(createdAt).toISOString() });
  }
  const chats = [
    ['nun', 22, 'บูธ C21 ไฟสปอตไลท์ดับ ฝากดูให้หน่อยนะคะ'],
    ['ton', 21, 'รับทราบครับ กำลังไป'],
    ['boy', 15, 'ปลั๊กสำรองเหลือ 6 ตัวนะครับ'],
    ['nun', 3, 'บูธ A12 ด่วนนะคะ ลูกค้ารอใช้ไฟ'],
  ];
  for (const [who, ago, text] of chats) {
    const ts = now - ago * M;
    const id = `msg_${ts}_${crypto.randomBytes(3).toString('hex')}`;
    const sender = { nun: 'นุ่น', ton: 'ต้น', boy: 'บอย' }[who];
    const role = who === 'nun' ? 'กลุ่ม Counter' : 'Electrical';
    mock.db.chat_messages.set(id, { id, data: { sender, role, text, time: hhmm(ts), timestamp: ts, image: '', avatar: AV[who] }, created_at: new Date(ts).toISOString() });
  }

  const errors = [];
  const phone = { ...devices['iPhone 13'], deviceScaleFactor: 2, locale: 'th-TH', timezoneId: TZ };
  delete phone.defaultBrowserType;
  async function device(label, m = mock) {
    const ctx = await browser.newContext(phone);
    await ctx.route('**/static.line-scdn.net/**', r => r.abort());
    await m.attach(ctx, label);
    const page = await ctx.newPage();
    page.on('dialog', d => d.accept());
    page.on('pageerror', e => errors.push(label + ' pageerror ' + e.message));
    await page.goto(m.APP_ORIGIN + '/');
    await page.evaluate(() => document.fonts && document.fonts.ready);
    return { ctx, page, label };
  }
  async function login(d, name, role, av) {
    await d.page.fill('#loginName', name);
    await d.page.selectOption('#loginRole', role);
    await d.page.evaluate((src) => { document.getElementById('avatarPreview').src = src; }, av);
    await d.page.locator('button.jt-go').first().evaluate(el => el.click());
    await d.page.waitForSelector('#appScreen:not(.hidden)');
    await sleep(2500);
  }
  async function box(page, loc) {
    const l = typeof loc === 'string' ? page.locator(loc).first() : loc.first();
    const b = await l.boundingBox();
    return b ? { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) } : null;
  }
  async function shot(d, name, marks = {}) {
    await sleep(400);
    const r = {};
    for (const [k, loc] of Object.entries(marks)) r[k] = await box(d.page, loc);
    rects[name] = r;
    await d.page.screenshot({ path: path.join(OUT, name + '.png') });
    console.log('shot', name, JSON.stringify(r));
  }
  async function settle(page, loc, block = 'center') {
    for (let i = 0; i < 3; i++) {
      await loc.evaluate((el, b) => el.scrollIntoView({ block: b }), block);
      await sleep(500);
    }
  }
  const card = (page, text) => page.locator('.job-slot', { hasText: text }).first();
  async function closeAnyAlert(page) {
    for (let i = 0; i < 6; i++) {
      const vis = await page.locator('#persistentAlertModal:not(.hidden)').count();
      if (!vis) return;
      await page.locator('#persistentAlertModal button', { hasText: 'รับทราบ' }).click();
      await sleep(300);
    }
  }

  // ---------- Login screen (as the real site: LINE login) ----------
  const lineMock = createMock({ indexPath, keepLine: true });
  const L = await device('L', lineMock);
  await sleep(1500);
  await shot(L, 'login', { lineBtn: '#lineLoginBtn', role: '#loginRole', go: 'button.jt-go' });
  await L.ctx.close();

  // ---------- Electrical (ต้น) and Counter (นุ่น) ----------
  const E = await device('E');
  await login(E, 'ต้น', 'Electrical', AV.ton);
  await sleep(1500);
  await shot(E, 'e-alert-late', { alertBtn: '#persistentAlertModal button' });
  await closeAnyAlert(E.page);

  const C = await device('C');
  await login(C, 'นุ่น', 'กลุ่ม Counter', AV.nun);
  await closeAnyAlert(C.page);
  await C.page.evaluate(() => window.scrollTo(0, 0));
  await sleep(800);
  await shot(C, 'c-home', {
    online: '#onlineUsersList', today: '#heroToday',
    tabList: '#mobileTabBar button[data-tabfx="list"]', tabSum: '#mobileTabBar button[data-tabfx="sum"]',
    tabNew: '#mobileTabBar button[data-tabfx="new"]', tabChat: '#mobileTabBar button[data-tabfx="chat"]', tabSet: '#mobileTabBar button[data-tabfx="set"]',
    pushBanner: '#pushBanner', live: '#liveBadge', logout: '#appHero button[onclick="handleLogout()"]'
  });

  // send-job form, filled in
  await C.page.locator('#mobileTabBar button[data-tabfx="new"]').click();
  await sleep(900);
  await C.page.locator('#categoryPillsContainer button', { hasText: 'งานเร่งด่วน' }).first().click();
  await C.page.fill('#jobBooth', 'G07');
  await C.page.fill('#jobDetails', 'ไฟเพดานบูธดับทั้งหมด ลูกค้ากำลังจัดของ');
  await C.page.evaluate(() => { const el = document.getElementById('jobDetails'); el.dispatchEvent(new Event('input', { bubbles: true })); el.blur(); });
  await settle(C.page, C.page.locator('#createJobSection'), 'start');
  await shot(C, 'c-new-text', {
    mode: '#modeTextBtn', modePhoto: '#modePhotoBtn', cats: '#categoryPillsContainer', booth: '#jobBooth',
    details: '#jobDetails', paste: '#pasteLineBtn', submit: '#submitJobBtn'
  });
  // photo mode with one picture attached
  await C.page.locator('#modePhotoBtn').click();
  await sleep(500);
  await C.page.locator('#newPhotoAttachmentBox input[type=file][multiple]').setInputFiles({ name: 'site.jpg', mimeType: 'image/jpeg', buffer: JPG.plug });
  await sleep(2500);
  await settle(C.page, C.page.locator('#newPhotoAttachmentBox'), 'center');
  await shot(C, 'c-new-photo', {
    modePhoto: '#modePhotoBtn', camera: '#newPhotoAttachmentBox label:has-text("ถ่ายรูปสด")', pick: '#newPhotoAttachmentBox label:has-text("เลือกรูป")',
    preview: '#newImagePreview', submit: '#submitJobBtn', details: '#jobDetails'
  });
  // clear the draft so it is not sent
  await C.page.locator('#modeTextBtn').click();
  await C.page.fill('#jobDetails', '');
  await C.page.fill('#jobBooth', '');
  await C.page.evaluate(() => { try { newJobImages = []; saveDraftForm(); } catch (e) {} });

  // Counter: an open job card
  const cA12 = card(C.page, 'ปลั๊กไฟไม่ติด 2 จุด');
  await settle(C.page, cA12, 'center');
  await shot(C, 'c-card-open', {
    card: cA12.locator('.glass-ticket-card'),
    booth: cA12.locator('[data-booth-history]'),
    edit: cA12.locator('button', { hasText: 'แก้ไข' }), follow: cA12.locator('button', { hasText: 'ตามงาน' }),
    cancel: cA12.locator('button', { hasText: 'ยกเลิกใบงาน' }), line: cA12.locator('button', { hasText: 'LINE' }),
    chat: cA12.locator('input[id^="noteInput_"]'), status: cA12.locator('[data-st]')
  });

  // Counter: a job in progress with job chat
  const cC21 = card(C.page, 'ไฟสปอตไลท์ดับ');
  await settle(C.page, cC21, 'center');
  await shot(C, 'c-card-chat', {
    card: cC21.locator('.glass-ticket-card'), chatBox: cC21.locator('[data-ticket-chat-id]'),
    chat: cC21.locator('input[id^="noteInput_"]'), cam: cC21.locator('label[title="ถ่ายรูปส่งในใบงาน"]'),
    pic: cC21.locator('label[title="เลือกรูปส่งในใบงาน"]'), accepted: cC21.locator('text=ผู้รับงาน')
  });

  // Counter: follow-up -> Electrical gets the urgent popup
  await settle(C.page, cA12, 'center');
  await cA12.locator('button', { hasText: 'ตามงาน' }).click();
  await sleep(2500);
  await shot(E, 'e-alert-follow', { alertBtn: '#persistentAlertModal button', title: '#alertModalTitle' });
  await closeAnyAlert(E.page);
  await closeAnyAlert(C.page);

  // Counter: cancel popup
  await cA12.locator('button', { hasText: 'ยกเลิกใบงาน' }).click();
  await sleep(700);
  await C.page.locator('#cancelJobModal button', { hasText: 'ลูกค้าแจ้งยกเลิก' }).click();
  await shot(C, 'c-cancel', {
    reasons: '#cancelJobModal button:has-text("ลูกค้าแจ้งยกเลิก")', reason: '#cancelJobReason',
    confirm: '#cancelJobModal button:has-text("ยืนยันยกเลิกทันที")', close: '#cancelJobModal button:has-text("ปิด")'
  });
  await C.page.locator('#cancelJobModal button', { hasText: 'ปิด' }).first().click();
  await sleep(500);

  // filters + search
  await settle(C.page, C.page.locator('#categoryCards'), 'start');
  await C.page.evaluate(() => window.scrollBy(0, -70));
  await sleep(500);
  await shot(C, 'c-filters', { chips: '#categoryCards', search: '#searchInput', title: '#listTitle' });

  // booth history
  const cHA11 = card(C.page, 'เพิ่มปลั๊ก 2 ตัว');
  await settle(C.page, cHA11, 'center');
  await cHA11.locator('[data-booth-history]').click();
  await sleep(1200);
  await shot(C, 'c-booth', { search: '#boothHistorySearch', modes: '#boothModeItems', list: '#boothHistoryList', line: '#boothHistoryLineBtn', csv: '#boothHistoryCsvBtn' });
  await C.page.locator('#boothHistoryModal button', { hasText: 'ปิด' }).first().click();
  await sleep(500);

  // summary
  await C.page.locator('#mobileTabBar button[data-tabfx="sum"]').click();
  await sleep(1500);
  await shot(C, 'c-summary', {
    filter: '#summaryStatusFilter', booth: '#summaryBoothHistoryBtn',
    line: '#summaryModal button:has-text("คัดลอกสรุปละเอียดส่ง LINE")', pdf: '#summaryModal button:has-text("บันทึก PDF")', csv: '#summaryModal button:has-text("Excel")'
  });
  // scroll the summary to its bottom buttons
  await C.page.locator('#summaryModal button:has-text("คัดลอกสรุปละเอียดส่ง LINE")').evaluate(el => el.scrollIntoView({ block: 'center' }));
  await sleep(600);
  await shot(C, 'c-summary-bottom', {
    line: '#summaryModal button:has-text("คัดลอกสรุปละเอียดส่ง LINE")', pdf: '#summaryModal button:has-text("บันทึก PDF")', csv: '#summaryModal button:has-text("Excel")'
  });
  await C.page.locator('#summaryModal button', { hasText: 'ปิด' }).first().click();
  await sleep(500);

  // team chat
  await C.page.locator('#mobileTabBar button[data-tabfx="chat"]').click();
  await sleep(1500);
  await shot(C, 'c-teamchat', {
    head: '#lineChatWidget > div:first-child', box: '#chatMessagesBox', sticker: '#chatStickerBtn',
    cam: '#lineChatWidget label[title="ถ่ายรูปส่งแชท"]', pic: '#lineChatWidget label[title="เลือกรูปส่งแชท"]', input: '#chatInput', send: '#lineChatWidget button[aria-label="ส่ง"]',
    shrink: '#chatToggleIcon'
  });
  await C.page.locator('#chatToggleIcon').click();
  await sleep(600);

  // settings
  await C.page.locator('#mobileTabBar button[data-tabfx="set"]').click();
  await sleep(1000);
  await C.page.locator('#installAppHint').evaluate(el => el.scrollIntoView({ block: 'start' }));
  await sleep(600);
  await shot(C, 'c-settings', { install: '#installAppHint', push: '#pushEnableBtn', pushText: '#pushStatusText', save: '#settingsModal button:has-text("บันทึกและปิดหน้าต่าง")' });
  await C.page.locator('#settingsModal button:has-text("บันทึกและปิดหน้าต่าง")').click();
  await sleep(500);

  // ---------- Electrical ----------
  await E.page.evaluate(() => window.scrollTo(0, 0));
  await sleep(500);
  await shot(E, 'e-home', { tabList: '#mobileTabBar button[data-tabfx="list"]', tabChat: '#mobileTabBar button[data-tabfx="chat"]', tabSet: '#mobileTabBar button[data-tabfx="set"]' });
  const eB05 = card(E.page, 'เพิ่มสปอตไลท์ 4 ดวง');
  await settle(E.page, eB05, 'center');
  await shot(E, 'e-card-wait', {
    card: eB05.locator('.glass-ticket-card'), accept: eB05.locator('button', { hasText: 'รับใบงาน' }), close: eB05.locator('button', { hasText: 'ปิดงาน' }),
    swipe: eB05.locator('text=ปัดการ์ดไปทางขวา'), line: eB05.locator('button', { hasText: 'LINE' }), sched: eB05.locator('text=นัด ')
  });
  // accept it
  await eB05.locator('button', { hasText: 'รับใบงาน' }).click();
  await sleep(1500);
  await closeAnyAlert(E.page);
  const eB05b = card(E.page, 'เพิ่มสปอตไลท์ 4 ดวง');
  await settle(E.page, eB05b, 'center');
  await shot(E, 'e-card-doing', { card: eB05b.locator('.glass-ticket-card'), close: eB05b.locator('button', { hasText: 'ปิดงาน' }), accepted: eB05b.locator('text=ผู้รับงาน'), status: eB05b.locator('[data-st]') });
  // close popup
  await eB05b.locator('button', { hasText: 'ปิดงาน' }).click();
  await sleep(800);
  await E.page.locator('#closeJobModal button', { hasText: 'ติดตั้งและทดสอบไฟ' }).click();
  await E.page.locator('#closeJobModal input[type=file][multiple]').setInputFiles({ name: 'done.jpg', mimeType: 'image/jpeg', buffer: JPG.done });
  await sleep(2500);
  await shot(E, 'e-close', {
    quick: '#closeJobModal button:has-text("แก้ไขเรียบร้อย")', quick2: '#closeJobModal button:has-text("ติดตั้งและทดสอบไฟ")', note: '#closeJobNote',
    cam: '#closeJobModal label:has-text("ถ่ายรูปหน้างาน")', pick: '#closeJobModal label:has-text("เลือกรูปจากเครื่อง")', preview: '#closeImagePreview',
    confirm: '#closeJobModal button:has-text("ยืนยันปิดงานทันที")'
  });
  await E.page.locator('#closeJobModal button:has-text("ยืนยันปิดงานทันที")').click();
  await sleep(2500);
  await closeAnyAlert(E.page);
  const eDone = card(E.page, 'เพิ่มสปอตไลท์ 4 ดวง');
  await settle(E.page, eDone, 'center');
  await shot(E, 'e-card-done', { card: eDone.locator('.glass-ticket-card'), line: eDone.locator('button', { hasText: 'LINE' }), status: eDone.locator('[data-st]') });

  fs.writeFileSync(path.join(OUT, 'rects.json'), JSON.stringify(rects, null, 1));
  console.log('errors:', errors.length ? errors.join('\n') : 'none');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
