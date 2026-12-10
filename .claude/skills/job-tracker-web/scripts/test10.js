// Team-chat stickers: tray opens, a tapped sticker reaches the other device live and after reload, the database keeps
// only the sticker name plus a fallback text (no image data), a typed draft is kept, and unknown sticker names fall back
// to text. In-memory Supabase only.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { createMock } = require('./mock');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const repoDir = path.dirname(indexPath);
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}
const until = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);

async function device(browser, mock, name, role, label, viewport) {
  const ctx = await browser.newContext({ viewport });
  await mock.attach(ctx, label);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(mock.APP_ORIGIN + '/');
  await page.fill('#loginName', name);
  await page.selectOption('#loginRole', role);
  await page.locator('button:has-text("เข้าสู่ระบบ")').first().evaluate(el => el.click());
  await page.waitForSelector('#appScreen:not(.hidden)');
  return { ctx, page, errors };
}

(async () => {
  const mock = createMock({ indexPath });
  const browser = await chromium.launch();

  // every sticker in the list has its file, and every file is in the list
  const A = await device(browser, mock, 'ก๊อฟ', 'Electrical', 'A', { width: 390, height: 844 });
  const ids = await A.page.evaluate(() => STICKERS.map(s => s.id));
  const files = fs.readdirSync(path.join(repoDir, 'stickers')).filter(f => f.endsWith('.svg')).map(f => f.replace(/\.svg$/, ''));
  const missing = ids.filter(id => !files.includes(id));
  const extra = files.filter(f => !ids.includes(f));
  record('every sticker has its file and every file is listed', ids.length === 18 && !missing.length && !extra.length,
    `${ids.length} listed; missing ${missing.join(',') || '-'}; unlisted ${extra.join(',') || '-'}`);

  const B = await device(browser, mock, 'แอน', 'กลุ่ม Counter', 'B', { width: 1280, height: 900 });

  // A (phone) opens the chat and the sticker tray
  await A.page.evaluate(() => toggleLineChat(true));
  await A.page.click('#chatStickerBtn');
  const trayOk = await until(A.page, () => {
    const imgs = [...document.querySelectorAll('#chatStickerGrid img')];
    return !document.getElementById('chatStickerTray').classList.contains('hidden') && imgs.length === STICKERS.length;
  });
  record('sticker button opens a tray with all stickers', trayOk);
  const loaded = await until(A.page, () => [...document.querySelectorAll('#chatStickerGrid img')].every(i => i.complete && i.naturalWidth > 0), null, 10000);
  record('all sticker pictures load', loaded);

  // the tray fits on the phone screen and does not cover the send button
  const fit = await A.page.evaluate(() => {
    const t = document.getElementById('chatStickerTray').getBoundingClientRect();
    const send = document.querySelector('#lineChatWidget button[aria-label="ส่ง"]').getBoundingClientRect();
    return { ok: t.left >= 0 && t.right <= innerWidth + 0.5 && t.top >= 0 && send.bottom <= innerHeight + 0.5 && send.top >= t.bottom - 0.5, t: [t.top, t.bottom], send: [send.top, send.bottom], h: innerHeight };
  });
  record('tray fits on the phone and leaves the input bar visible', fit.ok, JSON.stringify(fit));

  // B has its chat collapsed, so a new message shows a notification there
  await B.page.evaluate(() => toggleLineChat(false));

  // a half-typed message stays when a sticker is sent
  await A.page.fill('#chatInput', 'ร่างข้อความ');
  await A.page.click('#chatStickerGrid button[title="ชาร์จแบตอยู่"]');
  record('tray closes after choosing a sticker', await until(A.page, () => document.getElementById('chatStickerTray').classList.contains('hidden')));
  record('typed draft is kept', (await A.page.inputValue('#chatInput')) === 'ร่างข้อความ');
  record('sender sees the sticker picture (no text bubble)', await until(A.page, () => {
    const img = document.querySelector('#chatMessagesBox img[src="stickers/charging.svg"]');
    return img && !img.closest('#chatMessagesBox > div').textContent.includes('(สติ๊กเกอร์)');
  }));

  // B receives it live
  record('other device shows the sticker live', await until(B.page, () => !!document.querySelector('#chatMessagesBox img[src="stickers/charging.svg"]')));
  const toastOk = await until(B.page, () => document.getElementById('toastContainer').textContent.includes('(สติ๊กเกอร์) ชาร์จแบตอยู่'), null, 4000);
  const bToast = await B.page.evaluate(() => document.getElementById('toastContainer').textContent);
  record('other device notification names the sticker', toastOk, bToast.slice(0, 120));
  await B.page.evaluate(() => toggleLineChat(true));

  // stored row: sticker name + fallback text, no image
  const ok = await (async () => { for (let i = 0; i < 80; i++) { if ([...mock.db.chat_messages.values()].some(r => r.data?.sticker === 'charging')) return true; await new Promise(r => setTimeout(r, 50)); } return false; })();
  const row = [...mock.db.chat_messages.values()].find(r => r.data?.sticker === 'charging');
  record('database keeps only the sticker name and fallback text', ok && row.data.text === '(สติ๊กเกอร์) ชาร์จแบตอยู่' && !row.data.image,
    JSON.stringify(row && { text: row.data.text, image: row.data.image, sticker: row.data.sticker }));

  // after reload (from the database) it is still a sticker
  await B.page.reload();
  await B.page.waitForSelector('#appScreen:not(.hidden)');
  record('sticker is still a sticker after reload', await until(B.page, () => !!document.querySelector('#chatMessagesBox img[src="stickers/charging.svg"]'), null, 10000));

  // an unknown sticker name (e.g. removed later) shows its fallback text instead of a broken picture
  const id = 'msg_unknown_sticker';
  mock.db.chat_messages.set(id, { id, data: { sender: 'ระบบ', role: 'Electrical', text: '(สติ๊กเกอร์) แบบเก่า', sticker: 'no-such', timestamp: Date.now(), image: '', avatar: '' }, created_at: mock.nextCreatedAt() });
  await B.page.evaluate(() => fetchChatMessages(false, true));
  record('unknown sticker shows its fallback text', await until(B.page, () => document.getElementById('chatMessagesBox').textContent.includes('(สติ๊กเกอร์) แบบเก่า') && !document.querySelector('#chatMessagesBox img[src="stickers/no-such.svg"]')));

  // ordinary text messages still work
  await A.page.fill('#chatInput', 'ข้อความปกติ');
  await A.page.evaluate(() => { lastChatSentAt = 0; sendChatMessage(); });
  record('ordinary text message still sends', await until(B.page, () => document.getElementById('chatMessagesBox').textContent.includes('ข้อความปกติ')));

  record('no page errors', A.errors.length === 0 && B.errors.length === 0, [...A.errors, ...B.errors].join(' | '));
  await browser.close();
  const passed = results.filter(r => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
