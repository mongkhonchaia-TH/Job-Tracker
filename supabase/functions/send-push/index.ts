// Edge Function "send-push": sends one notification event to the right phones.
// Called by the database (pg_net) with { event_id }. It reads the event itself through
// public.push_take_event, which hands out each event only once, so calling it with a
// made-up or repeated id sends nothing extra. Deployed with JWT verification off for that reason.
//
// The VAPID key pair comes from private.app_settings (via push_take_event), so no extra secrets are needed.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
import { buildNotification, pickRecipients, toPayload } from './logic.js';
import { sendWebPush } from './webpush.js';

const json = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });

async function rpc(name: string, args: unknown) {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const res = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key!, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${name} ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: true });
  const missing = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']
    .filter((k) => !Deno.env.get(k));
  if (missing.length) return json({ ok: false, error: `missing secrets: ${missing.join(', ')}` }, 500);

  let eventId: unknown;
  try { eventId = (await req.json())?.event_id; } catch (_) { /* bad body */ }
  if (!Number.isSafeInteger(eventId) || (eventId as number) < 0) return json({ ok: false, error: 'event_id required' }, 400);

  try {
    const ev = await rpc('push_take_event', { p_event_id: eventId });
    if (!ev) return json({ ok: true, sent: 0, reason: 'no such event or already sent' });
    const note = buildNotification(ev);
    if (!note) return json({ ok: true, sent: 0, reason: 'nothing to send', kind: ev.kind });
    const targets = pickRecipients(ev.subs, note.audience);
    const vapid = ev.vapid || {};
    if (!vapid.publicKey || !vapid.privateKey || !vapid.subject) {
      return json({ ok: false, error: 'push keys not set in private.app_settings' }, 500);
    }
    const payload = toPayload(note);
    const results = await Promise.allSettled(
      targets.map((s) => sendWebPush(s, payload, vapid, { ttl: note.ttl, urgency: 'high' })),
    );
    const gone: string[] = [];
    let sent = 0;
    const failed: string[] = [];
    results.forEach((r, i) => {
      if (r.status === 'fulfilled' && r.value >= 200 && r.value < 300) sent++;
      else if (r.status === 'fulfilled' && (r.value === 404 || r.value === 410)) gone.push(targets[i].endpoint);
      else failed.push(r.status === 'fulfilled' ? String(r.value) : String(r.reason).slice(0, 120));
    });
    if (gone.length) await rpc('push_drop_subscriptions', { p_endpoints: gone }).catch(() => {});
    return json({ ok: true, kind: ev.kind, targets: targets.length, sent, gone: gone.length, failed });
  } catch (e) {
    return json({ ok: false, error: String((e as Error)?.message || e) }, 500);
  }
});
