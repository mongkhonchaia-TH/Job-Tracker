// 3D hall ("ฮอลล์ 3D"): the button, the empty hall, setting up an event (PIN checked by the database, DXF + Excel),
// real jobs at their booths, live updates between devices, opening a job, the phone's Back button, the real pit,
// editing the plan (two people at once), reset, failed loading. Made-up event files, in-memory Supabase only.
const { chromium } = require('playwright');
const path = require('path');
const { createMock } = require('./mock');
const { sampleFiles } = require('./hall-sample');

const indexPath = path.resolve(process.argv[2] || path.join(__dirname, '../../../../index.html'));
const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info && !ok ? '  — ' + info : ''}`);
}
const until = (page, fn, arg, timeout = 15000) => page.waitForFunction(fn, arg, { timeout, polling: 100 }).then(() => true, () => false);
const PANE = '.pane:not(.ghost)';

function seed(mock) {
  const now = Date.now(), min = 60000;
  [
    { id: 'j1', booth: 'M1', det: 'ปลั๊กไม่มีไฟ\nฝั่งซ้ายของบูธ', ago: 5 },
    { id: 'j2', booth: 'N02', st: 'กำลังทำ', det: 'ย้ายตู้ไฟ', ago: 12, acc: 'ช่างหนุ่ม' },
    { id: 'j3', booth: 'M01', cat: 'งานเร่งด่วน', det: 'ไฟดับทั้งบูธ', ago: 50 },
    { id: 'j4', booth: 'R05.1', st: 'งานเสร็จแล้ว', det: 'ติดสปอตไลท์', ago: 90, acc: 'ช่างเอก' },
    { id: 'j5', booth: 'ZZ9', det: 'ขอปลั๊กเพิ่ม', ago: 8 },
    { id: 'j6', booth: 'P03', st: 'ยกเลิกใบงาน', det: 'ลูกค้ายกเลิกแล้ว', ago: 60 },
    { id: 'j7', booth: '', det: 'บูธ Q04 ไฟกะพริบ <i>x</i>', ago: 3 }
  ].forEach((r, i) => {
    const createdAt = now - r.ago * min;
    const data = { seqNumber: i + 1, jobLabel: `ใบงานที่ ${i + 1}`, jobMode: 'text', booth: r.booth, category: r.cat || 'งานทั่วไป', details: r.det, scheduledDate: '', scheduledTime: '',
      status: r.st || 'รอรับใบงาน', createdBy: 'มายด์', createdByRole: 'กลุ่ม Counter', createdAt, updatedAt: createdAt + min, images: [], closeImages: [], followUpCount: 0, notes: [] };
    if (r.acc) { data.acceptedBy = r.acc; data.acceptedAt = createdAt + 2 * min; }
    if (r.st === 'งานเสร็จแล้ว') { data.completedBy = r.acc; data.completedAt = createdAt + 20 * min; }
    if (r.st === 'ยกเลิกใบงาน') { data.cancelledBy = 'มายด์'; data.cancelledAt = createdAt + 5 * min; }
    mock.db.jobs.set(r.id, { id: r.id, data, created_at: new Date(createdAt).toISOString() });
  });
}

(async () => {
  const mock = createMock({ indexPath }); seed(mock); const files = sampleFiles();
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const errors = [];
  async function open(tag, name, role, phone, cards = 7) {
    const ctx = await browser.newContext({ serviceWorkers: 'block', ...(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1360, height: 800 } }) });
    await mock.attach(ctx, tag); const page = await ctx.newPage(); page.asked = []; page.on('request', r => page.asked.push(r.url())); page.setDefaultTimeout(15000);
    page.on('pageerror', e => errors.push(`${tag}: ${e.message}`));
    await page.goto(mock.APP_ORIGIN + '/'); await page.fill('#loginName', name); await page.selectOption('#loginRole', role);
    await page.locator('button.jt-go').first().evaluate(el => el.click()); await page.waitForSelector('#appScreen:not(.hidden)');
    await until(page, n => document.querySelectorAll('#jobsList > [data-job-card]').length >= n, cards); return page;
  }
  const hall = async page => { await page.locator('#btnHall3d').evaluate(b => b.click()); const el = await page.waitForSelector('#hallView iframe', { state: 'attached' }), f = await el.contentFrame(); const ok = await f.waitForSelector('body.ready', { timeout: 30000 }).then(() => true, () => false); await until(page, () => !document.getElementById('hallLoading').offsetParent, null, 3000); return ok ? f : null; };
  const shown = page => page.evaluate(() => !document.getElementById('hallView').hidden);
  const pane = f => f.evaluate(P => [...document.querySelectorAll(P)].map(e => e.innerText).join('\n'), PANE);
  const dots = f => f.evaluate(() => Object.fromEntries([...document.querySelectorAll('.tag')].map(t => [t.dataset.tag, t.className.replace('tag', '').trim() + ' ' + t.innerText])));
  // jobs tapped the way a finger does it: on the visible row
  const tapJob = (f, id) => f.evaluate(([P, id]) => { const r = [...document.querySelectorAll(`${P} [data-j="${id}"]`)].find(e => e.offsetParent); if (r) r.click(); return !!r; }, [PANE, id]);

  // ---------- button and empty hall ----------
  const A = await open('A', 'ปอน', 'กลุ่ม Counter', true);
  const seen = p => p.evaluate(() => { const b = document.getElementById('btnHall3d'); if (!b) return false; const r = b.getBoundingClientRect(); return r.width > 40 && r.height >= 34 && r.left >= 0 && r.right <= innerWidth; });
  record('phone: the hall button is on the page', await seen(A));
  if (!await seen(A)) { console.log('0/1 passed'); await browser.close(); process.exit(1); }
  record('nothing of the hall is downloaded before the button is pressed', !A.asked.some(u => /\/hall\/|vendor\/(three|xlsx|libredwg)/.test(u)));
  let a = await hall(A);
  record('hall opens', !!a);
  record('the work page is out of reach while the hall is open', await A.evaluate(() => document.getElementById('appScreen').inert && document.getElementById('lineChatWidget').inert));
  record('no plan yet: says so and offers the setup', /ยังไม่มีแปลนของงานนี้/.test(await pane(a)) && !!await a.$(`${PANE} [data-a=setup]`));
  record('the DWG and Excel libraries are not downloaded for looking', !A.asked.some(u => /vendor\/(xlsx|libredwg)/.test(u)));

  // ---------- setup ----------
  await a.click(`${PANE} [data-a=setup]`); await a.fill('#pin', '1234'); await a.click('#dlg .go');
  record('wrong PIN is refused by the database', await until(a, () => /รหัสไม่ถูก/.test(document.querySelector('#pinm').textContent)) && await a.evaluate(() => document.getElementById('setup').hidden));
  mock.setPinLocked(true); await a.fill('#pin', '9999'); await a.click('#dlg .go');
  record('too many wrong PINs: says to wait', await until(a, () => /ล็อกไว้ 10 นาที/.test(document.querySelector('#pinm').textContent))); mock.setPinLocked(false);
  await a.fill('#pin', '9999'); await a.click('#dlg .go');
  record('right PIN opens the file step', await until(a, () => !document.getElementById('setup').hidden && document.getElementById('setup').dataset.step === 'files'));
  await a.setInputFiles('[data-slot=plan]', files.plan); await until(a, () => Setup.state.f.plan.ok, null, 30000);
  await A.evaluate(() => openFromNotification({ jobId: 'j2' })); await A.waitForTimeout(300);
  record('a tapped notification does not throw away the first file', await shown(A) && await a.evaluate(() => !document.getElementById('setup').hidden && !!Setup.state.f.plan.ok).catch(() => false));
  await a.setInputFiles('[data-slot=xls]', files.xls);
  record('plan and Excel are read and matched', await until(a, () => document.getElementById('setup').dataset.step === 'check', null, 30000), await a.evaluate(() => document.querySelector('#sbody').innerText.slice(0, 300)));
  await a.fill('#sname', 'งานทดสอบ <b>1</b>'); await a.click('[data-s=save]');
  record('saved: the event opens in the hall', await until(a, () => document.getElementById('setup').hidden && window.Hall && Hall.BOOTHS.length > 80, null, 20000));
  const row = mock.db.event_plans.get('plan'), plan = row && row.data, ev = plan && plan.ev;
  const at = n => ev && ev.booths.find(b => b.n === n), T = files.truth;
  record('stored: name, booths at the right places', plan && plan.name === 'งานทดสอบ <b>1</b>' && ['M01', 'N02', 'R05.1'].every(at) && Math.abs((at('N02').x - at('M01').x) - (T.N02[0] - T.M01[0])) < .3 && Math.abs(Math.abs(at('N02').y - at('M01').y) - Math.abs(T.N02[1] - T.M01[1])) < .3);
  record('only the booth list goes to the database, not the files', plan && JSON.stringify(plan).length < 60000 && !/LWPOLYLINE|SECTION/.test(JSON.stringify([...mock.planDrafts.values()])));
  record('a name with < > is shown as text', await a.evaluate(() => /<b>1<\/b>/.test(document.getElementById('ttl').textContent)));

  // ---------- real jobs at their booths ----------
  await A.waitForTimeout(400); let t = await dots(a), p = await pane(a);
  record('jobs stand at their booths, most urgent colour first', /^late .*M01/.test(t.M01 || '') && /2 ใบ/.test(t.M01 || '') && /^work .*N02/.test(t.N02 || '') && /^wait .*Q04/.test(t.Q04 || ''), JSON.stringify(t));
  record('cancelled jobs and closed booths have no sign', !t.P03 && !t['R05.1'], JSON.stringify(t));
  record('a booth that is not in the plan is listed apart', /ไม่พบบูธในแปลน 1 ใบ[\s\S]*ZZ9/.test(p) && !/ลูกค้ายกเลิกแล้ว/.test(p), p.slice(0, 400));
  await tapJob(a, 'j7'); await A.waitForTimeout(500); p = await pane(a);
  record('a booth read from the details is marked as a guess, text is safe', /เดาจากรายละเอียดให้/.test(p) && /<i>x<\/i>/.test(p), p.slice(0, 300));
  record('counter staff get no pit button', !await a.$(`${PANE} [data-a=pit]`));

  // ---------- Back button ----------
  await A.goBack(); await A.waitForTimeout(400);
  record('Back closes the job first', await shown(A) && /ไม่พบบูธในแปลน/.test(await pane(a)));
  await A.goBack(); const gone = await until(A, () => document.getElementById('hallView').hidden && !document.querySelector('#hallView iframe'));
  record('Back again closes the hall and stays in the app', gone && await A.evaluate(() => !document.getElementById('appScreen').classList.contains('hidden') && !document.getElementById('appScreen').inert && !document.getElementById('lineChatWidget').inert));
  a = await hall(A); await a.click('#exit'); await until(A, () => document.getElementById('hallView').hidden); await A.waitForTimeout(300);
  record('the back arrow leaves no extra step in the history', await A.evaluate(() => !(history.state && history.state.jtHall)));

  // ---------- closed and opened again while loading ----------
  a = await hall(A);
  record('a hall that was closed cannot report itself as the open one', await A.evaluate(() => { const now = jtHall.api; JTHall.ready({ back: () => false, dispose() {} }, {}); const ok = jtHall.api === now && !!now; jtHall.api = now; return ok; }));
  await A.evaluate(() => closeHall()); await A.waitForTimeout(300);

  // ---------- another device, live ----------
  const B = await open('B', 'ช่างบี', 'Electrical', false);
  record('computer: the hall button is on the page', await seen(B));
  await B.evaluate(() => { const m = document.getElementById('persistentAlertModal'); if (!m.classList.contains('hidden')) m.querySelector('button').click(); });
  const b = await hall(B); record('computer: hall opens with the saved plan', b && await b.evaluate(() => Hall.BOOTHS.length > 80));
  a = await hall(A); await tapJob(a, 'j1'); await tapJob(b, 'j1'); await B.waitForTimeout(500); p = await pane(b);
  record('job details: all lines, pit near the booth, other jobs of the booth', /ปลั๊กไม่มีไฟ\nฝั่งซ้ายของบูธ/.test(p) && /ใบอื่นของบูธ M01/.test(p) && /ไฟดับทั้งบูธ/.test(p), p.slice(0, 500));
  await b.evaluate(P => document.querySelector(`${P} [data-a=pit]`).click(), PANE); const pit = await b.evaluate(P => { const x = document.querySelector(`${P} [data-p]`), v = x.dataset.p; x.click(); return v; }, PANE);
  record('electrician saves the real pit on the job', await until(b, ([P, v]) => document.querySelector(`${P} .real`) && document.querySelector(`${P} .real`).textContent === v, [PANE, pit]));
  await B.waitForTimeout(1200); const saved = mock.db.jobs.get('j1').data;
  record('the pit is in the database, the rest of the job is unchanged', saved.pits && saved.pits.M01 && saved.pits.M01.p === pit && saved.pits.M01.by === 'ช่างบี' && saved.details.includes('ฝั่งซ้าย') && saved.status === 'รอรับใบงาน', JSON.stringify(saved.pits));
  record('the other device shows the pit by itself', await until(a, ([P, v]) => document.querySelector(`${P} .real`) && document.querySelector(`${P} .real`).textContent === v, [PANE, pit], 6000));
  // a phone whose clock runs fast saved a pit "in the future"; the correction made after it must still win everywhere
  { const row = mock.db.jobs.get('j3'), other = await b.evaluate(v => Object.keys(PM).find(m => m !== v.replace(/\d$/, '') && PM[m].s.length > 1) + '1', pit); await B.evaluate(p => { const t = Date.now() + 6e5; optimisticUpdateJob('j3', d => { d.pits = { M01: { p, by: 'นาฬิกาเร็ว', t } }; return d; }, 'pit'); }, other);
    await until(b, v => PITS.M01 && PITS.M01.p === v, other); await B.evaluate(p => JTHall.setPit('j1', 'M01', p), pit);
    record('the latest pit wins even if another phone has a fast clock', await until(b, v => PITS.M01 && PITS.M01.p === v, pit, 5000) && await until(a, v => PITS.M01 && PITS.M01.p === v, pit, 6000), JSON.stringify([await b.evaluate(() => PITS.M01), row && row.data.pits])); }
  await b.click('#homeBtn').catch(() => {}); await B.evaluate(() => optimisticUpdateJob('j3', d => { d.status = 'กำลังทำ'; d.acceptedBy = 'ช่างบี'; d.acceptedAt = d.createdAt = Date.now(); return d; }, 'accept'));
  await a.evaluate(P => document.querySelector(`${P} [data-a=back]`).click(), PANE);
  record('accepting a job on one device changes the other hall', await until(a, () => [...document.querySelectorAll('.tag')].some(t => t.dataset.tag === 'M01' && t.classList.contains('wait'))), JSON.stringify(await dots(a)));
  await a.evaluate(P => document.querySelector(`${P} [data-f=work]`).click(), PANE); await A.waitForTimeout(300);
  record('filter shows only that status', /ช่างบี รับแล้ว/.test(await pane(a)) && !/ปลั๊กไม่มีไฟ/.test(await pane(a)));
  await a.click('[data-n=sum]'); await A.waitForTimeout(700); p = await pane(a);
  record('summary counts real jobs by zone', /ปิดแล้วจาก 6 ใบ เหลือ 5 ใบ/.test(p) && /ช่างเอก/.test(p), p.slice(0, 300)); await a.click('[data-n=jobs]');

  // ---------- open the job on the work page ----------
  await tapJob(b, 'j2'); await B.waitForTimeout(300); await b.evaluate(P => setTimeout(() => document.querySelector(`${P} [data-a=open]`).click(), 0), PANE);
  record('"open job" closes the hall and shows that job', await until(B, () => document.getElementById('hallView').hidden && /ย้ายตู้ไฟ/.test(document.body.innerText) && document.querySelector('#jobsList [data-job-card="j2"]')) && await until(B, () => { const r = document.querySelector('#jobsList > [data-job-card="j2"]').getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; }));

  // ---------- an alert while the hall is open ----------
  const b2 = await hall(B);
  await B.evaluate(() => openPersistentAlert('ทดสอบเตือน', 'ข้อความ'));
  const alertOk = await B.evaluate(() => { const m = document.getElementById('persistentAlertModal'); if (m.classList.contains('hidden')) return false; const x = m.querySelector('button'), r = x.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !m.closest('[inert]') && x.contains(e); });
  record('the job alert stays on top of the hall and can be pressed', alertOk); await B.evaluate(() => document.getElementById('persistentAlertModal').classList.add('hidden'));

  // ---------- the phone takes the graphics memory back ----------
  await tapJob(b2, 'j1'); await B.waitForTimeout(300);
  await b2.evaluate(() => { window.__was = H; cv.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext(); });
  record('3D comes back by itself after the phone drops it', await until(b2, () => H && H !== window.__was && !cv.hidden && document.getElementById('nogl').hidden && document.querySelector('.tag'), null, 8000));
  await b2.evaluate(() => { go('sum'); window.__was = H; }); await until(b2, () => document.querySelector('.tag.bar'));
  await b2.evaluate(() => { cv.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext(); });
  record('the summary bars come back too', await until(b2, () => H && H !== window.__was && document.querySelector('.tag.bar'), null, 8000)); await b2.evaluate(() => go('jobs'));
  const drop = f => f.evaluate(() => { const d = new DataTransfer(); d.items.add(new File(['x'], 'a.dxf')); return ['dragover', 'drop'].every(t => { const e = new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: d }); document.getElementById('top').dispatchEvent(e); return e.defaultPrevented; }); });
  record('a file dropped beside the setup does not replace the app', await drop(b2));

  // ---------- editing the plan, two people at once ----------
  const edit = async (page, f) => { await f.click('#mng'); await f.fill('#pin', '9999'); await f.click('#dlg .go'); return until(f, () => document.getElementById('setup').dataset.step === 'check' && !document.getElementById('setup').hidden); };
  record('editing opens the saved plan at the check step', await edit(B, b2) && await b2.evaluate(() => document.getElementById('sname').value === 'งานทดสอบ <b>1</b>')); await edit(A, a);
  await b2.fill('#sname', 'ยังไม่บันทึก'); await B.evaluate(() => openFromNotification({ jobId: 'j2' })); await B.waitForTimeout(300);
  record('a tapped notification does not throw away an unsaved plan', await shown(B) && await b2.evaluate(() => !document.getElementById('setup').hidden && document.getElementById('sname').value === 'ยังไม่บันทึก').catch(() => false));
  await b2.fill('#sname', 'ชื่อจากคอม'); await b2.click('[data-s=save]'); await until(b2, () => document.getElementById('setup').hidden);
  await a.fill('#sname', 'ชื่อจากมือถือ'); await a.click('[data-s=save]');
  record('second save warns instead of overwriting', await until(a, () => /มีคนบันทึกแปลนไปก่อนแล้ว/.test(document.getElementById('dlg').textContent)) && mock.db.event_plans.get('plan').data.name === 'ชื่อจากคอม');
  await a.click('#dlg .go'); record('overwrite only after saying so', await until(a, () => document.getElementById('setup').hidden) && mock.db.event_plans.get('plan').data.name === 'ชื่อจากมือถือ');
  record('the pit survives an edit of the plan', await a.evaluate(v => PITS.M01 && PITS.M01.p === v && !PITS.M01.old, pit));

  // ---------- new jobs keep out of the way; idle hall costs almost nothing ----------
  const n0 = mock.stats.rest.filter(r => r.path === 'event_plans').length; await A.waitForTimeout(5000);
  record('an open hall does not keep asking for the plan', mock.stats.rest.filter(r => r.path === 'event_plans').length - n0 <= 1);

  // ---------- visitor ----------
  const V = await open('V', 'แขก', 'ผู้เยี่ยมชม', true), v = await hall(V); await tapJob(v, 'j1'); await V.waitForTimeout(400);
  record('visitor can look but not set up or change pits', await v.evaluate(P => document.getElementById('mng').hidden && !document.querySelector(`${P} [data-a=pit]`) && document.querySelector(`${P} .real`), PANE));
  await V.evaluate(() => handleLogout()); record('logging out closes the hall', await until(V, () => document.getElementById('hallView').hidden && !document.querySelector('#hallView iframe')));

  // ---------- reset ----------
  await edit(A, a); // this phone is in the middle of editing the plan when someone else resets
  const C = await open('C', 'มายด์', 'กลุ่ม Counter', false); C.on('dialog', d => d.accept());
  await C.evaluate(() => { openResetModal(); document.getElementById('resetPinInput').value = '9999'; executeResetJobs('none'); });
  record('reset clears the plan too: open halls go back to empty', await until(b2, P => Hall.BOOTHS.length === 0 && /ยังไม่มีแปลนของงานนี้/.test(document.querySelector(P).textContent), PANE, 20000) && mock.db.event_plans.size === 0);
  await a.click('[data-s=save]');
  record('saving an old plan after a reset asks first and says why', await until(a, () => /รีเซ็ต/.test(document.getElementById('dlg').textContent)) && mock.db.event_plans.size === 0, await a.evaluate(() => document.getElementById('dlg').textContent));
  record('reset forgets the plan kept on the device', await C.evaluate(() => !localStorage.getItem('jt_hall_plan')));

  // ---------- closed while a plan was being read ----------
  { const c0 = await hall(C); await c0.evaluate(() => { keep.set(KEY + '-reading', 1); }); await C.evaluate(() => closeHall());
    record('closing the hall while reading is not taken for a crash', await C.evaluate(() => !localStorage.getItem('jt_hall_plan-reading'))); }

  // ---------- loading fails ----------
  await C.context().route(/\/vendor\/three\.js/, r => r.abort()); await C.locator('#btnHall3d').evaluate(x => x.click());
  record('part of the hall cannot be downloaded: says so, can go back or retry', await until(C, () => { const e = document.getElementById('hallRetry'); return e && e.offsetParent && /เปิดฮอลล์ไม่ได้/.test(document.getElementById('hallLoading').innerText); }));
  await C.context().unroute(/\/vendor\/three\.js/); await C.click('#hallRetry'); const cf = await C.waitForSelector('#hallView iframe', { state: 'attached' }).then(e => e.contentFrame());
  record('retry works', await cf.waitForSelector('body.ready', { timeout: 30000 }).then(() => true, () => false));
  await C.evaluate(() => closeHall());
  await C.context().route(/\/hall\/app\.js/, r => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'cache-control': 'no-store' }, body: 'nothingHere();' })); await C.context().route(mock.APP_ORIGIN + '/version.txt', r => r.fulfill({ status: 200, contentType: 'text/plain', body: 'abcdef012345' }));
  await C.locator('#btnHall3d').evaluate(x => x.click());
  record('page older than the site: asks to reload instead of blaming the internet', await until(C, () => /มีเวอร์ชันใหม่/.test(document.getElementById('hallLoading').innerText) && /โหลดใหม่/.test(document.getElementById('hallRetry').innerText)));
  await C.context().unroute(/\/hall\/app\.js/); await C.context().unroute(mock.APP_ORIGIN + '/version.txt');
  mock.setPlansAvailable(false); const c2 = await hall(await open('D', 'มายด์', 'กลุ่ม Counter', false, 0)); // a fresh device: Safari's engine keeps the broken file above until a reload
  record('database without the plan table: says so, no error page', /โหลดแปลนไม่ได้/.test(await pane(c2)));

  record('no page errors', !errors.length, errors.slice(0, 4).join(' | '));
  const ok = results.filter(r => r.ok).length; console.log(`${ok}/${results.length} passed`); await browser.close(); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.log('FAIL  stopped: ' + e.message.slice(0, 600)); console.log(`${results.filter(r => r.ok).length}/${results.length + 1} passed`); process.exit(1); });
