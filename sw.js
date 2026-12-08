// Service worker ของระบบรับ-ปิดใบงาน
// - หน้าเว็บและไฟล์ของเว็บ: ขอจากเน็ตก่อนเสมอ (ได้รุ่นล่าสุดทุกครั้ง) ถ้าเน็ตช้า/หลุดจึงใช้สำเนาในเครื่อง
// - ไลบรารีและฟอนต์จาก CDN: ใช้สำเนาในเครื่อง (ไฟล์ไม่เปลี่ยน)
// - ข้อมูลจาก Supabase (ใบงาน แชท เรียลไทม์ รูป): ไม่ยุ่งเลย ส่งตรงถึงเซิร์ฟเวอร์เหมือนเดิม
const VERSION = 'jt-v2';
const SHELL_CACHE = `${VERSION}-shell`;
const CDN_CACHE = `${VERSION}-cdn`;
const SHELL_FILES = ['./', 'tailwind.css', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png',
  'vendor/motion.js', 'globe.js',
  'fonts/ibm-plex-sans-thai-thai-400-normal.woff2', 'fonts/ibm-plex-sans-thai-thai-500-normal.woff2', 'fonts/ibm-plex-sans-thai-thai-600-normal.woff2', 'fonts/ibm-plex-sans-thai-thai-700-normal.woff2',
  'fonts/ibm-plex-sans-thai-latin-400-normal.woff2', 'fonts/ibm-plex-sans-thai-latin-500-normal.woff2', 'fonts/ibm-plex-sans-thai-latin-600-normal.woff2', 'fonts/ibm-plex-sans-thai-latin-700-normal.woff2',
  'fonts/ibm-plex-mono-latin-500-normal.woff2', 'fonts/ibm-plex-mono-latin-600-normal.woff2'];
const NETWORK_TIMEOUT_MS = 4000;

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
    const keep = new Set([SHELL_CACHE, CDN_CACHE]);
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

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    if (request.mode === 'navigate') {
      event.respondWith(networkFirst(request, './'));
      return;
    }
    if (url.pathname.endsWith('/sw.js')) return;
    event.respondWith(networkFirst(request, url.origin + url.pathname));
    return;
  }
  if (isCdnAsset(url)) {
    event.respondWith(cacheFirst(request, url.hostname === 'fonts.googleapis.com'));
  }
  // อย่างอื่นทั้งหมด (Supabase, LINE ฯลฯ) ไม่ผ่าน service worker
});
