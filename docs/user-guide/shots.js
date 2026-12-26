// Screenshots for the staff guide: the real index.html on the made-up event in world.js (never the real project).
// Output: shots/<name>.png + shots/rects.json (named boxes per picture in CSS px, and the size of each picture).
const fs = require('fs'), path = require('path'), W = require('./world.js');
const { sleep, settle, card } = W, OUT = path.join(__dirname, 'shots'), rects = {}; fs.mkdirSync(OUT, { recursive: true });
const PH = { width: 390, height: 844, scale: 2 };
async function shot(page, name, marks = {}) {
  await sleep(500); const r = {}; for (const [k, loc] of Object.entries(marks)) { const l = (typeof loc === 'string' ? page.locator(loc) : loc).first(), b = await l.boundingBox({ timeout: 4000 }).catch(() => null); if (!b) { console.log('  !! no', name, k); continue; } r[k] = { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; }
  r._size = page.viewportSize(); rects[name] = r; await page.screenshot({ path: path.join(OUT, name + '.png') }); console.log('shot', name, Object.keys(r).length - 1);
}
const btn = (c, t) => c.locator('button', { hasText: t }).first(), tab = (p, k) => p.locator(`#mobileTabBar button[data-tabfx="${k}"]`);
const top = async (p) => { await p.evaluate(() => scrollTo(0, 0)); await sleep(500); };

(async () => {
  const b = await W.launch('--lang=th-TH'), P = await W.pictures(b), only = process.argv[2];
  const sets = {
    async login() {
      const L = await W.device(b, W.makeWorld(P, { keepLine: true }), 'L', PH); await sleep(2500);
      await shot(L, 'login', { line: '#lineLoginBtn', name: '#loginName', role: '#loginRoleTiles', go: 'button.jt-go' });
      await L.evaluate((a) => { applyLineProfileData('ต้น', a); document.getElementById('avatarPreview').src = a; }, W.AV.ton); await sleep(1500);
      await L.locator('#loginRoleTiles .jt-tile[data-role="Electrical"]').click(); await sleep(1500);
      await shot(L, 'login-role', { line: '#lineLoginBtn', name: '#loginName', role: '#loginRoleTiles', go: 'button.jt-go' });
      const R = await W.device(b, W.makeWorld(P), 'R', PH); await W.login(R, 'ton'); await R.evaluate(() => handleLogout()); await sleep(2500);
      await shot(R, 'login-again', { go: 'button.jt-go', other: '#loginSwitchBtn' });
      const S = await W.device(b, W.makeWorld(P), 'S', PH); await W.login(S, 'boy'); await tab(S, 'set').click(); await sleep(1200); await S.locator('#pushEnableBtn').evaluate(e => { for (let x = e; x; x = x.parentElement) x.scrollTop = 99999; }); await sleep(700);
      await shot(S, 'settings', { install: '#installAppHint', push: '#pushEnableBtn', save: '#settingsModal button:has-text("บันทึกและปิดหน้าต่าง")' });
    },
    async counter() {
      const m = W.makeWorld(P), C = await W.device(b, m, 'C', PH), E = await W.device(b, m, 'E', PH); await W.login(E, 'ton'); await W.login(C, 'nun'); await W.closeAlerts(E); await top(C);
      await shot(C, 'home', { live: '#liveBadge', out: '#appHero button[onclick="handleLogout()"]', hall: '#btnHall3d', left: '#heroToday .ph-head', reset: '#btnResetJobs', push: '#pushBanner', list: tab(C, 'list'), sum: tab(C, 'sum'), new: tab(C, 'new'), chat: tab(C, 'chat'), set: tab(C, 'set'), bar: '#mobileTabBar' });
      const a = card(C, 'ปลั๊กไฟไม่ติด'); await settle(C, a);
      await shot(C, 'card', { card: a.locator('.glass-ticket-card'), type: a.locator('.ph-cat'), booth: a.locator('.jt-booth-num'), status: a.locator('[data-st]'), what: a.locator('.ph-what'), draw: a.locator('[data-draw]'), note: a.locator('.jt-note-bar'), edit: btn(a, 'แก้ไข'), follow: btn(a, 'ตามงาน'), cancel: btn(a, 'ยกเลิกใบงาน'), line: btn(a, 'แชร์') });
      await tab(C, 'new').click(); await sleep(1200); await C.locator('#categoryPillsContainer button', { hasText: 'งานเร่งด่วน' }).click(); await C.fill('#jobBooth', 'G07'); await C.fill('#jobDetails', 'ไฟเพดานดับทั้งหมด หน้าบูธ'); await C.evaluate(() => document.activeElement.blur()); await C.locator('#createJobSection').evaluate(e => scrollTo(0, e.getBoundingClientRect().top + scrollY - 20)); await sleep(700);
      const form = { sec: '#createJobSection', text: '#modeTextBtn', photo: '#modePhotoBtn', cats: '#categoryPillsContainer', booth: '#jobBooth', details: '#jobDetails', paste: '#pasteLineBtn', submit: '#submitJobBtn' };
      await shot(C, 'new-text', form);
      await C.locator('#modePhotoBtn').click(); await sleep(600); await C.locator('#newPhotoAttachmentBox input[type=file][multiple]').setInputFiles([{ name: 'a.jpg', mimeType: 'image/jpeg', buffer: P.plug }, { name: 'b.jpg', mimeType: 'image/jpeg', buffer: P.lit }]); await sleep(2500); await C.locator('#createJobSection').evaluate(e => scrollTo(0, e.getBoundingClientRect().bottom + scrollY - innerHeight + 100)); await sleep(700);
      await shot(C, 'new-photo', { ...form, cam: '#newPhotoAttachmentBox label:has-text("ถ่ายรูปสด")', pick: '#newPhotoAttachmentBox label:has-text("เลือกรูป")', prev: '#newImagePreview', box: '#newPhotoAttachmentBox' });
      await C.evaluate(() => { newJobImages = []; }); await C.locator('#modeTextBtn').click(); await C.fill('#jobBooth', ''); await C.fill('#jobDetails', ''); await C.locator('#categoryPillsContainer button', { hasText: 'งานนัดหมาย' }).click(); await sleep(700); await C.fill('#jobScheduleTime', '15:30'); await C.evaluate(() => document.activeElement.blur()); await sleep(400);
      await shot(C, 'new-appt', { ...form, time: '#scheduleTimeBox' });
      await C.locator('#categoryPillsContainer button', { hasText: 'งานทั่วไป' }).click();
      // follow up: the electrician's phone rings
      const h = card(C, 'เพิ่มปลั๊ก 2 ตัว'); await settle(C, h); await btn(h, 'ตามงาน').click(); await sleep(2500); await shot(E, 'alert-follow', { ok: '#persistentAlertModal button', box: '#persistentAlertModal > div' }); await W.closeAlerts(E); await W.closeAlerts(C);
      await settle(C, a); await btn(a, 'แก้ไข').click(); await sleep(1000); await shot(C, 'edit', { save: '#editJobModal button:has-text("บันทึกทันที")', booth: '#editJobBooth', details: '#editJobDetails' }); await C.evaluate(() => closeModal('editJobModal')); await sleep(600);
      await settle(C, a); await btn(a, 'ยกเลิกใบงาน').click(); await sleep(1000); await C.locator('#cancelJobModal button', { hasText: 'ลูกค้าแจ้งยกเลิก' }).click(); await sleep(400); await shot(C, 'cancel', { why: '#cancelJobModal button:has-text("ลูกค้าแจ้งยกเลิก")', ok: '#cancelJobModal button:has-text("ยืนยันยกเลิกทันที")' }); await C.evaluate(() => closeModal('cancelJobModal')); await sleep(600);
      const x = card(C, 'ขอไฟเพิ่ม 1 จุด'); await settle(C, x); await shot(C, 'cancelled', { card: x.locator('.glass-ticket-card'), back: btn(x, 'กู้คืนใบงาน') });
      // search, filters, history
      await C.fill('#searchInput', 'C21'); await sleep(900); await C.locator('#searchInput').evaluate(e => scrollTo(0, e.getBoundingClientRect().top + scrollY - 30)); await sleep(900); await shot(C, 'search', { search: '#searchInput', chips: '#categoryCards', title: '#listTitle' }); await C.fill('#searchInput', ''); await C.evaluate(() => document.activeElement.blur()); await sleep(700);
      await C.evaluate(() => openBoothHistory('H11')); await sleep(900); await C.locator('#boothHistoryModal button:has-text("ทุกงาน")').click(); await sleep(700); await shot(C, 'history', { list: '#boothHistoryList', all: '#boothHistoryModal button:has-text("ทุกงาน")', line: '#boothHistoryModal button:has-text("คัดลอกส่ง LINE")' }); await C.evaluate(() => closeModal('boothHistoryModal')); await sleep(500);
      await tab(C, 'sum').click(); await sleep(1300); await shot(C, 'summary', { line: '#summaryModal button:has-text("คัดลอกสรุปละเอียด")', pdf: '#summaryModal button:has-text("บันทึก PDF")', csv: '#summaryModal button:has-text("Excel")', hist: '#summaryBoothHistoryBtn', filter: '#summaryStatusFilter', body: '#summaryContent' }); await C.evaluate(() => closeModal('summaryModal')); await sleep(500);
      // team chat and who has read it
      await W.login(await W.device(b, m, 'B', PH), 'boy'); // online, but has not opened the chat: "ยังไม่อ่าน"
      await tab(C, 'chat').click(); await sleep(1200); await tab(E, 'chat').click(); await sleep(4500); await shot(C, 'chat', { widget: '#lineChatWidget', sticker: '#chatStickerBtn', cam: '#lineChatWidget label[title*="ถ่ายรูป"]', pic: '#lineChatWidget label[title="เลือกรูปส่งแชท"]', input: '#chatInput', send: '#lineChatWidget button[aria-label="ส่ง"]', read: '#teamReadLine', min: '#chatToggleIcon' });
      await C.locator('#teamReadLine').click(); await sleep(1000); await shot(C, 'readers', { body: '#readersBody', title: '#readersTitle' });
    },
    async elec() {
      const m = W.makeWorld(P), E = await W.device(b, m, 'E', PH); await W.login(E, 'ton', { quiet: false }); await sleep(1500); await shot(E, 'alert-late', { ok: '#persistentAlertModal button', box: '#persistentAlertModal > div' }); await W.closeAlerts(E);
      const a = card(E, 'ปลั๊กไฟไม่ติด'); await settle(E, a); await shot(E, 'e-wait', { card: a.locator('.glass-ticket-card'), accept: btn(a, 'รับใบงาน'), what: a.locator('.ph-what'), draw: a.locator('[data-draw]'), status: a.locator('[data-st]') });
      await btn(a, 'รับใบงาน').click(); await sleep(2500); await settle(E, a); await shot(E, 'e-doing', { card: a.locator('.glass-ticket-card'), status: a.locator('[data-st]'), who: a.locator('.ph-meta span', { hasText: 'ผู้รับงาน' }), close: btn(a, 'ปิดงาน'), draw: a.locator('[data-draw]'), note: a.locator('.jt-note-bar'), cam: a.locator('label[title="ถ่ายรูปส่งในใบงาน"]') });
      await a.locator('[data-draw]').click(); await sleep(2000); await shot(E, 'drawing', { plus: '#dvIn', save: 'button:visible:has-text("บันทึกรูป"), a:visible:has-text("บันทึกรูป")' }); await E.goBack(); await sleep(900);
      await settle(E, a); await btn(a, 'ปิดงาน').click(); await sleep(1200); await E.locator('#closeJobModal button', { hasText: 'ติดตั้งและทดสอบไฟปกติ' }).click(); await E.locator('#closeUsedChips button', { hasText: 'Socket 5A' }).click(); await sleep(500); await E.locator('#closeJobModal input[type=file][multiple]').setInputFiles([{ name: 'a.jpg', mimeType: 'image/jpeg', buffer: P.done }, { name: 'b.jpg', mimeType: 'image/jpeg', buffer: P.lit }]); await sleep(2500);
      await E.locator('#closeJobModal button', { hasText: 'ยืนยันปิดงานทันที' }).click(); await sleep(6000); const d = card(E, 'ปลั๊กไฟไม่ติด'); await settle(E, d); await sleep(1500); await shot(E, 'e-done', { card: d.locator('.glass-ticket-card'), status: d.locator('[data-st]') });
      await top(E); await E.locator('#btnHall3d').click(); const f = await (await E.waitForSelector('#hallView iframe', { state: 'attached' })).contentFrame(); await f.waitForSelector('body.ready', { timeout: 40000 }); await sleep(4500);
      await shot(E, 'hall', { back: f.locator('#exit'), files: f.locator('text=มีแบบ').first(), filters: f.locator('text=ยังไม่ปิด').first(), job: f.locator('.pane:not(.ghost) [data-j]').first() });
      await f.locator('.pane:not(.ghost) [data-j]').first().click(); await sleep(3500); await shot(E, 'hall-job', { open: f.locator('button:has-text("เปิดใบงาน")').first(), all: f.locator('text=ดูทั้งฮอลล์').first() });
    },
    // the close window: the breaker question, then the whole window in one tall picture
    async close() {
      const E = await W.device(b, W.makeWorld(P), 'E', { ...PH, height: 1010 }); await W.login(E, 'ton'); await W.closeAlerts(E); const a = card(E, 'ปลั๊กไฟไม่ติด'), chip = (t) => E.locator('#closeUsedChips button', { hasText: t }).first();
      await settle(E, a); await btn(a, 'รับใบงาน').click(); await sleep(2500); await settle(E, a); await btn(a, 'ปิดงาน').click(); await sleep(1200); await E.locator('#closeJobModal button', { hasText: 'ติดตั้งและทดสอบไฟปกติ' }).click();
      await chip('Socket 5A').click(); await chip('60/T').click(); await sleep(900); await shot(E, 'close-ask', { chip: chip('60/T'), ask: '#closeUsedAsk', power: '#closeUsedAsk button.pw', light: '#closeUsedAsk button.lt' });
      await E.locator('#closeUsedAsk button.pw').click(); await E.locator('#closeJobModal input[type=file][multiple]').setInputFiles([{ name: 'a.jpg', mimeType: 'image/jpeg', buffer: P.done }, { name: 'b.jpg', mimeType: 'image/jpeg', buffer: P.lit }]); await sleep(2500);
      await E.evaluate(() => { document.activeElement?.blur(); document.getElementById('toastContainer').innerHTML = ''; }); await E.locator('#closeImagePreview').evaluate(e => e.scrollIntoView({ block: 'center' })); await sleep(500);
      const row = (n) => E.locator('#closeUsedList [data-used-row]').nth(n);
      await shot(E, 'close-photo', { win: '#closeJobModal > div', quick: '#closeJobModal button:has-text("ติดตั้งและทดสอบไฟปกติ")', row: row(0), brk: row(1), chips: '#closeUsedChips', none: 'label:has(#closeUsedNone)', cam: '#closeJobModal label:has-text("ถ่ายรูปหน้างาน")', pick: '#closeJobModal label:has-text("เลือกรูปจากเครื่อง")', pics: '#closeJobModal div:has(> label:has-text("ถ่ายรูปหน้างาน"))', prev: '#closeImagePreview', ok: '#closeJobModal button:has-text("ยืนยันปิดงานทันที")' });
    },
    async desk() { const K = await W.device(b, W.makeWorld(P), 'K', { desk: true, width: 1440, height: 900, scale: 2 }); await W.login(K, 'nun'); await sleep(1500); await K.evaluate(() => { const p = document.getElementById('pushBanner'); if (p) p.style.display = 'none'; }); await shot(K, 'desk', { send: '#submitJobBtn', chat: '#mobileTabBar [data-tabfx="chat"]', search: '#searchInput' }); }
  };
  const go = only ? [only] : Object.keys(sets); for (const k of go) await sets[k]();
  const f = path.join(OUT, 'rects.json'), old = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : {}; fs.writeFileSync(f, JSON.stringify({ ...old, ...rects })); console.log('errors:', W.errors.join(' | ') || 'none'); await b.close();
})().catch(e => { console.error(String(e.stack).slice(0, 900)); process.exit(1); });
