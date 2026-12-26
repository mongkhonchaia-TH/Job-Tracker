// Who has read (team chat + each job's chat). In-memory Supabase only.
const { chromium, devices } = require('playwright');
const path = require('path');
const { createMock } = require('./mock');
const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info !== '' ? '  — ' + info : ''}`);
}
const until = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const line = (page, thread) => page.evaluate(t => { const e = document.querySelector(`[data-rdline="${t}"]`); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, thread);
const lineHas = (page, thread, txt, timeout) => until(page, ([t, x]) => { const e = document.querySelector(`[data-rdline="${t}"]`); return !!e && e.textContent.includes(x); }, [thread, txt], timeout);
const send = (page, text) => page.evaluate(t => { document.getElementById('chatInput').value = t; sendChatMessage(); }, text);
const note = (page, id, text) => page.evaluate(([i, t]) => { document.getElementById('noteInput_' + i).value = t; addPostSubmitNote(i); }, [id, text]);

function seed(mock) {
  const now = Date.now();
  for (let i = 1; i <= 8; i++) {
    const createdAt = now - i * 60000;
    mock.db.jobs.set('j' + i, { id: 'j' + i, created_at: new Date(createdAt).toISOString(), data: {
      seqNumber: i, jobLabel: `ใบงานที่ ${i}`, jobMode: 'text', booth: 'B' + i, category: 'งานเพิ่มเติม', details: 'ปลั๊ก ' + i, status: 'รอรับใบงาน',
      createdBy: 'ปอน', createdByRole: 'กลุ่ม Counter', createdAt, updatedAt: createdAt, images: [], closeImages: [], notes: [], followUpCount: 0 } });
  }
}

(async () => {
  const mock = createMock({ indexPath });
  seed(mock);
  const browser = await chromium.launch();
  const errors = [];
  async function open(tag, name, role, ctxOpts, m = mock) {
    const ctx = await browser.newContext(Object.assign({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' }, ctxOpts || {}));
    await m.attach(ctx, tag);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${tag}: ${e.message}`));
    await page.goto(m.APP_ORIGIN + '/');
    await page.fill('#loginName', name);
    await page.selectOption('#loginRole', role);
    await page.locator('button.jt-go').first().evaluate(el => el.click());
    await page.waitForSelector('#appScreen:not(.hidden)');
    await until(page, () => document.querySelectorAll('#jobsList > [data-job-card]').length === 8 && isBusSubscribed);
    return page;
  }
  const phone = { ...devices['iPhone 13'] };
  delete phone.defaultBrowserType;
  const [A, B, C] = await Promise.all([
    open('A', 'ปอน', 'กลุ่ม Counter'),
    open('B', 'ช่างเอก', 'Electrical', phone),
    open('C', 'ช่างอาร์ม', 'Electrical')
  ]);
  await Promise.all([B, C].map(p => p.evaluate(() => toggleLineChat(false))));
  await until(A, () => onlineUsers.length === 3);

  // ---------- team chat ----------
  await A.evaluate(() => toggleLineChat(true));
  await send(A, 'ใครว่างไป B1');
  record('team: nobody has read yet', await lineHas(A, 'team', 'ยังไม่มีใครอ่าน'), await line(A, 'team'));
  await until(B, () => chatMessages.length === 1);
  await wait(2200);
  record('team: a closed chat does not count as read', (await line(A, 'team')).includes('ยังไม่มีใครอ่าน'));
  await B.evaluate(() => toggleLineChat(true));
  record('team: opening the chat shows the reader by name on the sender\'s screen', await lineHas(A, 'team', 'ช่างเอก'), await line(A, 'team'));
  record('team: sender\'s message says อ่านแล้ว 1', await until(A, () => [...document.querySelectorAll('#chatMessagesBox .jt-rd-n')].some(e => e.textContent === 'อ่านแล้ว 1')));
  await C.evaluate(() => toggleLineChat(true));
  record('team: second reader', await until(A, () => [...document.querySelectorAll('#chatMessagesBox .jt-rd-n')].some(e => e.textContent === 'อ่านแล้ว 2')), await line(A, 'team'));
  record('team: the other readers see it too, own name shown as คุณ', await lineHas(B, 'team', 'คุณ') && await lineHas(B, 'team', 'ช่างอาร์ม'), await line(B, 'team'));

  // who / who not
  await C.evaluate(() => toggleLineChat(false));
  await send(A, 'ข้อความที่สอง');
  await lineHas(A, 'team', 'ช่างเอก');
  await A.click('[data-rdline="team"]');
  const sheet = await A.evaluate(() => ({ open: !document.getElementById('readersModal').classList.contains('hidden'),
    yes: [...document.querySelectorAll('#readersModal [data-rd-yes]')].map(e => e.dataset.rdYes), no: [...document.querySelectorAll('#readersModal [data-rd-no]')].map(e => e.dataset.rdNo) }));
  record('sheet: who has read and who has not', sheet.open && sheet.yes.join() === 'ช่างเอก' && sheet.no.join() === 'ช่างอาร์ม', JSON.stringify(sheet));
  await C.evaluate(() => toggleLineChat(true));
  record('sheet: updates while open', await until(A, () => document.querySelectorAll('#readersModal [data-rd-yes]').length === 2 && !document.querySelector('#readersModal [data-rd-no]')));
  await A.keyboard.press('Escape');
  record('sheet: Escape closes it', await A.evaluate(() => document.getElementById('readersModal').classList.contains('hidden')));

  // scrolled up in the history, then back down
  for (let i = 0; i < 14; i++) { await send(A, 'ยาว ' + i); await wait(210); }
  await until(B, () => chatMessages.length === 16);
  await lineHas(A, 'team', 'ช่างเอก');
  await B.evaluate(() => { document.getElementById('chatMessagesBox').scrollTop = 0; });
  await send(A, 'ข้อความล่าสุด');
  await until(B, () => chatMessages.length === 17);
  await wait(2500);
  record('team: scrolled up in old messages = newest not read', !(await line(A, 'team')).includes('ช่างเอก'), await line(A, 'team'));
  await B.evaluate(() => { const b = document.getElementById('chatMessagesBox'); b.scrollTop = b.scrollHeight; });
  record('team: scrolling down to it = read', await lineHas(A, 'team', 'ช่างเอก'));
  // screen off
  await B.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); });
  await send(A, 'ตอนจอดับ');
  await until(B, () => chatMessages.length === 18);
  await wait(2500);
  record('team: app in the background = not read', !(await line(A, 'team')).includes('ช่างเอก'), await line(A, 'team'));
  await B.evaluate(() => { delete document.hidden; });
  record('team: back in the app = read', await lineHas(A, 'team', 'ช่างเอก'));
  // replying means everything before it was read, without an extra message
  const before = mock.stats.rest.filter(r => r.path === 'rpc/mark_chat_reads' && r.label === 'A').length;
  await send(A, 'ปอนตอบเอง');
  await wait(1500);
  record('own message: nothing is reported for it', mock.stats.rest.filter(r => r.path === 'rpc/mark_chat_reads' && r.label === 'A').length === before);

  // a sender whose clock runs 5 minutes fast: once read it stays read
  await A.evaluate(() => { window.__now = Date.now; Date.now = () => window.__now() + 300000; });
  await send(A, 'นาฬิกาเดินเร็ว');
  await A.evaluate(() => { Date.now = window.__now; });
  const fast1 = await lineHas(A, 'team', 'ช่างเอก');
  await A.evaluate(() => { Date.now = () => window.__now() + 120000; paintReads('team'); });
  const fast2 = await line(A, 'team');
  await A.evaluate(() => { Date.now = window.__now; });
  record('team: message from a fast clock stays read', fast1 && fast2.includes('ช่างเอก'), fast2);

  // the next sender's clock is 2 minutes slow: a message nobody has seen must not look read
  await Promise.all([B, C].map(p => p.evaluate(() => toggleLineChat(false))));
  await A.evaluate(() => { Date.now = () => window.__now() - 120000; lastChatSentAt = 0; });
  await send(A, 'นาฬิกาเดินช้า');
  await A.evaluate(() => { Date.now = window.__now; });
  await until(B, () => chatMessages[chatMessages.length - 1].text === 'นาฬิกาเดินช้า');
  await wait(500);
  record('team: message from a slow clock is last and not read yet', (await line(A, 'team')).includes('ยังไม่มีใครอ่าน'), await line(A, 'team'));
  // a photo that has not arrived yet cannot have been seen
  await B.evaluate(() => { incompleteChatIds.add(chatMessages[chatMessages.length - 1].id); toggleLineChat(true); });
  await wait(2500);
  const early = await line(A, 'team');
  await B.evaluate(() => incompleteChatIds.clear());
  record('team: photo still on its way = not read, then read', !early.includes('ช่างเอก') && await lineHas(A, 'team', 'ช่างเอก'), early);

  // ---------- job chat ----------
  // someone sits at the computer (mouse used just now) and looks at the end of the list / at one job
  const lookAt = (page, id) => page.evaluate((id) => { deviceUsedAt = performance.now(); if (isChatExpanded) toggleLineChat(false); if (id) (document.querySelector(`[data-job-card="${id}"] [data-rdline]`) || document.querySelector(`[data-job-card="${id}"]`)).scrollIntoView({ block: 'center', behavior: 'instant' }); else scrollTo({ top: 0, behavior: 'instant' }); }, id);
  await Promise.all([A, B, C].map(p => p.evaluate(() => toggleLineChat(false))));
  await lookAt(A, 'j8');
  await lookAt(C, null);
  await B.evaluate(() => window.scrollTo(0, 0));
  await note(A, 'j8', 'ลูกค้ารอที่บูธ');
  await until(B, () => (jobs.find(j => j.id === 'j8').notes || []).length === 1);
  await wait(2200);
  record('job: a card further down the phone\'s list is not read', (await line(A, 'j8')) === 'ยังไม่มีใครอ่าน', await line(A, 'j8'));
  await B.evaluate(() => { document.getElementById('settingsModal').classList.remove('hidden'); });
  await B.evaluate(() => scrollJobCardIntoView ? document.querySelector('[data-job-card="j8"] [data-rdline]').scrollIntoView({ block: 'center' }) : 0);
  await wait(600);
  await B.evaluate(() => document.querySelector('[data-job-card="j8"] [data-rdline]').scrollIntoView({ block: 'center' }));
  await wait(2500);
  record('job: covered by a popup = not read', (await line(A, 'j8')) === 'ยังไม่มีใครอ่าน', await line(A, 'j8'));
  await B.evaluate(() => closeModal('settingsModal'));
  record('job: on screen = read, by name', await lineHas(A, 'j8', 'ช่างเอก'), await line(A, 'j8'));
  record('job: a computer that shows other jobs (this one is further down) = not a reader', !(await line(A, 'j8')).includes('ช่างอาร์ม'));
  record('phone card shows the line only, not a count on every message', await B.evaluate(() => [...document.querySelectorAll('#jobsList .jt-rd-n')].every(e => getComputedStyle(e).display === 'none')));
  // reads never rebuild a card (typing and scrolling stay)
  await A.evaluate(() => { const c = document.querySelector('[data-job-card="j8"]'); c.__keep = 1; const i = document.getElementById('noteInput_j8'); i.focus(); i.value = 'กำลังพิมพ์'; });
  await lookAt(C, 'j8');
  await lineHas(A, 'j8', 'ช่างอาร์ม');
  record('job: a new reader updates the line without rebuilding the card', await A.evaluate(() => document.querySelector('[data-job-card="j8"]').__keep === 1 && document.activeElement.id === 'noteInput_j8' && document.getElementById('noteInput_j8').value === 'กำลังพิมพ์'), await line(A, 'j8'));
  // the line looks the same after the card is rebuilt by an unrelated change
  await A.evaluate(() => { document.getElementById('noteInput_j8').value = ''; acceptJob && 0; optimisticUpdateJob('j8', d => { d.booth = 'B88'; return d; }, 'edit'); });
  await until(A, () => !document.querySelector('[data-job-card="j8"]').__keep);
  record('job: line survives a rebuilt card', (await line(A, 'j8')).includes('ช่างเอก'), await line(A, 'j8'));
  await note(A, 'j8', 'ข้อความสอง');
  await lineHas(A, 'j8', 'ช่างเอก');
  record('job: the second message is read too; the computer shows the line only, like a phone', await until(A, () => [...document.querySelectorAll('[data-job-card="j8"] .jt-rd-n')].length === 2 && [...document.querySelectorAll('[data-job-card="j8"] .jt-rd-n')].every(e => e.textContent === 'อ่านแล้ว 2' && getComputedStyle(e).display === 'none')));

  // ---------- kept in the database ----------
  await until(A, () => pendingReads.size === 0);
  await A.reload();
  await until(A, () => document.querySelectorAll('#jobsList > [data-job-card]').length === 8);
  await lookAt(A, 'j8');
  record('after a reload the readers are still there', await lineHas(A, 'j8', 'ช่างเอก') && await lineHas(A, 'j8', 'ช่างอาร์ม'), await line(A, 'j8'));
  const hi = mock.db.chat_reads.get('j8|ช่างเอก').upto;
  await B.evaluate(() => sb.rpc('mark_chat_reads', { p_name: 'ช่างเอก', p_role: 'Electrical', p_reads: { j8: 1 } }));
  await A.evaluate(() => { applyChatReads('ช่างเอก', 'Electrical', { j8: 1 }, Date.now()); });
  record('an old device cannot take a read back', mock.db.chat_reads.get('j8|ช่างเอก').upto === hi && (await line(A, 'j8')).includes('ช่างเอก'));

  // offline reader: reported once the network is back
  await lookAt(C, null);
  await C.context().setOffline(true);
  await wait(300);
  await C.evaluate(() => { const j = jobs.find(x => x.id === 'j2'); j.notes = [{ sender: 'ปอน', role: 'กลุ่ม Counter', avatar: '', text: 'ออฟไลน์', time: '10:00' }]; j.updatedAt = Date.now(); scheduleRenderJobs(true); });
  await wait(300);
  await lookAt(C, 'j2');
  await until(C, () => myReadUpto('j2') === 1);
  await wait(1800);
  const during = mock.db.chat_reads.has('j2|ช่างอาร์ม');
  await C.context().setOffline(false);
  let sent = false;
  for (let i = 0; i < 80 && !sent; i++) { sent = mock.db.chat_reads.has('j2|ช่างอาร์ม'); if (!sent) await wait(200); }
  record('read while offline is reported when the network returns', !during && sent);

  // more rows than one answer can hold (1,000): the oldest reader is still found
  const oldRow = [...mock.db.chat_reads.values()].find(r => r.thread === 'j8' && r.name === 'ช่างอาร์ม');
  oldRow.updated_at = 5;
  for (let i = 0; i < 1500; i++) mock.db.chat_reads.set('x|' + i, { thread: 'x' + (i % 100), name: 'คน' + i, role: '', upto: 1, updated_at: 1000 + i });
  const F = await open('F', 'ฟ้า', 'กลุ่ม Counter');
  record('over 1,000 saved reads: older readers are not lost', await until(F, () => readsLoaded && !!chatReads.get('j8')?.get('ช่างอาร์ม')) && await lineHas(F, 'j8', 'ช่างอาร์ม'), await line(F, 'j8'));
  await F.context().close();
  for (let i = 0; i < 1500; i++) mock.db.chat_reads.delete('x|' + i);

  // same person on two devices counts once
  const B2 = await open('B2', 'ช่างเอก', 'Electrical');
  await lookAt(B2, 'j8');
  await wait(2000);
  record('one person on two devices is one reader', await until(A, () => [...document.querySelectorAll('[data-job-card="j8"] .jt-rd-n')].every(e => e.textContent === 'อ่านแล้ว 2')) && await B2.evaluate(() => myReadUpto('j8') === 2));
  record('names are escaped', await A.evaluate(() => { applyChatReads('<img src=x onerror=window.__x=1>', 'x', { j8: 2 }, Date.now()); return new Promise(r => setTimeout(() => r(!window.__x && !document.querySelector('[data-rdline] img[src="x"]')), 400)); }));
  record('a broken payload is ignored', await A.evaluate(() => { try { applyChatReads(null, null, null); applyChatReads('x', 'y', { j8: 'abc', team: -5, k: {} }); applyChatReads('x', 'y', 'zz'); return true; } catch (e) { return false; } }));

  // many cards read in one go = one report
  const c0 = mock.stats.rest.filter(r => r.path === 'rpc/mark_chat_reads' && r.label === 'C').length;
  await A.evaluate(() => { ['j3', 'j4', 'j5'].forEach(i => { document.getElementById('noteInput_' + i).value = 'หวัดดี'; addPostSubmitNote(i); }); });
  await until(C, () => ['j3', 'j4', 'j5'].every(i => jobs.find(j => j.id === i).notes.length === 1));
  await C.evaluate(() => { ['j3', 'j4', 'j5'].forEach(i => markThreadRead(i, 1)); });
  await wait(3500);
  const c1 = mock.stats.rest.filter(r => r.path === 'rpc/mark_chat_reads' && r.label === 'C').length;
  record('several chats read together go out in one report', c1 - c0 === 1, c1 - c0);

  // read in the first second, before the other people online are known: still announced live
  await C.evaluate(() => { window.__on = onlineUsers; onlineUsers = []; markThreadRead('j6', 1); flushChatReads(); onlineUsers = window.__on; });
  record('read before the online list is ready still reaches the others live', await until(A, () => !!chatReads.get('j6')?.get('ช่างอาร์ม'), null, 3000));

  // a job from before this was recorded: the sheet does not accuse anyone
  record('sheet: unknown history lists no "not read" names', await A.evaluate(() => { const s = readsSince; readsSince = Date.now(); openReaders('j8'); const n = document.querySelectorAll('#readersModal [data-rd-no]').length, y = document.querySelectorAll('#readersModal [data-rd-yes]').length; readsSince = s; closeModal('readersModal'); return n === 0 && y > 0; }));

  // reset
  await A.evaluate(() => sb.rpc('reset_all_workspace_data', { p_pin: '9999' }));
  await A.evaluate(() => { broadcastEvent('jobs_reset', { resetAt: Date.now() }); setLastResetEpoch(Date.now()); return clearLocalWorkspaceState(); });
  record('reset clears the readers', await until(B, () => chatReads.size === 0) && await A.evaluate(() => chatReads.size === 0 && getComputedStyle(document.querySelector('[data-rdline="team"]')).display === 'none'));

  // ---------- database without the new table ----------
  const m2 = createMock({ indexPath });
  seed(m2);
  m2.setReadsAvailable(false);
  const [D, E] = await Promise.all([open('D', 'ปอน', 'กลุ่ม Counter', null, m2), open('E', 'ช่างเอก', 'Electrical', null, m2)]);
  await until(D, () => onlineUsers.length === 2);
  await D.evaluate(() => toggleLineChat(true));
  await E.evaluate(() => toggleLineChat(false));
  await send(D, 'ทดสอบ');
  await wait(1200);
  record('old database: does not claim nobody has read', !(await line(D, 'team')).includes('ยังไม่มีใครอ่าน'), await line(D, 'team'));
  await E.evaluate(() => toggleLineChat(true));
  record('old database: still works live', await lineHas(D, 'team', 'ช่างเอก'));
  await send(D, 'ทดสอบ 2');
  await wait(2500);
  record('old database: stops asking after the first refusal', m2.stats.rest.filter(r => /chat_reads/.test(r.path) && r.label === 'E').length <= 3, m2.stats.rest.filter(r => /chat_reads/.test(r.path) && r.label === 'E').length);

  record('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  const ok = results.filter(r => r.ok).length;
  console.log(`\n${ok}/${results.length} passed`);
  process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
