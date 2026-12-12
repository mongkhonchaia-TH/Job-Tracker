// What each notification says and who gets it. No imports: tested in Node, used by the Edge Function.
//
// Events (from the database, see supabase-setup.sql section 11):
//   job_new       new job            -> everyone except the person who sent it (same as the in-app toast)
//   job_accepted  job accepted       -> the person who created the job
//   job_done      job closed         -> the person who created the job
//   job_cancelled job cancelled      -> everyone except the person who cancelled (same as the in-app toast)
//   job_note      chat inside a job  -> everyone except the sender (same as the in-app toast)
//   followup      "ตามงาน" button    -> Electrical and visitors, except the sender (same as the in-app alert)
//   chat          team chat message  -> everyone except the sender
//   sched_soon    appointment in 15 minutes -> Electrical
//   overdue       job late over 30 minutes  -> Electrical (same as the in-app alert)
//   line_draft    job sent in from a LINE group (draft) -> Counter, to check and send it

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

  if (ev.kind === 'followup') {
    const a = ev.alert;
    if (!a) return null;
    const fj = ev.job || {};
    if (CLOSED.has(fj.status)) return null;
    const fLabel = clip(a.jobLabel || fj.jobLabel, 60) || 'ใบงาน';
    return {
      title: `ตามงาน: ${fLabel}`,
      body: [`${clip(a.sender, 40) || '-'} ตามงาน`, a.booth || fj.booth ? `บูธ ${clip(a.booth || fj.booth, 30)}` : '', clip(a.message, 120)].filter(Boolean).join(' · '),
      tag: `followup-${ev.ref}`,
      data: { jobId: a.jobId, quietIfOpen: true },
      ttl: 3600,
      audience: { type: 'roles', roles: ['Electrical', 'ผู้เยี่ยมชม'], exclude: a.sender || ev.actor },
    };
  }

  if (ev.kind === 'line_draft') {
    const d = ev.draft;
    if (!d) return null;
    const text = clip(d.text, 140);
    const photos = Number(d.images) > 0 ? `รูป ${Number(d.images)} รูป` : '';
    return {
      title: `ใบงานจาก LINE รอตรวจ${d.groupName ? `: ${clip(d.groupName, 40)}` : ''}`,
      body: [d.senderName ? `จาก ${clip(d.senderName, 40)}` : '', text, photos].filter(Boolean).join(' · ') || 'มีร่างใบงานใหม่จาก LINE',
      tag: `linedraft-${ev.ref}`,
      data: { lineDraft: ev.ref, quietIfOpen: true },
      ttl: 6 * 3600,
      audience: { type: 'role', role: 'กลุ่ม Counter' },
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
    case 'job_cancelled':
      return {
        title: `ยกเลิกใบงาน: ${label}`,
        body: [`ยกเลิกโดย: ${j.cancelledBy || ev.actor || '-'}`, `เหตุผล: ${clip(j.cancelReason, 80) || '-'}`, booth].filter(Boolean).join(' · '),
        tag, data, ttl: 12 * 3600,
        audience: { type: 'all', exclude: ev.actor || j.cancelledBy },
      };
    case 'job_note': {
      const n = ev.note;
      if (!n) return null;
      const text = clip(n.text, 140);
      return {
        title: `แชทใน${label}${j.booth ? ` [บูธ ${clip(j.booth, 30)}]` : ''}`,
        body: `${clip(n.sender, 40) || '-'}: ${text ? (n.hasImage ? `${text} (แนบรูปภาพ)` : text) : 'ส่งรูปภาพในใบงาน'}`,
        tag: `jobnote-${ev.ref}`,
        data, ttl: 6 * 3600,
        audience: { type: 'all', exclude: n.sender || ev.actor },
      };
    }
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
    if (audience.type === 'roles') return audience.roles.includes(s.role);
    if (audience.type === 'name') return Boolean(key) && key === nameKey(audience.name);
    return false;
  });
}

// What the phone shows (kept small: push messages must stay under ~4 KB)
export function toPayload(note) {
  return JSON.stringify({ title: note.title, body: note.body, tag: note.tag, data: note.data });
}
