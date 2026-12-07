// Background traffic while nobody does anything: realtime messages each device receives (these count toward
// Supabase's monthly realtime quota) and bytes each device downloads from the REST API (egress quota).
// Several devices stay logged in, screen on, idle; then the numbers are projected to a month of work.
// Usage: node usage.js [path/to/index.html] [--devices=5] [--minutes=2] [--jobs=60] [--chat=100] [--hours=8] [--days=26]
const { chromium } = require('playwright');
const path = require('path');
const { createMock } = require('./mock');

const arg = (name, def) => Number((process.argv.find(a => a.startsWith(`--${name}=`)) || `=${def}`).split('=')[1]);
const indexPath = path.resolve(process.argv.slice(2).find(a => !a.startsWith('--')) || path.join(__dirname, '../../../../index.html'));
const DEVICES = arg('devices', 5), MINUTES = arg('minutes', 2), JOBS = arg('jobs', 60), CHAT = arg('chat', 100);
const HOURS = arg('hours', 8), DAYS = arg('days', 26);

(async () => {
  const mock = createMock({ indexPath });
  const now = Date.now();
  const AV = 'https://cptxntlllvexgywlteqi.supabase.co/storage/v1/object/public/job-media/avatars/x.jpg';
  for (let i = 0; i < JOBS; i++) {
    const id = `job_${now - i * 1000}_${i}`;
    const data = { seqNumber: i + 1, jobLabel: 'ใบงานที่ ' + (i + 1), jobMode: 'photo', booth: 'A' + i, category: 'งานทั่วไป',
      details: 'ปลั๊กไฟไม่ติด ตรวจสอบสายไฟด้านหลังบูธ', status: ['รอรับใบงาน', 'กำลังทำ', 'งานเสร็จแล้ว'][i % 3],
      createdBy: 'ปอน', createdByRole: 'กลุ่ม Counter', createdAt: now - i * 60000, updatedAt: now - i * 60000,
      images: ['https://cptxntlllvexgywlteqi.supabase.co/storage/v1/object/public/job-media/media/2026-12-07/abc.jpg'],
      closeImages: [], notes: [{ sender: 'ก๊อฟ', role: 'Electrical', time: '10:00', text: 'กำลังไป', avatar: AV }], followUpCount: 0 };
    mock.db.jobs.set(id, { id, data, created_at: new Date(data.createdAt).toISOString() });
  }
  for (let i = 0; i < CHAT; i++) {
    const id = `msg_${now - i * 1000}_${i}`;
    const data = { sender: 'ก๊อฟ', role: 'Electrical', text: 'รับทราบครับ กำลังไปบูธ A' + i, time: '10:00', timestamp: now - i * 30000, image: '', avatar: AV };
    mock.db.chat_messages.set(id, { id, data, created_at: new Date(data.timestamp).toISOString() });
  }

  const browser = await chromium.launch();
  const devs = [];
  for (let d = 0; d < DEVICES; d++) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await mock.attach(ctx, 'D' + d);
    const page = await ctx.newPage();
    const dev = { page, label: 'D' + d, rest: 0, rt: 0, on: false, errors: [] };
    page.on('pageerror', e => dev.errors.push(e.message));
    page.on('response', async (r) => {
      if (!dev.on || !/supabase\.co\/rest\//.test(r.url())) return;
      try { dev.rest += (await r.body()).length; } catch (e) {}
    });
    await page.goto(mock.APP_ORIGIN + '/');
    await page.fill('#loginName', 'คน' + d);
    await page.locator('button:has-text("เข้าสู่ระบบ")').first().evaluate(el => el.click());
    await page.waitForSelector('#appScreen:not(.hidden)');
    devs.push(dev);
  }
  await devs[0].page.waitForTimeout(15000); // everyone connected and settled
  // realtime messages are counted by the mock server as it delivers them (broadcast, presence, database changes)
  const rtCount = (label) => mock.stats.realtimeDelivered[label] || 0;
  devs.forEach(d => { d.on = true; d.rt = -rtCount(d.label); });
  await devs[0].page.waitForTimeout(MINUTES * 60000);
  devs.forEach(d => { d.on = false; d.rt += rtCount(d.label); });
  const online = await devs[0].page.evaluate(() => onlineUsers.length);

  const perMin = (x) => x / MINUTES;
  const rtMin = devs.reduce((s, d) => s + perMin(d.rt), 0);          // all devices together
  const restMin = devs.reduce((s, d) => s + perMin(d.rest), 0);
  const month = HOURS * 60 * DAYS;
  console.log(`${DEVICES} devices idle ${MINUTES} min, ${JOBS} jobs, ${CHAT} chat messages; device 1 sees ${online} online`);
  console.log(`per device per minute: realtime messages ${(rtMin / DEVICES).toFixed(1)}, download ${(restMin / DEVICES / 1024).toFixed(1)} KB`);
  console.log(`a month (${HOURS} h/day × ${DAYS} days, all ${DEVICES} devices): realtime ${Math.round(rtMin * month).toLocaleString()} messages (free: 2,000,000), ` +
    `download ${(restMin * month / 1024 ** 3).toFixed(2)} GB (free: 5 GB, before compression)`);
  const errs = devs.flatMap(d => d.errors);
  if (errs.length) console.log('page errors:', errs.slice(0, 5));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
