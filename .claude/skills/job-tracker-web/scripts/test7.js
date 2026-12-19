// Sharing a job from LINE into "ส่งใบงานใหม่": paste into the details box, the "วางจาก LINE" button,
// the Android share menu (POST through the service worker), sharing before login, non-Counter users,
// replacing a half-filled form, and that nothing is ever sent by itself. In-memory Supabase only.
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

const SAMPLE1 = 'HA 11 เพิ่มปลั๊ก 5A จำนวน 2 ตัวค่ะ ลูกค้าชี้จุดติดตั้งหน้างานค่ะ @AlnicoZ895';
const SAMPLE2 = 'บูธ HA5 รบกวนเก็บเบรกเกอร์ 15A/S (L) ลงให้ก่อนนะคะ ลูกค้าต้องการย้ายตำแหน่งไปใช้ที่อื่น ค่ะแต่ยังไม่ได้ตัดสินใจว่าจะย้ายไปที่ไหน @AlnicoZ895';
const SAMPLE3 = 'JK45 นัดติดตั้งอุปกรณ์ตอนบ่ายสามห้าสิบค่ะ';

async function login(page, name, roleValue) {
  // after a logout the page shows "welcome back" with the remembered person; tap "ไม่ใช่ฉัน" to type a name
  if (await page.locator('#loginSwitchBtn').isVisible()) await page.locator('#loginSwitchBtn').click();
  await page.fill('#loginName', name);
  await page.selectOption('#loginRole', roleValue);
  await page.locator('button.jt-go').first().evaluate(el => el.click());
  await page.waitForSelector('#appScreen:not(.hidden)');
}
const form = (page) => page.evaluate(() => ({
  booth: document.getElementById('jobBooth').value,
  category: document.getElementById('jobCategory').value,
  date: document.getElementById('jobScheduleDate').value,
  time: document.getElementById('jobScheduleTime').value,
  details: document.getElementById('jobDetails').value,
  hint: document.getElementById('parsedHint').classList.contains('hidden') ? '' : document.getElementById('parsedHint').textContent,
  mode: currentJobMode,
  images: newJobImages.length,
  boothMarked: document.getElementById('jobBooth').classList.contains('ring-sky-400')
}));
const pasteText = (page, text) => page.evaluate((t) => {
  const ta = document.getElementById('jobDetails');
  const dt = new DataTransfer();
  dt.setData('text/plain', t);
  ta.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
}, text);
const clearForm = (page) => page.evaluate(() => {
  ['jobBooth', 'jobDetails', 'jobScheduleTime'].forEach(id => { document.getElementById(id).value = ''; });
  newJobImages = []; renderImagePreviews('new'); endLineFill(); clearDraftForm();
  document.getElementById('parsedHint').classList.add('hidden');
});
// the Android share menu: a POST to ./share-target the way the phone sends it
const shareFromAndroid = (page, { text = '', png = false }) => page.evaluate(async ({ text, png }) => {
  const f = document.createElement('form');
  f.method = 'POST'; f.action = './share-target'; f.enctype = 'multipart/form-data';
  const t = document.createElement('input'); t.name = 'text'; t.value = text; f.appendChild(t);
  if (png) {
    const c = document.createElement('canvas'); c.width = 40; c.height = 30;
    const g = c.getContext('2d'); g.fillStyle = '#c0392b'; g.fillRect(0, 0, 40, 30);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    const input = document.createElement('input'); input.type = 'file'; input.name = 'media';
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'line.png', { type: 'image/png' })); input.files = dt.files;
    f.appendChild(input);
  }
  document.body.appendChild(f);
  f.submit();
}, { text, png });
const lastToast = (page) => page.evaluate(() => [...document.querySelectorAll('#toastContainer > div')].map(d => d.textContent).join(' | '));

(async () => {
  const mock = createMock({ indexPath });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await mock.attach(ctx, 'A');
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: mock.APP_ORIGIN });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(mock.APP_ORIGIN + '/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await login(page, 'แอน', 'กลุ่ม Counter');
  const today = await page.evaluate(() => getTodayLocalISO());
  const jobsBefore = mock.db.jobs.size;
  const boothRadius = await page.evaluate(() => getComputedStyle(document.getElementById('jobBooth')).borderTopLeftRadius); // the field's normal look

  // 1) paste a LINE appointment into the empty details box
  await pasteText(page, SAMPLE3);
  let f = await form(page);
  record('paste: appointment filled (JK45, นัดหมาย, today 15:50)', f.booth === 'JK45' && f.category === 'งานนัดหมาย' && f.date === today
    && f.time === '15:50' && f.details === SAMPLE3 && f.mode === 'text' && /กรอกจาก LINE/.test(f.hint) && f.boothMarked, JSON.stringify(f));
  await page.waitForTimeout(500);
  record('paste: nothing is sent by itself', mock.db.jobs.size === jobsBefore, `${mock.db.jobs.size}`);

  // 2) typing more doesn't let the old detector overwrite the time (it reads บ่ายสามห้าสิบ as 15:00)
  await page.locator('#jobDetails').press('End');
  await page.locator('#jobDetails').type(' ลูกค้ารออยู่');
  f = await form(page);
  record('typing more keeps what LINE filled', f.time === '15:50' && f.category === 'งานนัดหมาย' && /ลูกค้ารออยู่$/.test(f.details), JSON.stringify(f));

  // 3) the sender corrects a field, then sends
  await page.fill('#jobBooth', 'JK46');
  f = await form(page);
  const unmarked = !f.boothMarked && await page.evaluate((r) => getComputedStyle(document.getElementById('jobBooth')).borderTopLeftRadius === r, boothRadius);
  await page.click('#submitJobBtn');
  const saved = await (async () => {
    for (let i = 0; i < 60; i++) {
      const j = [...mock.db.jobs.values()].map(r => r.data).find(d => d.booth === 'JK46');
      if (j) return j;
      await page.waitForTimeout(100);
    }
    return null;
  })();
  f = await form(page);
  record('edited and sent: job saved with the correction', unmarked && saved && saved.category === 'งานนัดหมาย' && saved.scheduledTime === '15:50'
    && saved.details === SAMPLE3 + ' ลูกค้ารออยู่' && f.details === '' && f.hint === '', JSON.stringify(saved && { b: saved.booth, c: saved.category, t: saved.scheduledTime }));

  // 4) the "วางจาก LINE" button reads what was copied
  await page.evaluate((t) => navigator.clipboard.writeText(t), SAMPLE1);
  await page.click('#pasteLineBtn');
  await until(page, () => document.getElementById('jobBooth').value === 'HA11', null, 3000);
  f = await form(page);
  record('button: HA11, งานเพิ่มเติม, mention removed', f.booth === 'HA11' && f.category === 'งานเพิ่มเติม' && f.time === ''
    && f.details === SAMPLE1.replace(' @AlnicoZ895', '') && f.mode === 'text', JSON.stringify(f));

  // 5) a half-filled form asks first; "cancel" keeps it, "OK" replaces it
  await page.evaluate((t) => navigator.clipboard.writeText(t), SAMPLE2);
  let asked = '';
  page.once('dialog', d => { asked = d.message(); d.dismiss(); });
  await page.click('#pasteLineBtn');
  await page.waitForTimeout(200);
  f = await form(page);
  const kept = f.booth === 'HA11';
  page.once('dialog', d => d.accept());
  await page.click('#pasteLineBtn');
  await page.waitForTimeout(200);
  f = await form(page);
  record('half-filled form: asks, cancel keeps, OK replaces (HA5, งานแก้ไข)', /แทนที่/.test(asked) && kept && f.booth === 'HA5' && f.category === 'งานแก้ไข', `${asked} ${JSON.stringify(f)}`);

  // 6) Android share menu, text only
  await clearForm(page);
  await shareFromAndroid(page, { text: SAMPLE1 });
  const sharedText = await until(page, () => document.getElementById('jobBooth') && document.getElementById('jobBooth').value === 'HA11', null, 10000);
  f = await form(page);
  const url1 = await page.evaluate(() => location.search);
  record('Android share (text): app opens with the form filled', sharedText && f.category === 'งานเพิ่มเติม' && f.mode === 'text' && !/share/.test(url1), `${url1} ${JSON.stringify(f)}`);

  // 7) Android share menu, a photo -> photo job, photo attached, nothing read from it
  await clearForm(page);
  await shareFromAndroid(page, { png: true });
  const sharedPhoto = await until(page, () => typeof newJobImages !== 'undefined' && newJobImages.length === 1, null, 10000);
  f = await form(page);
  const btnText = await page.textContent('#submitJobBtn');
  record('Android share (photo): photo mode, 1 photo attached', sharedPhoto && f.mode === 'photo' && f.booth === '' && /รูปภาพ/.test(btnText) && /แนบรูป 1 รูป/.test(f.hint), `${btnText} ${JSON.stringify(f)}`);
  record('photo share: nothing sent by itself', mock.db.jobs.size === jobsBefore + 1, `${mock.db.jobs.size}`);
  let dialogShown = false;
  page.once('dialog', d => { dialogShown = true; d.dismiss(); });
  await pasteText(page, SAMPLE1);
  await page.waitForTimeout(200);
  f = await form(page);
  record('photo mode: pasting a caption stays a normal paste', !dialogShown && f.mode === 'photo' && f.images === 1 && f.booth === '', JSON.stringify(f));
  page.removeAllListeners('dialog');

  // 8) shared while logged out -> filled right after login
  await clearForm(page);
  await page.evaluate(() => handleLogout());
  await page.waitForSelector('#appScreen.hidden', { state: 'attached' }).catch(() => {});
  await shareFromAndroid(page, { text: SAMPLE2 });
  await page.waitForLoadState('load');
  await page.waitForSelector('#loginScreen:not(.hidden)');
  await login(page, 'แอน', 'กลุ่ม Counter');
  const afterLogin = await until(page, () => document.getElementById('jobBooth').value === 'HA5', null, 6000);
  f = await form(page);
  record('shared before login: filled after login', afterLogin && f.category === 'งานแก้ไข', JSON.stringify(f));

  // 9) Electrical can't create jobs: told so, nothing changes
  await clearForm(page);
  await page.evaluate(() => handleLogout());
  await page.waitForSelector('#loginScreen:not(.hidden)');
  await login(page, 'ก๊อฟ', 'Electrical');
  await page.evaluate((t) => applyLineShare({ text: t, files: [] }), SAMPLE1);
  await page.waitForTimeout(300);
  f = await form(page);
  record('Electrical: told only Counter can send, form untouched', /เฉพาะกลุ่ม Counter/.test(await lastToast(page)) && f.booth === '' && f.details === '', JSON.stringify(f));

  // 10) manifest offers the share menu
  const manifest = await page.evaluate(async () => (await fetch('manifest.webmanifest')).json());
  const st = manifest.share_target || {};
  record('manifest: app appears in the share menu (text + photos)', st.action === './share-target' && st.method === 'POST'
    && st.enctype === 'multipart/form-data' && st.params?.text === 'text' && st.params?.files?.[0]?.name === 'media', JSON.stringify(st));

  record('no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
  await browser.close();
  await mock.close?.();
  const passed = results.filter(r => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
