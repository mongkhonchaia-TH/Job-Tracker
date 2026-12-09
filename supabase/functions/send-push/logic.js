// What each notification says and who gets it. No imports: tested in Node, used by the Edge Function.
//
// Events (from the database, see supabase-setup.sql section 11):
//   job_new       new job            -> everyone except the person who sent it (same as the in-app toast)
//   job_accepted  job accepted       -> the person who created the job
//   job_done      job closed         -> the person who created the job
//   chat          team chat message  -> everyone except the sender
//   sched_soon    appointment in 15 minutes -> Electrical
//   overdue       job late over 30 minutes  -> Electrical (same as the in-app alert)

export const nameKey = (s) => String(s || '').trim().toLowerCase();

const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

export function formatThaiSchedule(dateStr, timeStr) {
  if (!dateStr && !timeStr) return '';
  let datePart = '';
  if (dateStr) {
    const parts = String(dateStr).split('-');
    if (parts.length === 3) {
      const dNum = parseInt(parts[2], 10);
      const mIdx = parseInt(parts[1], 10) - 1;
      const yThai = parseInt(parts[0], 10) + 543;
      datePart = `${dNum} ${MONTHS[mIdx] || parts[1]} ${String(yThai).slice(-2)}`;
    } else {
      datePart = String(dateStr);
    }
  }
  if (datePart && timeStr) return `${datePart} เวลา ${timeStr} น.`;
  if (datePart) return datePart;
  return `เวลา ${timeStr} น.`;
}

const clip = (s, n = 160) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};

const CLOSED = new Set(['งานเสร็จแล้ว', 'ยกเลิกใบงาน']);
const MAX_AGE_MS = 10 * 60 * 1000;

// Returns { title, body, tag, data, ttl, audience } or null (nothing to send)
export function buildNotification(ev) {
  if (!ev || !ev.kind) return null;
  if (Number(ev.age_ms) > MAX_AGE_MS) return null; // arrived too late, not news any more

  if (ev.kind === 'chat') {
    const m = ev.chat;
    if (!m) return null;
    const text = clip(m.text);
    return {
      title: `แชททีม: ${clip(m.sender, 40) || 'ไม่ระบุชื่อ'}`,
      body: text ? (m.hasImage ? `${text} (แนบรูปภาพ)` : text) : (m.hasImage ? 'ส่งรูปภาพ' : 'ข้อความใหม่'),
      tag: `chat-${ev.ref}`,
      data: { chat: true, quietIfOpen: true },
      ttl: 6 * 3600,
      audience: { type: 'all', exclude: m.sender || ev.actor },
    };
  }

  const j = ev.job;
  if (!j) return null;
  const label = clip(j.jobLabel, 60) || 'ใบงาน';
  const booth = j.booth ? `บูธ ${clip(j.booth, 30)}` : 'บูธ -';
  const sched = j.category === 'งานนัดหมาย' ? formatThaiSchedule(j.scheduledDate, j.scheduledTime) : '';
  const details = clip(j.details, 120);
  // quietIfOpen: the open app already shows this one (toast + sound), so the phone doesn't double up
  const data = { jobId: j.id, quietIfOpen: true };
  const tag = `job-${j.id}`;

  switch (ev.kind) {
    case 'job_new':
      if (CLOSED.has(j.status)) return null;
      return {
        title: `ใบงานใหม่: ${label} (${j.category || 'งานทั่วไป'})`,
        body: [booth, sched ? `นัด ${sched}` : '', details].filter(Boolean).join(' · '),
        tag, data, ttl: 12 * 3600,
        audience: { type: 'all', exclude: j.createdBy || ev.actor },
      };
    case 'job_accepted':
      return {
        title: `รับใบงานแล้ว: ${label}`,
        body: [`ผู้รับงาน: ${j.acceptedBy || ev.actor || '-'}`, booth, details].filter(Boolean).join(' · '),
        tag, data, ttl: 12 * 3600,
        audience: { type: 'name', name: j.createdBy, exclude: ev.actor },
      };
    case 'job_done':
      return {
        title: `ปิดงานเรียบร้อย: ${label}`,
        body: [`ปิดงานโดย: ${j.completedBy || ev.actor || '-'}`, booth, details].filter(Boolean).join(' · '),
        tag, data, ttl: 12 * 3600,
        audience: { type: 'name', name: j.createdBy, exclude: ev.actor },
      };
    case 'sched_soon':
      if (CLOSED.has(j.status)) return null;
      return {
        title: `อีก 15 นาทีถึงเวลานัดหมาย: ${label}`,
        body: [sched, booth, details].filter(Boolean).join(' · '),
        tag, data: { jobId: j.id }, ttl: 900, // the app has no in-page alert 15 minutes before
        audience: { type: 'role', role: 'Electrical' },
      };
    case 'overdue':
      if (CLOSED.has(j.status)) return null;
      return {
        title: `งานล่าช้าเกิน 30 นาที: ${label}`,
        body: [booth, sched ? `นัด ${sched}` : '', details].filter(Boolean).join(' · '),
        tag, data, ttl: 3600,
        audience: { type: 'role', role: 'Electrical' },
      };
    default:
      return null;
  }
}

// subs: [{ endpoint, p256dh, auth, name, role }]
export function pickRecipients(subs, audience) {
  if (!audience || !Array.isArray(subs)) return [];
  const exclude = nameKey(audience.exclude);
  const seen = new Set();
  return subs.filter((s) => {
    if (!s || !s.endpoint || seen.has(s.endpoint)) return false;
    seen.add(s.endpoint);
    const key = nameKey(s.name);
    if (exclude && key === exclude) return false;
    if (audience.type === 'all') return true;
    if (audience.type === 'role') return s.role === audience.role;
    if (audience.type === 'name') return Boolean(key) && key === nameKey(audience.name);
    return false;
  });
}

// What the phone shows (kept small: push messages must stay under ~4 KB)
export function toPayload(note) {
  return JSON.stringify({ title: note.title, body: note.body, tag: note.tag, data: note.data });
}
