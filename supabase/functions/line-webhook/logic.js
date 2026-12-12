// What the LINE bot understands and what it answers. No imports: tested in Node, used by the Edge Function.
//
// How staff use it (in a LINE group the bot was invited to):
//   - Reply (ตอบกลับ) to a job message or photo and type "ใบงาน"  -> that message becomes a draft job
//     (a photo from an album brings the whole album). Several replies in a row by the same person within
//     3 minutes go into the same draft, so text + photos sent separately end up together.
//   - Or type "#ใบงาน" followed by the job text in one message.
// The draft waits in the web app until a Counter person confirms it.

// "ใบงาน", "#ใบงาน", "ส่งใบงาน", "เปิดใบงาน", "สร้างใบงาน" (spaces allowed)
const KEYWORD = '(?:[#＃]\\s*)?(?:ส่ง|เปิด|สร้าง)?\\s*ใบงาน';
const BARE_RE = new RegExp(`^${KEYWORD}$`);
const INLINE_RE = new RegExp(`^[#＃]\\s*(?:ส่ง|เปิด|สร้าง)?\\s*ใบงาน[\\s:：]+([\\s\\S]+)$`);
const PREFIX_RE = new RegExp(`^${KEYWORD}[\\s:：]+([\\s\\S]+)$`);

export const MAX_TEXT = 4000;
export const MAX_IMAGES = 20;

// Remove mentions of the bot itself (@ชื่อบอท) from the text; mentions of people stay.
export function stripSelfMentions(text, mention) {
  let t = String(text || '');
  const list = (mention && Array.isArray(mention.mentionees) ? mention.mentionees : [])
    .filter((m) => m && m.isSelf && Number.isInteger(m.index) && Number.isInteger(m.length))
    .sort((a, b) => b.index - a.index);
  for (const m of list) t = t.slice(0, m.index) + t.slice(m.index + m.length);
  return t;
}

export function mentionsBot(mention) {
  return Boolean(mention && Array.isArray(mention.mentionees) && mention.mentionees.some((m) => m && m.isSelf));
}

// message: a LINE webhook text message. Returns null (not for the bot) or
//   { cmd: 'quote', quotedId, extra }  reply to a message with the keyword (extra = text typed after it)
//   { cmd: 'inline', text }            "#ใบงาน <job text>"
//   { cmd: 'help' }                    keyword (or @bot) without anything to take
export function parseCommand(message) {
  if (!message || message.type !== 'text') return null;
  const atBot = mentionsBot(message.mention);
  const text = stripSelfMentions(message.text, message.mention).replace(/\r\n?/g, '\n').trim();
  const quotedId = message.quotedMessageId ? String(message.quotedMessageId) : '';

  if (quotedId) {
    if (BARE_RE.test(text) || (atBot && text === '')) return { cmd: 'quote', quotedId, extra: '' };
    const m = text.match(PREFIX_RE);
    if (m && (text.startsWith('#') || text.startsWith('＃') || atBot)) return { cmd: 'quote', quotedId, extra: m[1].trim() };
    return null;
  }
  const inline = text.match(INLINE_RE);
  if (inline) return { cmd: 'inline', text: inline[1].trim() };
  if (atBot) {
    const m = text.match(PREFIX_RE);
    if (m) return { cmd: 'inline', text: m[1].trim() };
    return { cmd: 'help' };
  }
  // "#ใบงาน" alone asks how to use it; a plain "ใบงาน" in conversation is left alone
  if (BARE_RE.test(text) && /^[#＃]/.test(text)) return { cmd: 'help' };
  return null;
}

// The row we keep for a group message (only text and photos), so a later reply can find it.
export function inboxRowFromEvent(ev) {
  const msg = ev && ev.message;
  const src = (ev && ev.source) || {};
  const chatId = src.groupId || src.roomId || '';
  if (!msg || !chatId || !msg.id) return null;
  if (msg.type === 'text') {
    return { message_id: String(msg.id), chat_id: chatId, user_id: src.userId || '', type: 'text',
      body: String(msg.text || '').slice(0, MAX_TEXT), set_id: null, set_index: null, set_total: null };
  }
  if (msg.type === 'image') {
    const set = msg.imageSet || null;
    const external = msg.contentProvider && msg.contentProvider.type === 'external'
      ? String(msg.contentProvider.originalContentUrl || '') : '';
    return { message_id: String(msg.id), chat_id: chatId, user_id: src.userId || '', type: 'image',
      body: /^https:\/\//.test(external) ? external : '',
      set_id: set && set.id ? String(set.id) : null,
      set_index: set && Number.isInteger(set.index) ? set.index : null,
      set_total: set && Number.isInteger(set.total) ? set.total : null };
  }
  return null;
}

// rows: what the database has for the quoted message (and the rest of its album). Returns texts and photos
// in the order they were sent.
export function collectQuoted(rows) {
  const list = (Array.isArray(rows) ? rows : []).slice().sort((a, b) => {
    const ai = a.set_index ?? 0, bi = b.set_index ?? 0;
    if (ai !== bi) return ai - bi;
    return String(a.message_id).localeCompare(String(b.message_id));
  });
  const texts = [];
  const images = [];
  for (const r of list) {
    if (r.type === 'text' && String(r.body || '').trim()) texts.push(String(r.body).trim());
    if (r.type === 'image' && images.length < MAX_IMAGES) images.push({ messageId: String(r.message_id), url: r.body || '' });
  }
  return { texts, images };
}

const IMAGE_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export function imageExt(contentType) {
  return IMAGE_EXT[String(contentType || '').split(';')[0].trim().toLowerCase()] || '';
}

// LINE signs each webhook call with the channel secret: base64(HMAC-SHA256(secret, raw body)).
export async function verifySignature(secret, rawBody, signature) {
  if (!secret || !signature) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(rawBody)));
  let bin = '';
  for (const b of mac) bin += String.fromCharCode(b);
  const expected = btoa(bin);
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

const clip = (s, n) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};

export const HOW_TO = [
  'บอทรับใบงานเข้าเว็บ Job Tracker',
  '',
  'วิธีส่งใบงานเข้าเว็บ',
  '1) กดค้างที่ข้อความหรือรูปใบงาน > ตอบกลับ แล้วพิมพ์ ใบงาน',
  '   (รูปที่ส่งเป็นชุด ส่งเข้าไปทั้งชุด)',
  '2) หรือพิมพ์ #ใบงาน ตามด้วยรายละเอียด ในข้อความเดียว',
  '',
  'ตอบกลับหลายข้อความติดกันภายใน 3 นาที จะรวมเป็นใบงานเดียว',
  'ใบงานจะเข้าไปเป็น "ร่าง" ให้ Counter ตรวจแล้วกดส่งในเว็บ',
].join('\n');

export const NOT_FOUND = 'ไม่พบข้อความที่ตอบกลับ (อาจส่งก่อนเชิญบอทเข้ากลุ่ม หรือเก่ากว่า 3 วัน)\nส่งข้อความหรือรูปใบงานใหม่ แล้วตอบกลับด้วยคำว่า ใบงาน';

// draft: the saved draft data. parsed: LineParse.parseLineJob(draft.text) or null. failedImages: photos we could not keep.
export function buildDraftReply(draft, { merged = false, parsed = null, failedImages = 0, appUrl = '' } = {}) {
  const lines = [merged ? '📥 เพิ่มเข้าร่างใบงานเดิมแล้ว' : '📥 รับร่างใบงานแล้ว'];
  const facts = [];
  if (parsed && parsed.booth) facts.push(`บูธ ${parsed.booth}`);
  if (parsed && parsed.category && parsed.category !== 'งานทั่วไป') facts.push(parsed.category);
  const n = Array.isArray(draft && draft.images) ? draft.images.length : 0;
  if (n) facts.push(`รูป ${n} รูป`);
  if (facts.length) lines.push(facts.join(' · '));
  const text = clip(draft && draft.text, 80);
  if (text) lines.push(`"${text}"`);
  if (failedImages) lines.push(`⚠️ เก็บรูปไม่ได้ ${failedImages} รูป`);
  lines.push('รอ Counter ตรวจและกดส่งในเว็บ');
  if (appUrl) lines.push(appUrl);
  return lines.join('\n');
}
