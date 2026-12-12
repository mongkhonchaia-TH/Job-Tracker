// Edge Function "line-webhook": the LINE bot that turns job messages in a LINE group into draft jobs.
// LINE calls this for every message in the groups the bot was invited to (Messaging API webhook).
// Deployed with JWT verification off: LINE cannot send a Supabase key. Every call must carry LINE's signature
// (made with the channel secret), so nobody else can post here.
//
// Secrets (Supabase Dashboard > Edge Functions > Secrets):
//   LINE_CHANNEL_SECRET        Messaging API channel > Basic settings > Channel secret
//   LINE_CHANNEL_ACCESS_TOKEN  Messaging API channel > Messaging API > Channel access token (long-lived)
//   LINE_APP_URL (optional)    web address put at the end of the bot's answer (default: the live site)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
//
// Only replies are sent (free, not counted in the LINE Official Account's monthly messages); the bot never pushes.
// Photos are copied into Storage bucket "job-media" (folder media/<date>/line_<id>.<ext>) and drafts keep the links.
// line-parse.js (repo root, same file the page uses) is bundled next to this file when deploying; without it the
// answer just leaves out the booth.
import {
  parseCommand, inboxRowFromEvent, collectQuoted, imageExt, verifySignature,
  buildDraftReply, HOW_TO, NOT_FOUND, MAX_TEXT, MAX_IMAGES,
} from './logic.js';

const json = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });

const SB_URL = () => Deno.env.get('SUPABASE_URL') || '';
const SB_KEY = () => Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const LINE_TOKEN = () => Deno.env.get('LINE_CHANNEL_ACCESS_TOKEN') || '';
const BUCKET = 'job-media';
const APP_URL = () => Deno.env.get('LINE_APP_URL') || 'https://mongkhonchaia-th.github.io/Job-Tracker/';
const MAX_BYTES = 5 * 1024 * 1024; // same limit as the bucket

// deno-lint-ignore no-explicit-any
type Any = any;

let lineParse: Any = null;
try {
  await import('./line-parse.js');
  lineParse = (globalThis as Any).LineParse || null;
} catch (_) { /* not bundled: answer without the booth */ }

async function rpc(name: string, args: unknown) {
  const res = await fetch(`${SB_URL()}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: SB_KEY(), Authorization: `Bearer ${SB_KEY()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${name} ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

async function lineGet(path: string) {
  const res = await fetch(`https://api.line.me${path}`, { headers: { Authorization: `Bearer ${LINE_TOKEN()}` } });
  if (!res.ok) return null;
  return await res.json().catch(() => null);
}

async function reply(replyToken: string, text: string, quoteToken?: string) {
  if (!replyToken) return;
  const msg: Any = { type: 'text', text: text.slice(0, 4900) };
  if (quoteToken) msg.quoteToken = quoteToken;
  const res = await fetch('https://api.line.me/v2/bot/message/reply', {
    method: 'POST',
    headers: { Authorization: `Bearer ${LINE_TOKEN()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ replyToken, messages: [msg] }),
  });
  if (!res.ok) console.warn('reply failed', res.status, (await res.text()).slice(0, 200));
}

async function chatName(src: Any) {
  if (src.groupId) {
    const g = await lineGet(`/v2/bot/group/${encodeURIComponent(src.groupId)}/summary`);
    return String(g?.groupName || '').slice(0, 100);
  }
  return '';
}

async function senderName(src: Any) {
  if (!src.userId) return '';
  const path = src.groupId
    ? `/v2/bot/group/${encodeURIComponent(src.groupId)}/member/${encodeURIComponent(src.userId)}`
    : src.roomId
      ? `/v2/bot/room/${encodeURIComponent(src.roomId)}/member/${encodeURIComponent(src.userId)}`
      : `/v2/bot/profile/${encodeURIComponent(src.userId)}`;
  const p = await lineGet(path);
  return String(p?.displayName || '').slice(0, 100);
}

const today = () => {
  // Thai date, same folder naming as the page (media/<yyyy-mm-dd>/)
  const d = new Date(Date.now() + 7 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
};

// Copy one LINE photo into Storage; returns its public link or '' if it could not be kept.
async function keepImage(img: { messageId: string; url: string }) {
  try {
    const res = img.url
      ? await fetch(img.url)
      : await fetch(`https://api-data.line.me/v2/bot/message/${encodeURIComponent(img.messageId)}/content`,
        { headers: { Authorization: `Bearer ${LINE_TOKEN()}` } });
    if (!res.ok) return '';
    const type = res.headers.get('content-type') || '';
    const ext = imageExt(type);
    if (!ext) return '';
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_BYTES) return '';
    const safeId = img.messageId.replace(/[^0-9A-Za-z_-]/g, '').slice(0, 40) || String(Date.now());
    const path = `media/${today()}/line_${safeId}.${ext}`;
    const up = await fetch(`${SB_URL()}/storage/v1/object/${BUCKET}/${path}`, {
      method: 'POST',
      headers: {
        apikey: SB_KEY(), Authorization: `Bearer ${SB_KEY()}`, 'Content-Type': type.split(';')[0],
        'x-upsert': 'true', 'cache-control': '31536000',
      },
      body: bytes,
    });
    if (!up.ok) {
      console.warn('upload failed', up.status, (await up.text()).slice(0, 200));
      return '';
    }
    return `${SB_URL()}/storage/v1/object/public/${BUCKET}/${path}`;
  } catch (e) {
    console.warn('image failed', String(e).slice(0, 200));
    return '';
  }
}

async function handleCommand(ev: Any, cmd: Any) {
  const src = ev.source || {};
  const chatId = src.groupId || src.roomId || src.userId || '';
  const quoteToken = ev.message?.quoteToken;
  if (cmd.cmd === 'help') return reply(ev.replyToken, HOW_TO, quoteToken);

  const texts: string[] = [];
  let images: { messageId: string; url: string }[] = [];
  if (cmd.cmd === 'quote') {
    const rows = await rpc('line_inbox_take', { p_chat_id: chatId, p_message_id: cmd.quotedId });
    const got = collectQuoted(rows);
    if (!got.texts.length && !got.images.length) return reply(ev.replyToken, NOT_FOUND, quoteToken);
    texts.push(...got.texts);
    images = got.images;
    if (cmd.extra) texts.push(cmd.extra);
  } else {
    texts.push(cmd.text);
  }

  const [urls, group, sender] = await Promise.all([
    Promise.all(images.slice(0, MAX_IMAGES).map(keepImage)),
    chatName(src),
    senderName(src),
  ]);
  const kept = urls.filter(Boolean);
  const failed = urls.length - kept.length;
  if (!texts.join('').trim() && !kept.length) {
    return reply(ev.replyToken, 'เก็บรูปใบงานไม่ได้ ลองส่งรูปใหม่แล้วตอบกลับด้วยคำว่า ใบงาน อีกครั้ง', quoteToken);
  }

  const saved = await rpc('line_draft_save', {
    p_chat_id: chatId,
    p_user_id: src.userId || '',
    p_cmd_id: String(ev.message?.id || ev.webhookEventId || ''),
    p_group_name: group,
    p_sender_name: sender,
    p_text: texts.join('\n').slice(0, MAX_TEXT),
    p_images: kept,
  });
  if (!saved || saved.duplicate) return; // LINE sent the same message again: already answered
  let parsed = null;
  try { parsed = lineParse ? lineParse.parseLineJob(saved.data?.text || '') : null; } catch (_) { parsed = null; }
  await reply(ev.replyToken, buildDraftReply(saved.data, {
    merged: saved.merged, parsed, failedImages: failed, appUrl: APP_URL(),
  }), quoteToken);
}

async function handleEvent(ev: Any) {
  const src = ev?.source || {};
  if (ev?.type === 'join') return reply(ev.replyToken, HOW_TO);
  if (ev?.type !== 'message' || !ev.message) return;

  const inGroup = Boolean(src.groupId || src.roomId);
  if (inGroup) {
    const row = inboxRowFromEvent(ev);
    if (row) await rpc('line_inbox_put', { p_row: row });
  }
  const cmd = parseCommand(ev.message);
  if (!inGroup) {
    // private chat with the bot: explain how it works (once per text message)
    if (ev.message.type === 'text') await reply(ev.replyToken, HOW_TO);
    return;
  }
  if (cmd) await handleCommand(ev, cmd);
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: true });
  const secret = Deno.env.get('LINE_CHANNEL_SECRET') || '';
  const missing = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'LINE_CHANNEL_SECRET', 'LINE_CHANNEL_ACCESS_TOKEN']
    .filter((k) => !Deno.env.get(k));
  if (missing.length) return json({ ok: false, error: `missing secrets: ${missing.join(', ')}` }, 500);

  const raw = await req.text();
  if (!(await verifySignature(secret, raw, req.headers.get('x-line-signature') || ''))) {
    return json({ ok: false, error: 'bad signature' }, 401);
  }
  let body: Any = null;
  try { body = JSON.parse(raw); } catch (_) { return json({ ok: false, error: 'bad body' }, 400); }
  const events: Any[] = Array.isArray(body?.events) ? body.events : [];

  // answer LINE right away, work on the events after (LINE expects a quick 200)
  const work = (async () => {
    for (const ev of events) {
      try { await handleEvent(ev); } catch (e) { console.error('event failed', String((e as Error)?.message || e).slice(0, 300)); }
    }
  })();
  const rt = (globalThis as Any).EdgeRuntime;
  if (rt && typeof rt.waitUntil === 'function') rt.waitUntil(work);
  else await work;
  return json({ ok: true, events: events.length });
});
