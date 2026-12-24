// Drag and drop from other apps (file manager, LINE, a web page, Photos …) anywhere on the page: pictures and text go
// (several pictures at once, also in the team chat and a job's chat: one message per picture when sent)
// where they were dropped (new-job form, team chat, a job card's chat, the edit / close popups), nothing is ever sent
// by itself, the browser never opens a dropped picture in place of the app. In-memory Supabase only.
const { chromium } = require('playwright');
const path = require('path');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}
const until = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);

async function login(page, name, roleValue) {
  await page.fill('#loginName', name);
  await page.selectOption('#loginRole', roleValue);
  await page.locator('button.jt-go').first().evaluate(el => el.click());
  await page.waitForSelector('#appScreen:not(.hidden)');
}

// A drag from another app: dragover then drop on the element, with files / text / html / uri-list in the DataTransfer.
// Returns whether the page accepted the dragover and the drop, and what the hint said during the dragover.
const drop = (page, selector, opt = {}) => page.evaluate(async ({ selector, opt }) => {
  const el = typeof selector === 'string' ? document.querySelector(selector) : null;
  if (!el) return { missing: true };
  const dt = new DataTransfer();
  for (let i = 0; i < (opt.images || 0); i++) {
    const c = document.createElement('canvas'); c.width = 60 + i; c.height = 40;
    const g = c.getContext('2d'); g.fillStyle = ['#c0392b', '#2980b9', '#27ae60'][i % 3]; g.fillRect(0, 0, c.width, 40);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    dt.items.add(new File([blob], `drop${i}.png`, { type: 'image/png' }));
  }
  if (opt.pdf) dt.items.add(new File(['%PDF-1.4'], 'doc.pdf', { type: 'application/pdf' }));
  if (opt.text !== undefined) dt.setData('text/plain', opt.text);
  if (opt.html !== undefined) dt.setData('text/html', opt.html);
  if (opt.uris !== undefined) dt.setData('text/uri-list', opt.uris);
  const r = el.getBoundingClientRect();
  const init = { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + Math.min(r.height / 2, 20) };
  const over = new DragEvent('dragover', init);
  el.dispatchEvent(over);
  const hint = document.getElementById('jtDropHint');
  const out = {
    overAccepted: over.defaultPrevented,
    hint: hint && hint.classList.contains('is-on') ? hint.textContent : '',
    highlighted: (document.querySelector('.jt-drop-target') || {}).id || (document.querySelector('.jt-drop-target') ? document.querySelector('.jt-drop-target').getAttribute('data-job-card') || 'panel' : '')
  };
  const d = new DragEvent('drop', init);
  el.dispatchEvent(d);
  out.dropAccepted = d.defaultPrevented;
  out.highlightAfter = document.querySelectorAll('.jt-drop-target').length;
  out.hintAfter = hint && hint.classList.contains('is-on');
  return out;
}, { selector, opt });

const lastToast = (page) => page.evaluate(() => [...document.querySelectorAll('#toastContainer > div')].map(d => d.textContent).join(' | '));
const clearToasts = (page) => page.evaluate(() => { document.getElementById('toastContainer').innerHTML = ''; });
const form = (page) => page.evaluate(() => ({
  booth: document.getElementById('jobBooth').value,
  details: document.getElementById('jobDetails').value,
  mode: currentJobMode,
  images: newJobImages.length
}));
const clearForm = (page) => page.evaluate(() => {
  ['jobBooth', 'jobDetails', 'jobScheduleTime'].forEach(id => { document.getElementById(id).value = ''; });
  setJobMode('text'); newJobImages = []; renderImagePreviews('new'); endLineFill(); clearDraftForm();
  document.getElementById('parsedHint').classList.add('hidden');
});

(async () => {
  const mock = createMock({ indexPath });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await mock.attach(ctx, 'A');
  // pictures dragged from web pages: one site allows copying (CORS), one does not
  const pngBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64');
  await ctx.route(/^https:\/\/img\.open\.test\//, route => route.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: pngBytes }));
  // (Playwright's fulfill always passes the browser's CORS check, so a blocked site is simulated by refusing the request:
  //  in the page both end the same way, fetch() throws)
  await ctx.route(/^https:\/\/img\.closed\.test\//, route => route.abort('accessdenied'));
  const page = await ctx.newPage();
  const errors = [];
  // WebKit also reports a picture address that refuses to be read (tested below on purpose) as a page error
  page.on('pageerror', e => { if (!/closed\.test.*access control checks/.test(e.message)) errors.push(e.message); });
  await page.goto(mock.APP_ORIGIN + '/');

  // 0) before login: a dropped picture must not replace the app
  let r = await drop(page, 'body', { images: 1 });
  record('login screen: dropped picture does not open in place of the app', r.overAccepted && r.dropAccepted && !r.hint, JSON.stringify(r));

  await login(page, 'แอน', 'กลุ่ม Counter');
  await page.evaluate(() => toggleLineChat(false));
  const jobsBefore = mock.db.jobs.size;
  const chatBefore = mock.db.chat_messages.size;

  // 1) text from LINE dropped on an empty spot, empty form: filled like "วางจาก LINE"
  r = await drop(page, '#listTitle', { text: 'JK45 นัดติดตั้งอุปกรณ์ตอนบ่ายสามห้าสิบค่ะ' });
  let f = await form(page);
  record('counter: text dropped on the page fills the new-job form (booth read)', r.overAccepted && r.dropAccepted && f.booth === 'JK45' && /บ่ายสาม/.test(f.details) && f.mode === 'text', JSON.stringify({ r, f }));
  record('dragover shows where it will go (hint + outline on the form)', r.hint === 'ปล่อยเพื่อใส่ในใบงานใหม่' && r.highlighted === 'createJobSection', JSON.stringify(r));
  record('after drop the hint and outline are gone', r.highlightAfter === 0 && !r.hintAfter, JSON.stringify(r));

  // 2) a picture dropped on the details box of a half-filled form: added, switches to photo mode, text kept
  r = await drop(page, '#jobDetails', { images: 2 });
  let ok = await until(page, () => newJobImages.length === 2);
  f = await form(page);
  record('counter: 2 pictures dropped on the form are attached, text kept', ok && f.mode === 'photo' && f.booth === 'JK45' && /บ่ายสาม/.test(f.details), JSON.stringify(f));

  // 3) more text on the details box is added, not replacing
  r = await drop(page, '#jobDetails', { text: 'ลูกค้ารออยู่' });
  f = await form(page);
  record('text dropped on details box is added to what is there', /บ่ายสาม[\s\S]*ลูกค้ารออยู่$/.test(f.details) && f.images === 2, JSON.stringify(f));

  // 4) text dropped on the booth box goes into the booth box
  await page.evaluate(() => { document.getElementById('jobBooth').value = ''; });
  r = await drop(page, '#jobBooth', { text: 'B07' });
  f = await form(page);
  record('text dropped on the booth box goes into it', f.booth === 'B07' && /ลูกค้ารออยู่$/.test(f.details), JSON.stringify(f));

  // 5) empty form + picture dropped on the header: photo job with the picture
  await clearForm(page);
  r = await drop(page, 'header', { images: 1 });
  ok = await until(page, () => newJobImages.length === 1 && currentJobMode === 'photo');
  record('counter: picture dropped on an empty spot goes to the new-job form', ok && r.dropAccepted, JSON.stringify(r));

  // 6) picture from a web page (html <img>, site allows copying)
  await clearForm(page);
  r = await drop(page, '#listTitle', { html: '<img src="https://img.open.test/a.png">', uris: 'https://img.open.test/a.png', text: 'https://img.open.test/a.png' });
  ok = await until(page, () => newJobImages.length === 1);
  f = await form(page);
  record('picture dragged from a web page is fetched and attached (its link is not typed in)', ok && f.details === '' && f.mode === 'photo', JSON.stringify(f));

  // 7) site that does not allow copying: clear message, nothing added
  await clearForm(page); await clearToasts(page);
  r = await drop(page, '#listTitle', { html: '<img src="https://img.closed.test/a.png">', uris: 'https://img.closed.test/a.png' });
  ok = await until(page, () => /ดึงรูปจากที่นั่นไม่ได้/.test([...document.querySelectorAll('#toastContainer > div')].map(d => d.textContent).join('')));
  f = await form(page);
  record('picture from a site that blocks copying: message, nothing added', ok && f.images === 0 && f.details === '', JSON.stringify(f));

  // 8) a PDF: not accepted, message
  await clearToasts(page);
  r = await drop(page, '#listTitle', { pdf: true });
  ok = await until(page, () => /วางได้เฉพาะรูปภาพและข้อความ/.test(document.getElementById('toastContainer').textContent));
  record('non-picture file: message, nothing added, page not replaced', ok && r.dropAccepted && (await form(page)).images === 0);

  // 9) a job card: pictures + text go into that job's chat box (not sent); several pictures, one can be removed
  await clearForm(page);
  await page.evaluate(() => { document.getElementById('jobBooth').value = 'C3'; document.getElementById('jobDetails').value = 'ปลั๊กไม่ติด'; submitNewJob(); });
  await until(page, () => document.querySelector('#jobsList > [data-job-card]'));
  const jobId = await page.evaluate(() => document.querySelector('#jobsList > [data-job-card]').getAttribute('data-job-card'));
  await page.waitForTimeout(600);
  const jobsAfterSubmit = mock.db.jobs.size;
  r = await drop(page, `#jobsList > [data-job-card="${jobId}"] .glass-ticket-card`, { images: 3, text: 'ดูรูปนี้' });
  ok = await until(page, (id) => getNotePendingImages(id).length === 3 && document.getElementById('noteInput_' + id)?.value === 'ดูรูปนี้'
    && document.querySelectorAll(`#jobsList > [data-job-card="${CSS.escape(id)}"] button[aria-label="ลบรูปนี้"]`).length === 3, jobId);
  record('3 pictures + text dropped on a job card wait in that job\'s chat box', ok && r.hint === 'ปล่อยเพื่อใส่ในแชทของใบงานนี้' && r.highlighted === jobId, JSON.stringify(r));
  await page.evaluate((id) => removeNotePendingImage(id, 1), jobId);
  ok = await until(page, (id) => getNotePendingImages(id).length === 2 && /แนบ 2 รูปแล้ว/.test(document.querySelector(`#jobsList > [data-job-card="${CSS.escape(id)}"]`).textContent), jobId);
  record('job card: one waiting picture can be removed (3 → 2)', ok);

  // 10) team chat (collapsed): opens, all pictures + text wait to be sent
  await clearToasts(page);
  r = await drop(page, '#lineChatWidget', { images: 3, text: 'ไฟดับโซน B' });
  ok = await until(page, () => isChatExpanded && pendingChatImages.length === 3 && document.getElementById('chatInput').value === 'ไฟดับโซน B'
    && !document.getElementById('chatImgPreviewBar').classList.contains('hidden')
    && document.querySelectorAll('#chatPendingImgs img').length === 3 && document.getElementById('chatPendingCount').textContent === 'พร้อมส่ง 3 รูป');
  record('3 pictures dropped on team chat: chat opens, all 3 + text wait to be sent', ok && r.hint === 'ปล่อยเพื่อใส่ในแชททีม', JSON.stringify(r));

  // 11) edit popup of a photo job: pictures + text go into the popup
  await clearForm(page);
  await page.evaluate(() => { setJobMode('photo'); document.getElementById('jobBooth').value = 'D4'; });
  await drop(page, '#listTitle', { images: 1 });
  await until(page, () => newJobImages.length === 1);
  await page.evaluate(() => submitNewJob());
  await until(page, () => jobs.some(j => j.booth === 'D4'));
  const photoJobId = await page.evaluate(() => jobs.find(j => j.booth === 'D4').id);
  await page.waitForTimeout(800);
  await page.evaluate((id) => openEditJobModal(id), photoJobId);
  const editBefore = await page.evaluate(() => editJobImages.length);
  r = await drop(page, '#editJobModal h3', { images: 1, text: 'เพิ่มรูปมุมขวา' });
  ok = await until(page, (n) => editJobImages.length === n + 1, editBefore);
  const editText = await page.evaluate(() => document.getElementById('editJobDetails').value);
  record('edit popup: dropped picture and text are added there', ok && /เพิ่มรูปมุมขวา$/.test(editText) && r.hint === 'ปล่อยเพื่อใส่ในใบงานที่กำลังแก้ไข', JSON.stringify({ r, editText }));
  await page.evaluate(() => closeModal('editJobModal'));

  // 12) edit popup of a text job: picture refused with the usual message
  await clearToasts(page);
  await page.evaluate((id) => openEditJobModal(id), jobId);
  await drop(page, '#editJobModal h3', { images: 1 });
  ok = await until(page, () => /ใบงานแบบพิมพ์ไม่รองรับแนบรูป/.test(document.getElementById('toastContainer').textContent));
  record('edit popup of a typed job: picture refused with a message', ok && await page.evaluate(() => editJobImages.length === 0));
  await page.evaluate(() => closeModal('editJobModal'));

  // 13) close popup: pictures + note
  await page.evaluate((id) => openCloseJobModal(id), jobId);
  r = await drop(page, '#closeJobNote', { images: 2, text: 'เปลี่ยนเบรกเกอร์แล้ว' });
  ok = await until(page, () => closeJobImages.length === 2 && document.getElementById('closeJobNote').value === 'เปลี่ยนเบรกเกอร์แล้ว');
  record('close popup: dropped pictures and note go there', ok && r.hint === 'ปล่อยเพื่อใส่ในการปิดงาน', JSON.stringify(r));
  await page.evaluate(() => closeModal('closeJobModal'));

  // 14) another popup open (settings): picture not taken, page not replaced
  await page.evaluate(() => openSettingsModal());
  const imgsBefore = await page.evaluate(() => newJobImages.length);
  r = await drop(page, '#settingsModal', { images: 1 });
  await page.waitForTimeout(400);
  record('other popup open: picture ignored but the page is not replaced', r.overAccepted && r.dropAccepted && !r.hint
    && await page.evaluate((n) => newJobImages.length === n && pendingChatImages.length === 3, imgsBefore), JSON.stringify(r));
  await page.evaluate(() => closeModal('settingsModal'));

  // 15) a drag that started inside the page (e.g. a picture in the list) is left alone
  await clearForm(page);
  r = await page.evaluate(() => {
    document.getElementById('listTitle').dispatchEvent(new DragEvent('dragstart', { bubbles: true }));
    const dt = new DataTransfer(); dt.setData('text/plain', 'X1 ภายใน');
    const d = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true });
    document.getElementById('listTitle').dispatchEvent(d);
    document.getElementById('listTitle').dispatchEvent(new DragEvent('dragend', { bubbles: true }));
    return { dropAccepted: d.defaultPrevented, details: document.getElementById('jobDetails').value };
  });
  record('drag that started inside the page is left to the browser', !r.dropAccepted && r.details === '', JSON.stringify(r));

  // 16) nothing was sent by itself
  await page.waitForTimeout(500);
  record('nothing sent by itself (only the 2 jobs sent on purpose)', mock.db.jobs.size === jobsBefore + 2 && jobsAfterSubmit === jobsBefore + 1 && mock.db.chat_messages.size === chatBefore,
    `jobs ${jobsBefore}→${mock.db.jobs.size}, chat ${chatBefore}→${mock.db.chat_messages.size}`);

  // 17) Electrical (no new-job form): empty spot → team chat
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await mock.attach(ctx2, 'B');
  const page2 = await ctx2.newPage();
  page2.on('pageerror', e => errors.push('B: ' + e.message));
  await page2.goto(mock.APP_ORIGIN + '/');
  await login(page2, 'ช่างบี', 'Electrical');
  await page2.evaluate(() => toggleLineChat(false));
  r = await drop(page2, 'header', { images: 1, text: 'หน้างานเรียบร้อย' });
  ok = await until(page2, () => isChatExpanded && pendingChatImages.length === 1 && document.getElementById('chatInput').value === 'หน้างานเรียบร้อย');
  record('electrical: dropped on an empty spot goes to team chat (phone size)', ok && r.hint === 'ปล่อยเพื่อใส่ในแชททีม', JSON.stringify(r));

  // 18) phone: many waiting pictures do not push the send button off the screen
  await page2.evaluate(() => { clearChatPendingImage(); document.getElementById('chatInput').value = ''; });
  await drop(page2, '#lineChatWidget', { images: 8 });
  await until(page2, () => pendingChatImages.length === 8);
  const fit = await page2.evaluate(() => {
    const send = document.querySelector('#lineChatWidget button[aria-label="ส่ง"]').getBoundingClientRect();
    const cancel = document.querySelector('#chatImgPreviewBar > button').getBoundingClientRect();
    return { send: send.right <= innerWidth && send.left >= 0, cancel: cancel.right <= innerWidth };
  });
  record('phone: 8 waiting pictures fit, send and cancel stay on screen', fit.send && fit.cancel, JSON.stringify(fit));
  await page2.evaluate(() => { clearChatPendingImage(); toggleLineChat(false); document.getElementById('toastContainer').innerHTML = ''; });

  // 19) send the 3 chat pictures: one message per picture in order, text with the first; other phone alerted once
  const chatBeforeSend = mock.db.chat_messages.size;
  const toastsB0 = await page2.evaluate(() => document.querySelectorAll('#toastContainer > div').length);
  await page.evaluate(() => { lastChatSentAt = 0; sendChatMessage(); });
  const cleared = await until(page, () => pendingChatImages.length === 0 && document.getElementById('chatImgPreviewBar').classList.contains('hidden') && document.getElementById('chatInput').value === '');
  ok = await until(page2, () => {
    const mine = chatMessages.filter(m => m.sender === 'แอน');
    return mine.length === 3 && mine[0].text === 'ไฟดับโซน B' && !mine[1].text && !mine[2].text && mine.every(m => m.image)
      && mine[0].timestamp < mine[1].timestamp && mine[1].timestamp < mine[2].timestamp;
  }, null, 10000);
  record('chat: 3 pictures sent as 3 messages in order, text with the first (other phone)', ok && cleared);
  for (let i = 0; i < 60 && mock.db.chat_messages.size < chatBeforeSend + 3; i++) await page.waitForTimeout(100);
  ok = mock.db.chat_messages.size === chatBeforeSend + 3;
  record('chat: 3 messages saved in the database, pictures stored as links', ok && [...mock.db.chat_messages.values()].filter(r => (r.data || r).sender === 'แอน').every(r => /^https?:/.test((r.data || r).image)),
    `${chatBeforeSend}→${mock.db.chat_messages.size}`);
  await page2.waitForTimeout(600);
  const toastsB = await page2.evaluate(() => [...document.querySelectorAll('#toastContainer > div')].map(d => d.textContent).filter(t => /แอน/.test(t)).length);
  record('other phone: one alert for the batch, not one per picture', toastsB === 1 && await page2.evaluate(() => unreadChatCount === 3), `toasts ${toastsB0}→${toastsB}`);

  // 20) send the 2 job-chat pictures: 2 notes in one save, text with the first
  await page.evaluate((id) => addPostSubmitNote(id), jobId);
  ok = await until(page2, (id) => {
    const j = jobs.find(x => x.id === id);
    const n = (j && j.notes) || [];
    return n.length === 2 && n[0].text === 'ดูรูปนี้' && n[0].image && n[1].image && !n[1].text;
  }, jobId, 10000);
  record('job chat: 2 pictures sent as 2 notes, text with the first (other phone)', ok && await page.evaluate((id) => getNotePendingImages(id).length === 0, jobId));

  // 21) the 🖼️ button picks several photos at once (team chat and a job's chat); 📸 stays one photo
  const pick = (n) => Array.from({ length: n }, (_, i) => ({ name: `pick${i}.png`, mimeType: 'image/png', buffer: pngBytes }));
  const chatPicker = page2.locator('#lineChatWidget input[type="file"]:not([capture])');
  record('team chat 🖼️ allows several photos, 📸 does not', await chatPicker.getAttribute('multiple') !== null
    && await page2.locator('#lineChatWidget input[type="file"][capture]').getAttribute('multiple') === null);
  await page2.evaluate(() => { clearChatPendingImage(); toggleLineChat(true); });
  await chatPicker.setInputFiles(pick(4));
  ok = await until(page2, () => pendingChatImages.length === 4 && document.getElementById('chatPendingCount').textContent === 'พร้อมส่ง 4 รูป');
  record('team chat 🖼️: 4 photos picked at once all wait to be sent', ok);
  await page2.evaluate(() => clearChatPendingImage());
  const notePicker = page.locator(`#jobsList > [data-job-card="${jobId}"] input[type="file"]:not([capture])`);
  record('job chat 🖼️ allows several photos', await notePicker.getAttribute('multiple') !== null);
  await notePicker.setInputFiles(pick(3));
  ok = await until(page, (id) => getNotePendingImages(id).length === 3, jobId);
  record('job chat 🖼️: 3 photos picked at once all wait to be sent', ok);
  await page.evaluate((id) => clearNotePendingImage(id), jobId);

  record('no page errors', errors.length === 0, errors.join(' | '));

  await browser.close();
  const passed = results.filter(x => x.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
