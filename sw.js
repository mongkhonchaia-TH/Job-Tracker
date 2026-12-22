// Service worker ของระบบรับ-ปิดใบงาน
// - หน้าเว็บและไฟล์ของเว็บ: ขอจากเน็ตก่อนเสมอ (ได้รุ่นล่าสุดทุกครั้ง) ถ้าเน็ตช้า/หลุดจึงใช้สำเนาในเครื่อง
// - ไลบรารีและฟอนต์จาก CDN: ใช้สำเนาในเครื่อง (ไฟล์ไม่เปลี่ยน)
// - ข้อมูลจาก Supabase (ใบงาน แชท เรียลไทม์ รูป): ไม่ยุ่งเลย ส่งตรงถึงเซิร์ฟเวอร์เหมือนเดิม
const VERSION = 'jt-v5';
const SHELL_CACHE = `${VERSION}-shell`;
const CDN_CACHE = `${VERSION}-cdn`;
const SHELL_FILES = ['./', 'tailwind.css', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png',
  'vendor/supabase.js', 'vendor/motion.js', 'booth3d.js', 'line-parse.js',
  'fonts/ibm-plex-sans-thai-thai-400-normal.woff2', 'fonts/ibm-plex-sans-thai-thai-500-normal.woff2', 'fonts/ibm-plex-sans-thai-thai-600-normal.woff2', 'fonts/ibm-plex-sans-thai-thai-700-normal.woff2',
  'fonts/ibm-plex-sans-thai-latin-400-normal.woff2', 'fonts/ibm-plex-sans-thai-latin-500-normal.woff2', 'fonts/ibm-plex-sans-thai-latin-600-normal.woff2', 'fonts/ibm-plex-sans-thai-latin-700-normal.woff2',
  'fonts/ibm-plex-mono-latin-500-normal.woff2', 'fonts/ibm-plex-mono-latin-600-normal.woff2'];
const NETWORK_TIMEOUT_MS = 4000;
const SHARE_CACHE = 'jt-share'; // ของที่แชร์จาก LINE เข้าแอป รอหน้าเว็บมารับ (ไม่ผูกกับรุ่น)

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // ไฟล์ไหนโหลดไม่ได้ก็ข้ามไป ไม่ให้การติดตั้งล้มทั้งหมด
    await Promise.all(SHELL_FILES.map(async (f) => {
      try {
        const res = await fetch(f, { cache: 'no-cache' });
        if (res.ok) await cache.put(f, res);
      } catch (e) {}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([SHELL_CACHE, CDN_CACHE, SHARE_CACHE]);
    for (const key of await caches.keys()) {
      if (!keep.has(key)) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

function isCdnAsset(url) {
  return (url.hostname === 'cdn.jsdelivr.net' && url.pathname.startsWith('/npm/@supabase/supabase-js@'))
    || url.hostname === 'fonts.googleapis.com'
    || url.hostname === 'fonts.gstatic.com';
}

// เน็ตก่อน: ได้ผลจากเน็ตภายในเวลาที่กำหนดก็ใช้และเก็บสำเนา ไม่ทันหรือหลุดจึงใช้สำเนา
async function networkFirst(request, cacheKey) {
  const cache = await caches.open(SHELL_CACHE);
  const fromNetwork = fetch(request).then(async (res) => {
    if (res && res.ok && res.type === 'basic') await cache.put(cacheKey, res.clone()).catch(() => {});
    return res;
  });
  fromNetwork.catch(() => {});
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(resolve, NETWORK_TIMEOUT_MS, null); });
  try {
    const res = await Promise.race([fromNetwork, timeout]);
    clearTimeout(timer);
    if (res) return res;
  } catch (e) {
    clearTimeout(timer);
  }
  const cached = await cache.match(cacheKey);
  if (cached) return cached;
  return fromNetwork; // ไม่มีสำเนา: รอเน็ตต่อ (หรือแสดงข้อผิดพลาดตามปกติ)
}

// ไฟล์จาก CDN ที่ระบุรุ่นแล้ว: ใช้สำเนา ถ้ายังไม่มีค่อยโหลดแล้วเก็บ (ฟอนต์ CSS อัปเดตเบื้องหลัง)
async function cacheFirst(request, refresh) {
  const cache = await caches.open(CDN_CACHE);
  const cached = await cache.match(request);
  if (cached && !refresh) return cached;
  const update = fetch(request).then(async (res) => {
    if (res && (res.ok || res.type === 'opaque')) await cache.put(request, res.clone()).catch(() => {});
    return res;
  });
  if (cached) {
    update.catch(() => {});
    return cached;
  }
  return update;
}

// ไฟล์ของเว็บที่ระบุรุ่นไว้ (?v=...) คือฮอลล์ 3 มิติกับไลบรารีของมัน: มีสำเนาของรุ่นนั้นแล้วใช้เลย ไม่โหลดซ้ำ
// ไฟล์ใน hall/ ใช้เลขรุ่นของเว็บ เก็บเฉพาะตอนที่เว็บยังเป็นรุ่นนั้นอยู่ (ดูจาก version.txt) ไม่อย่างนั้นหน้าที่เปิดค้างไว้
// ข้ามวันอัปเดตจะได้ไฟล์ใหม่ปนกับไฟล์เก่า / เก็บรุ่นเดียวต่อไฟล์ รุ่นใหม่มาแล้วลบรุ่นเก่า (ไลบรารีไฟล์ใหญ่ ไม่ให้กินที่เครื่อง)
let siteNow = { at: 0, v: null };
function siteVersion() {
  if (!siteNow.v || Date.now() - siteNow.at > 3000) {
    siteNow = {
      at: Date.now(),
      v: fetch(new URL('version.txt', self.registration.scope), { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).then((t) => t.trim()).catch(() => '')
    };
  }
  return siteNow.v;
}
async function versionedFirst(event, url) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(url.href);
  if (cached) return cached;
  const res = await fetch(event.request);
  if (res && res.ok && res.type === 'basic') {
    const copy = res.clone();
    event.waitUntil((async () => {
      if (url.pathname.includes('/hall/') && (await siteVersion()) !== url.searchParams.get('v')) return;
      await cache.put(url.href, copy);
      for (const key of await cache.keys()) {
        const k = new URL(key.url);
        if (k.pathname === url.pathname && k.search && k.href !== url.href) await cache.delete(key);
      }
    })().catch(() => {}));
  }
  return res;
}

// แชร์จาก LINE เข้าแอป (Android): เก็บข้อความ/รูปไว้ แล้วเปิดหน้าเว็บที่ ?share=1 ให้หน้าเว็บกรอกฟอร์มส่งใบงาน
async function receiveShare(request) {
  try {
    const form = await request.formData();
    const parts = ['title', 'text', 'url'].map((k) => String(form.get(k) || '').trim()).filter(Boolean);
    // ข้อความซ้ำกัน (เช่น หัวเรื่องอยู่ในเนื้อความแล้ว) เก็บแค่อันที่ยาวกว่า
    const text = parts.filter((p, i) => !parts.some((q, j) => j !== i && q.includes(p) && (q.length > p.length || j < i))).join('\n');
    const files = form.getAll('media').filter((f) => f && typeof f === 'object' && /^image\//.test(f.type || '')).slice(0, 30);
    const cache = await caches.open(SHARE_CACHE);
    for (const req of await cache.keys()) await cache.delete(req);
    for (let i = 0; i < files.length; i++) {
      await cache.put('/__jt-share/file-' + i, new Response(files[i], { headers: { 'Content-Type': files[i].type } }));
    }
    await cache.put('/__jt-share/meta', new Response(JSON.stringify({ text, count: files.length, at: Date.now() }),
      { headers: { 'Content-Type': 'application/json' } }));
  } catch (e) {}
  return Response.redirect(new URL('./?share=1', self.registration.scope).href, 303);
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method === 'POST' && new URL(request.url).pathname.endsWith('/share-target')) {
    event.respondWith(receiveShare(request));
    return;
  }
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    if (request.mode === 'navigate') {
      event.respondWith(networkFirst(request, './'));
      return;
    }
    if (url.pathname.endsWith('/sw.js')) return;
    // เลขรุ่นของเว็บ: ถามเว็บจริงทุกครั้ง ไม่ใช้สำเนา (สำเนาเก่าจะทำให้ป้าย "มีเวอร์ชันใหม่" ขึ้นผิด)
    if (url.pathname.endsWith('/version.txt')) return;
    if (url.searchParams.has('v')) { event.respondWith(versionedFirst(event, url)); return; }
    event.respondWith(networkFirst(request, url.origin + url.pathname));
    return;
  }
  if (isCdnAsset(url)) {
    event.respondWith(cacheFirst(request, url.hostname === 'fonts.googleapis.com'));
  }
  // อย่างอื่นทั้งหมด (Supabase, LINE ฯลฯ) ไม่ผ่าน service worker
});

// ==================== แจ้งเตือนแบบพุช (เด้งแม้ปัดแอปออกแล้ว) ====================
// ข้อความมาจากตัวส่งใน Supabase (Edge Function "send-push") ต้องแสดงทุกครั้งที่ได้รับ
// (iPhone/Chrome กำหนดไว้ ถ้าไม่แสดงจะถูกตัดสิทธิ์แจ้งเตือน)
self.addEventListener('push', (event) => {
  let msg = {};
  try { msg = event.data ? event.data.json() : {}; } catch (e) { msg = { body: event.data ? event.data.text() : '' }; }
  const title = msg.title || 'ระบบรับ-ปิดใบงาน';
  const data = msg.data || {};
  const options = {
    body: msg.body || '',
    icon: 'icons/icon-192.png',
    data,
    timestamp: Date.now(),
    vibrate: [200, 100, 200],
  };
  if (msg.tag) { options.tag = msg.tag; options.renotify = true; }
  event.waitUntil((async () => {
    await self.registration.showNotification(title, options);
    // กำลังเปิดแอปดูอยู่: หน้าเว็บเด้งข้อความ + เสียงให้เองแล้ว จึงเก็บอันที่ซ้ำ (ยกเว้นเตือนนัดหมายล่วงหน้า ซึ่งหน้าเว็บไม่มี)
    if (msg.tag && data.quietIfOpen) {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (wins.some((w) => w.visibilityState === 'visible' && w.focused)) {
        (await self.registration.getNotifications({ tag: msg.tag })).forEach((n) => n.close());
      }
    }
  })());
});

// แตะแจ้งเตือน: เปิดแอป (หรือสลับไปหน้าที่เปิดอยู่) แล้วพาไปที่แชทหรือใบงานนั้น
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  event.waitUntil((async () => {
    const scope = self.registration.scope;
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = wins.find((w) => w.url.startsWith(scope)) || wins[0];
    if (win) {
      try { await win.focus(); } catch (e) {}
      win.postMessage({ type: 'jt-open', data });
      return;
    }
    const open = data.chat ? 'chat' : (data.jobId ? 'job:' + data.jobId : '');
    await self.clients.openWindow(scope + (open ? '?open=' + encodeURIComponent(open) : ''));
  })());
});
