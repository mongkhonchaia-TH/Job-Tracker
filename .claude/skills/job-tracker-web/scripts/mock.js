// In-memory Supabase mock (PostgREST + Realtime/Phoenix) for Playwright, shared across browser contexts.
const fs = require('fs');
const path = require('path');

const SB_HOST = 'cptxntlllvexgywlteqi.supabase.co';
const APP_ORIGIN = 'https://jt.local';

// Guard: the real Supabase project must never be reached from a test. Every browser launched by a script that loads
// this mock goes through a local "trap" proxy that refuses every connection. Traffic the mock handles never reaches a
// proxy (Playwright answers it inside the browser); anything that slips past the mock (for example a request made by
// the app's service worker, which page routes do not see) is refused here instead of reaching the internet, and a
// request for a supabase.co host is reported as "LEAK blocked: <host>" when the script ends. run-tests.sh fails on it.
const trapHosts = new Map(); // host -> count
const trapOffline = new Map(); // host -> count, refused while a test had a context offline
let offlineContexts = 0;
let offlineGraceUntil = 0;
let trapServer = null;
function startTrapProxy() {
  if (trapServer) return trapServer;
  const net = require('net');
  trapServer = new Promise((resolve) => {
    const srv = net.createServer((sock) => {
      sock.once('data', (buf) => {
        const line = buf.toString('latin1').split('\r\n')[0] || '';
        const m = line.match(/^CONNECT\s+([^:\s]+)/i) || line.match(/^\w+\s+https?:\/\/([^/:\s]+)/i);
        if (m) {
          const seen = offlineContexts > 0 || Date.now() < offlineGraceUntil ? trapOffline : trapHosts;
          seen.set(m[1], (seen.get(m[1]) || 0) + 1);
        }
        sock.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
      });
      sock.on('error', () => {});
    });
    srv.unref();
    srv.listen(0, '127.0.0.1', () => resolve('http://127.0.0.1:' + srv.address().port));
  });
  return trapServer;
}
try {
  const pw = require('playwright');
  for (const type of [pw.chromium, pw.webkit, pw.firefox]) {
    if (!type || type.__jtTrapped) continue;
    const launch = type.launch.bind(type);
    type.launch = async (opts = {}) => launch({ ...opts, proxy: opts.proxy || { server: await startTrapProxy() } });
    type.__jtTrapped = true;
  }
} catch (e) {}
process.on('exit', () => {
  for (const [host, n] of trapHosts) if (/supabase\.co$/i.test(host)) console.log(`LEAK blocked: ${host} x${n} (a request slipped past the mock)`);
  for (const [host, n] of trapOffline) if (/supabase\.co$/i.test(host)) console.log(`(blocked while offline: ${host} x${n})`);
});

// keepLine: serve the page as it is. By default the LINE login is turned off (LIFF ID emptied) so the tests can
// log in by typing a name; the LINE-only login page is tested by test13.js
function createMock({ indexPath, keepLine = false }) {
  const pageHtml = () => {
    const html = fs.readFileSync(indexPath, 'utf8');
    return keepLine ? html : html.replace(/const LINE_LIFF_ID = '[^']*';/, "const LINE_LIFF_ID = '';");
  };
  // Like the real jobs and chat_messages tables: created_at is a bigint that defaults to 0 and nothing ever sets it, so
  // every row has 0 there, whatever a test passes in. Sorting by it gives the oldest stored row first.
  class ZeroTimeRows extends Map { set(id, row) { return super.set(id, row && { ...row, created_at: 0 }); } }
  const db = { jobs: new ZeroTimeRows(), chat_messages: new ZeroTimeRows(), online_users: new Map(), system_alerts: new Map(), chat_reads: new Map(), event_plans: new Map() };
  const planDrafts = new Map(); // floor-plan drafts (real DB: private.event_plan_history)
  db.chat_reads.set('_since|', { thread: '_since', name: '', role: '', upto: Date.now() - 86400000, updated_at: 9007199254740991 });
  let tsCounter = Date.now();
  const sockets = new Set(); // { ws, channels: Map(topic -> {joinRef, config, pgBindings:[{id,event,schema,table}], presenceKey}) , label }
  const presence = new Map(); // topic -> Map(key -> [{socket, meta}])
  const stats = { rest: [], wsBroadcastFanout: [], restBroadcast: 0, pgChanges: 0, realtimeDelivered: {} };
  // messages Supabase bills against the monthly realtime quota, counted per receiving device label
  const BILLED_RT = new Set(['broadcast', 'presence_state', 'presence_diff', 'postgres_changes']);
  let phxRef = 1;
  let rpcAvailable = true;
  let readsAvailable = true; // public.chat_reads + mark_chat_reads (who has read a chat)
  let resetPin = '9999';
  let pinLocked = false; // too many wrong PINs (reset and floor-plan setup share the lock)
  let plansAvailable = true; // public.event_plans + open_event_plan/save_event_plan
  const pushSubs = new Map();
  const lineHandoffs = new Map(); // LINE login hand-off for iPhone home-screen apps (real DB: private.line_handoff)
  const counters = { photo: 0, text: 0 };
  const storage = new Map(); // path -> { body: Buffer, contentType, createdAt }

  const supabaseUmd = fs.readFileSync(path.join(__dirname, 'node_modules/@supabase/supabase-js/dist/umd/supabase.js'), 'utf8');
  let twCss = '';
  try { twCss = fs.readFileSync(path.join(path.dirname(indexPath), 'tailwind.css'), 'utf8'); } catch (e) {}
  const twJs = `(function(){var s=document.createElement('style');s.textContent=${JSON.stringify(twCss)};document.head.appendChild(s);})();`;

  function send(sock, arr) {
    if (BILLED_RT.has(arr[3])) stats.realtimeDelivered[sock.label] = (stats.realtimeDelivered[sock.label] || 0) + 1;
    try { sock.ws.send(JSON.stringify(arr)); } catch (e) {}
  }

  function rowColumns() {
    return [{ name: 'id', type: 'text' }, { name: 'data', type: 'jsonb' }, { name: 'created_at', type: 'timestamptz' }];
  }

  function emitPg(table, type, record, oldRecord) {
    for (const sock of sockets) {
      for (const [topic, ch] of sock.channels) {
        const ids = ch.pgBindings.filter(b => b.table === table && (b.event === '*' || b.event === type)).map(b => b.id);
        if (ids.length === 0) continue;
        stats.pgChanges++;
        send(sock, [ch.joinRef, null, topic, 'postgres_changes', {
          ids,
          data: {
            schema: 'public', table, commit_timestamp: new Date().toISOString(), type,
            record: record || null, old_record: oldRecord || null, columns: rowColumns(), errors: null
          }
        }]);
      }
    }
  }

  function presenceStateFor(topic) {
    const m = presence.get(topic) || new Map();
    const out = {};
    for (const [key, list] of m) out[key] = { metas: list.map(x => x.meta) };
    return out;
  }

  function presenceDiff(topic, joins, leaves) {
    for (const sock of sockets) {
      const ch = sock.channels.get(topic);
      if (!ch) continue;
      send(sock, [ch.joinRef, null, topic, 'presence_diff', { joins, leaves }]);
    }
  }

  function presenceRemoveSocket(topic, sock) {
    const m = presence.get(topic);
    if (!m) return;
    const leaves = {};
    for (const [key, list] of m) {
      const mine = list.filter(x => x.socket === sock);
      if (mine.length) {
        leaves[key] = { metas: mine.map(x => x.meta) };
        const rest = list.filter(x => x.socket !== sock);
        if (rest.length) m.set(key, rest); else m.delete(key);
      }
    }
    if (Object.keys(leaves).length) presenceDiff(topic, {}, leaves);
  }

  function fanoutBroadcast(topic, event, payload, fromSock, selfAllowed) {
    let n = 0;
    for (const sock of sockets) {
      const ch = sock.channels.get(topic);
      if (!ch) continue;
      if (sock === fromSock && !selfAllowed) continue;
      n++;
      send(sock, [ch.joinRef, null, topic, 'broadcast', { type: 'broadcast', event, payload }]);
    }
    stats.wsBroadcastFanout.push({ topic, event, recipients: n, from: fromSock ? fromSock.label : 'rest' });
    return n;
  }

  function decodeBinaryPush(buf) {
    const u8 = new Uint8Array(buf);
    const kind = u8[0];
    if (kind !== 3) return null;
    const jl = u8[1], rl = u8[2], tl = u8[3], el = u8[4], ml = u8[5], enc = u8[6];
    let off = 7;
    const dec = new TextDecoder();
    const take = (n) => { const s = dec.decode(u8.slice(off, off + n)); off += n; return s; };
    const joinRef = take(jl), ref = take(rl), topic = take(tl), event = take(el);
    take(ml);
    const payloadBytes = u8.slice(off);
    const payload = enc === 1 ? JSON.parse(dec.decode(payloadBytes)) : payloadBytes;
    return { joinRef, ref, topic, event, payload };
  }

  const rt = { down: false, onJoin: null, joins: [] };
  function handleWs(ws, label) {
    const sock = { ws, channels: new Map(), label };
    // a test can make the live server unreachable (rt.down) and answer joins its own way (rt.onJoin: 'ok' | 'silent' | an error text)
    if (rt.down) { ws.close({ code: 1011, reason: 'test: down' }).catch(() => {}); return; }
    sockets.add(sock);
    ws.onMessage((msg) => {
      if (typeof msg !== 'string') {
        const b = decodeBinaryPush(msg.buffer ? msg.buffer.slice(msg.byteOffset, msg.byteOffset + msg.byteLength) : msg);
        if (!b) return;
        const ch = sock.channels.get(b.topic);
        if (!ch) return;
        fanoutBroadcast(b.topic, b.event, b.payload, sock, ch.config?.broadcast?.self);
        if (b.ref) send(sock, [b.joinRef, b.ref, b.topic, 'phx_reply', { status: 'ok', response: {} }]);
        return;
      }
      const [joinRef, ref, topic, event, payload] = JSON.parse(msg);
      if (topic === 'phoenix' && event === 'heartbeat') {
        send(sock, [null, ref, 'phoenix', 'phx_reply', { status: 'ok', response: {} }]);
        return;
      }
      if (event === 'phx_join') {
        rt.joins.push({ at: Date.now(), sock, topic });
        const verdict = rt.onJoin ? rt.onJoin(sock, topic) : 'ok';
        if (verdict === 'silent') return;
        if (verdict !== 'ok') { send(sock, [joinRef, ref, topic, 'phx_reply', { status: 'error', response: { reason: verdict } }]); return; }
        const cfg = payload.config || {};
        const pgBindings = (cfg.postgres_changes || []).map(f => ({ id: phxRef++, event: f.event, schema: f.schema, table: f.table, filter: f.filter }));
        let key = cfg.presence?.key || ('anon_' + Math.random().toString(36).slice(2, 8));
        sock.channels.set(topic, { joinRef, config: cfg, pgBindings, presenceKey: key });
        send(sock, [joinRef, ref, topic, 'phx_reply', { status: 'ok', response: { postgres_changes: pgBindings } }]);
        if (cfg.presence?.enabled) {
          send(sock, [joinRef, null, topic, 'presence_state', presenceStateFor(topic)]);
        }
        return;
      }
      if (event === 'phx_leave') {
        send(sock, [joinRef, ref, topic, 'phx_reply', { status: 'ok', response: {} }]);
        presenceRemoveSocket(topic, sock);
        sock.channels.delete(topic);
        send(sock, [joinRef, ref, topic, 'phx_close', {}]);
        return;
      }
      if (event === 'presence') {
        const ch = sock.channels.get(topic);
        send(sock, [joinRef, ref, topic, 'phx_reply', { status: 'ok', response: {} }]);
        if (!ch) return;
        if (!presence.has(topic)) presence.set(topic, new Map());
        const m = presence.get(topic);
        const key = ch.presenceKey;
        const list = m.get(key) || [];
        const mineOld = list.filter(x => x.socket === sock);
        const others = list.filter(x => x.socket !== sock);
        const leaves = mineOld.length ? { [key]: { metas: mineOld.map(x => x.meta) } } : {};
        if (payload.event === 'track') {
          const meta = { phx_ref: 'r' + (phxRef++), ...payload.payload };
          m.set(key, [...others, { socket: sock, meta }]);
          presenceDiff(topic, { [key]: { metas: [meta] } }, leaves);
        } else if (payload.event === 'untrack') {
          if (others.length) m.set(key, others); else m.delete(key);
          if (Object.keys(leaves).length) presenceDiff(topic, {}, leaves);
        }
        return;
      }
      if (event === 'broadcast') {
        const ch = sock.channels.get(topic);
        if (ch) fanoutBroadcast(topic, payload.event, payload.payload, sock, ch.config?.broadcast?.self);
        if (ref) send(sock, [joinRef, ref, topic, 'phx_reply', { status: 'ok', response: {} }]);
        return;
      }
      if (ref) send(sock, [joinRef, ref, topic, 'phx_reply', { status: 'ok', response: {} }]);
    });
    ws.onClose(() => {
      for (const topic of sock.channels.keys()) presenceRemoveSocket(topic, sock);
      sockets.delete(sock);
    });
  }

  // ---------- PostgREST emulation ----------
  function parseSelect(sel) {
    if (!sel || sel === '*') return null;
    return sel.split(',').map(part => {
      let alias = null, expr = part;
      const ci = part.indexOf(':');
      if (ci > 0 && !part.slice(0, ci).includes('-')) { alias = part.slice(0, ci); expr = part.slice(ci + 1); }
      const tokens = expr.split(/(->>|->)/);
      const col = tokens[0];
      const steps = [];
      for (let i = 1; i < tokens.length; i += 2) steps.push({ op: tokens[i], key: tokens[i + 1] });
      const outName = alias || (steps.length ? steps[steps.length - 1].key : col);
      return { col, steps, outName };
    });
  }

  function project(row, fields) {
    if (!fields) return row;
    const out = {};
    for (const f of fields) {
      let v = row[f.col];
      for (const s of f.steps) {
        if (v == null) { v = null; break; }
        v = Array.isArray(v) && /^-?\d+$/.test(s.key) ? v[Number(s.key)] : v[s.key];
        if (v === undefined) v = null;
        if (s.op === '->>' && v != null) v = typeof v === 'object' ? JSON.stringify(v) : String(v);
      }
      out[f.outName] = v === undefined ? null : v;
    }
    return out;
  }

  function applyFilters(rows, params) {
    let out = rows;
    for (const [k, v] of params) {
      if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k)) continue;
      const m = v.match(/^(eq|neq|in|is|gt)\.(.*)$/s);
      if (!m) continue;
      const [, op, val] = m;
      const field = parseSelect(k)[0];
      const get = (r) => project(r, [field])[field.outName];
      if (op === 'eq') out = out.filter(r => get(r) !== null && String(get(r)) === val);
      else if (op === 'neq') out = out.filter(r => get(r) !== null && String(get(r)) !== val);
      else if (op === 'gt') out = out.filter(r => get(r) !== null && Number(get(r)) > Number(val));
      else if (op === 'is') out = out.filter(r => val === 'null' ? get(r) === null : String(get(r)) === val);
      else if (op === 'in') {
        const list = val.replace(/^\(|\)$/g, '').split(',').map(s => s.replace(/^"|"$/g, ''));
        out = out.filter(r => list.includes(String(get(r))));
      }
    }
    return out;
  }

  function nextCreatedAt() {
    tsCounter = Math.max(tsCounter + 1, Date.now());
    return new Date(tsCounter).toISOString();
  }

  async function handleRest(route, request, label) {
    const url = new URL(request.url());
    const method = request.method();
    const p = url.pathname.replace(/^\/rest\/v1\//, '');
    const params = [...url.searchParams.entries()];
    const headers = request.headers();
    const respond = (status, body, extraHeaders = {}) => {
      const text = body === undefined ? '' : JSON.stringify(body);
      stats.rest.push({ label, method, path: p, query: url.search, bytes: text.length });
      return route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...extraHeaders }, body: text });
    };
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });

    if (p.startsWith('rpc/')) {
      const fn = p.slice(4);
      if (fn === 'reset_all_workspace_data' && rpcAvailable) {
        const args = JSON.parse(request.postData() || '{}');
        if (args.p_pin === undefined) return respond(404, { code: 'PGRST202', message: `Could not find the function public.${fn} without parameters` });
        if (pinLocked) return respond(200, 'locked');
        if (args.p_pin !== resetPin) return respond(200, 'invalid_pin');
        db.event_plans.clear();
        for (const t of ['jobs', 'chat_messages', 'system_alerts']) {
          for (const [id] of db[t]) { db[t].delete(id); emitPg(t, 'DELETE', null, { id }); }
        }
        // like the trigger on jobs: reads of deleted jobs go too
        for (const [k, r] of db.chat_reads) if (r.thread !== '_since') db.chat_reads.delete(k);
        counters.photo = 0; counters.text = 0;
        return respond(200, 'ok');
      }
      // floor plan of the event (same rules as the database functions: PIN, size of the plan, no silent overwrite)
      if (fn === 'open_event_plan' && rpcAvailable && plansAvailable) {
        const a = JSON.parse(request.postData() || '{}');
        if (pinLocked || a.p_pin !== resetPin) return respond(200, { status: pinLocked ? 'locked' : 'invalid_pin' });
        const row = db.event_plans.get('plan'), id = row ? row.data.id : null;
        return respond(200, { status: 'ok', id, draft: (id && planDrafts.get(id)) || null });
      }
      if (fn === 'save_event_plan' && rpcAvailable && plansAvailable) {
        const a = JSON.parse(request.postData() || '{}'), plan = a.p_plan;
        if (pinLocked || a.p_pin !== resetPin) return respond(200, pinLocked ? 'locked' : 'invalid_pin');
        const n = plan && plan.ev && Array.isArray(plan.ev.booths) ? plan.ev.booths.length : 0;
        if (!plan || !/^plan_[a-z0-9_]{1,40}$/.test(plan.id || '') || n < 1 || n > 3000 || JSON.stringify(plan).length > 1048576) return respond(200, 'invalid');
        const row = db.event_plans.get('plan'), now = row ? row.data.id : null;
        if (now === plan.id) return respond(200, 'ok');
        if (now !== (a.p_base === undefined ? null : a.p_base)) return respond(200, 'conflict');
        planDrafts.set(plan.id, a.p_draft);
        db.event_plans.set('plan', { id: 'plan', data: plan, created_at: Date.now() });
        return respond(200, 'ok');
      }
      // push notifications: devices that asked for notifications (real DB keeps them in private.push_subscriptions)
      if (fn === 'save_push_subscription' && rpcAvailable) {
        const a = JSON.parse(request.postData() || '{}');
        if (!/^https:\/\//.test(a.p_endpoint || '') || !a.p_p256dh || !a.p_auth) return respond(200, 'invalid');
        pushSubs.set(a.p_endpoint, { p256dh: a.p_p256dh, auth: a.p_auth, name: a.p_name, role: a.p_role, label });
        return respond(200, 'ok');
      }
      if (fn === 'delete_push_subscription' && rpcAvailable) {
        const a = JSON.parse(request.postData() || '{}');
        pushSubs.delete(a.p_endpoint);
        return respond(200, 'ok');
      }
      // who has read a chat (same rules as the database function: never moves back, only 'team' or a real job)
      if (fn === 'mark_chat_reads' && rpcAvailable && readsAvailable) {
        const a = JSON.parse(request.postData() || '{}');
        const now = Date.now();
        if (!String(a.p_name || '').trim()) return respond(200, 'invalid');
        for (const [thread, v] of Object.entries(a.p_reads || {})) {
          if (thread !== 'team' && !db.jobs.has(thread)) continue;
          const upto = Math.min(Number(v), thread === 'team' ? now + 86400000 : 10000);
          const key = thread + '|' + a.p_name, old = db.chat_reads.get(key);
          if (!(upto > 0) || (old && old.upto >= upto)) continue;
          db.chat_reads.set(key, { thread, name: a.p_name, role: a.p_role || '', upto, updated_at: now });
        }
        return respond(200, 'ok');
      }
      if (fn === 'line_handoff_put' && rpcAvailable) {
        const a = JSON.parse(request.postData() || '{}');
        if (!/^[A-Za-z0-9_-]{20,64}$/.test(a.p_token || '')) return respond(200, 'invalid');
        lineHandoffs.set(a.p_token, { name: String(a.p_name || '').slice(0, 100), picture: /^https:\/\//.test(a.p_picture || '') ? String(a.p_picture).slice(0, 500) : '', at: Date.now(), label });
        return respond(200, 'ok');
      }
      if (fn === 'line_handoff_take' && rpcAvailable) {
        const a = JSON.parse(request.postData() || '{}');
        const row = lineHandoffs.get(a.p_token);
        lineHandoffs.delete(a.p_token);
        return respond(200, row && Date.now() - row.at < 15 * 60000 ? { name: row.name, picture: row.picture } : null);
      }
      return respond(404, { code: 'PGRST202', message: `Could not find the function public.${fn}` });
    }
    const table = db[p];
    if (!table || (p === 'chat_reads' && !readsAvailable) || (p === 'event_plans' && !plansAvailable)) return respond(404, { code: '42P01', message: `relation "public.${p}" does not exist` });

    if (method === 'GET' || method === 'HEAD') {
      let rows = applyFilters([...table.values()], params);
      const order = url.searchParams.get('order');
      if (order) {
        // like PostgREST: column or JSON path (data->>updatedAt), .asc/.desc, .nullsfirst/.nullslast
        // (default: nulls last for asc, nulls first for desc); ->> values compare as text
        const [col, dir = 'asc', nulls] = order.split(',')[0].split('.'); // first column only
        const field = parseSelect(col)[0];
        const get = (r) => project(r, [field])[field.outName];
        const nullsFirst = nulls ? nulls === 'nullsfirst' : dir === 'desc';
        rows.sort((a, b) => {
          const x = get(a), y = get(b);
          if (x == null || y == null) return x == null && y == null ? 0 : (x == null) === nullsFirst ? -1 : 1;
          return (x < y ? -1 : x > y ? 1 : 0) * (dir === 'desc' ? -1 : 1);
        });
      }
      const total = rows.length;
      const limit = url.searchParams.get('limit');
      const offset = Number(url.searchParams.get('offset')) || 0;
      if (limit) rows = rows.slice(offset, offset + Number(limit));
      const fields = parseSelect(url.searchParams.get('select'));
      const projected = rows.map(r => project(r, fields));
      // Prefer: count=exact -> total in Content-Range, as PostgREST does
      const countHeaders = (headers['prefer'] || '').includes('count=exact')
        ? { 'content-range': `${projected.length ? '0-' + (projected.length - 1) : '*'}/${total}`, 'access-control-expose-headers': 'Content-Range' }
        : {};
      if ((headers['accept'] || '').includes('vnd.pgrst.object')) {
        if (projected.length !== 1) return respond(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${projected.length} rows` });
        return respond(200, projected[0], countHeaders);
      }
      if (method === 'HEAD') return respond(200, undefined, countHeaders);
      return respond(200, projected, countHeaders);
    }
    if (method === 'POST') {
      const body = JSON.parse(request.postData() || '[]');
      const rows = Array.isArray(body) ? body : [body];
      const upsert = (headers['prefer'] || '').includes('merge-duplicates');
      const inserted = [];
      for (const r of rows) {
        if (table.has(r.id)) {
          if (!upsert) return respond(409, { code: '23505', message: 'duplicate key value violates unique constraint' });
          const old = table.get(r.id);
          const next = { ...old, ...r };
          table.set(r.id, next);
          emitPg(p, 'UPDATE', next, { id: r.id });
        } else {
          const next = { created_at: nextCreatedAt(), ...r };
          if (p === 'jobs' && next.data) { // like the database trigger: assign a unique number
            const mode = next.data.jobMode === 'photo' ? 'photo' : 'text';
            const n = ++counters[mode];
            next.data = { ...next.data, seqNumber: n, jobLabel: mode === 'photo' ? `ใบงานที่ ${n}` : `ใบงานพิมพ์ครั้งที่ ${n}` };
          }
          table.set(r.id, next);
          inserted.push(next);
          emitPg(p, 'INSERT', next, null);
        }
      }
      if ((headers['prefer'] || '').includes('return=representation')) {
        const fields = parseSelect(url.searchParams.get('select'));
        const out = inserted.map(r => project(r, fields));
        if ((headers['accept'] || '').includes('vnd.pgrst.object')) return respond(201, out[0]);
        return respond(201, out);
      }
      return respond(201, undefined);
    }
    if (method === 'PATCH') {
      const body = JSON.parse(request.postData() || '{}');
      const rows = applyFilters([...table.values()], params);
      const updated = [];
      for (const r of rows) {
        const next = { ...r, ...body };
        table.set(r.id, next);
        updated.push(next);
        emitPg(p, 'UPDATE', next, { id: r.id });
      }
      if ((headers['prefer'] || '').includes('return=representation')) {
        const fields = parseSelect(url.searchParams.get('select'));
        return respond(200, updated.map(r => project(r, fields)));
      }
      return respond(204, undefined);
    }
    if (method === 'DELETE') {
      const rows = applyFilters([...table.values()], params);
      for (const r of rows) { table.delete(r.id); emitPg(p, 'DELETE', null, { id: r.id }); }
      return respond(204, undefined);
    }
    return respond(405, { message: 'method not allowed' });
  }

  // Supabase Storage (bucket job-media): upload, public read, list, remove
  let storageAvailable = true;
  const storageFail = new Set(); // paths prefixes that should fail upload (simulate network error)
  async function handleStorage(route, request) {
    const u = new URL(request.url());
    const method = request.method();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    const json = (status, obj) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(obj) });
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const p = decodeURIComponent(u.pathname.replace(/^\/storage\/v1\//, ''));
    stats.storage = stats.storage || [];
    stats.storage.push({ method, p });
    if (p.startsWith('object/public/job-media/')) {
      const key = p.slice('object/public/job-media/'.length);
      const obj = storage.get(key);
      if (!obj) return route.fulfill({ status: 400, headers: cors, contentType: 'application/json', body: JSON.stringify({ statusCode: '404', error: 'not_found', message: 'Object not found' }) });
      return route.fulfill({ status: 200, headers: { ...cors, 'cache-control': 'max-age=31536000' }, contentType: obj.contentType, body: obj.body });
    }
    if (!storageAvailable) return json(400, { statusCode: '404', error: 'Bucket not found', message: 'Bucket not found' });
    if (method === 'POST' && p.startsWith('object/list/job-media')) {
      const body = JSON.parse(request.postData() || '{}');
      const prefix = (body.prefix || '').replace(/\/$/, '');
      const names = new Map();
      for (const [k, v] of storage) {
        if (!k.startsWith(prefix + '/')) continue;
        const rest = k.slice(prefix.length + 1);
        const slash = rest.indexOf('/');
        if (slash === -1) names.set(rest, { name: rest, id: k, created_at: new Date(v.createdAt).toISOString(), metadata: { size: v.body.length } });
        else names.set(rest.slice(0, slash), { name: rest.slice(0, slash), id: null });
      }
      return json(200, [...names.values()].slice(0, body.limit || 100));
    }
    if (method === 'DELETE' && p === 'object/job-media') {
      const body = JSON.parse(request.postData() || '{}');
      const removed = [];
      for (const k of body.prefixes || []) {
        const v = storage.get(k);
        // same rule as the SQL policy: only files older than 7 days may be deleted
        if (v && Date.now() - v.createdAt > 7 * 86400000) { storage.delete(k); removed.push({ name: k }); }
      }
      return json(200, removed);
    }
    if (method === 'POST' && p.startsWith('object/job-media/')) {
      const key = p.slice('object/job-media/'.length);
      if ([...storageFail].some(f => key.startsWith(f))) return route.abort('connectionreset');
      if (storage.has(key)) return json(400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' });
      const ct = request.headers()['content-type'] || '';
      if (!/^image\/(jpeg|png|webp)$/.test(ct)) return json(400, { statusCode: '415', error: 'invalid_mime_type', message: `mime type ${ct} is not supported` });
      const buf = request.postDataBuffer() || Buffer.alloc(0);
      storage.set(key, { body: buf, contentType: ct, createdAt: Date.now() });
      return json(200, { Id: 'id_' + storage.size, Key: 'job-media/' + key });
    }
    return json(400, { statusCode: '400', message: 'unsupported in mock: ' + method + ' ' + p });
  }

  async function attach(context, label) {
    // The page sends its last "I'm leaving" request (logout, closing the tab) with fetch keepalive. The browser sends
    // keepalive requests outside the page, and when a test closes a tab the mock is already detached, so Playwright
    // never sees them and they would head for the real Supabase host. In tests they are answered here with an empty
    // reply and never leave the browser. (A logout also deletes the row with an ordinary request, which the mock sees.)
    // While a test switches a context offline, Chromium's offline switch does not cover every request of a page that
    // the service worker controls: such a request goes to the network and the trap proxy refuses it, as having no
    // internet would. Those are counted apart ("blocked while offline") and do not fail the run.
    if (!context.__jtOfflineTracked) {
      context.__jtOfflineTracked = true;
      const setOffline = context.setOffline.bind(context);
      let off = false;
      context.setOffline = async (value) => {
        if (value && !off) { off = true; offlineContexts++; }
        await setOffline(value);
        if (!value && off) { off = false; offlineContexts--; offlineGraceUntil = Date.now() + 500; }
      };
    }
    await context.addInitScript(() => {
      const realFetch = window.fetch;
      window.fetch = function (input, init) {
        if (init && init.keepalive) return Promise.resolve(new Response(null, { status: 204 }));
        return realFetch.call(this, input, init);
      };
    });
    await context.routeWebSocket(/supabase\.co\/realtime\/v1\/websocket/, ws => handleWs(ws, label));
    await context.route('**/*', async (route, request) => {
      const url = request.url();
      if (url.startsWith(APP_ORIGIN + '/')) {
        const rel = decodeURIComponent(new URL(url).pathname).replace(/^\/+/, '');
        const file = rel ? path.join(path.dirname(indexPath), rel) : indexPath;
        if (!rel || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
          if (rel && path.extname(rel)) return route.fulfill({ status: 404, body: 'not found' });
          return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: pageHtml() });
        }
        if (path.resolve(file) === path.resolve(indexPath)) return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: pageHtml() });
        const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'application/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
        return route.fulfill({ status: 200, contentType: types[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
      }
      if (url.includes('cdn.jsdelivr.net/npm/@supabase/supabase-js')) {
        return route.fulfill({ status: 200, contentType: 'application/javascript', body: supabaseUmd });
      }
      if (url.includes('cdn.tailwindcss.com')) {
        return route.fulfill({ status: 200, contentType: 'application/javascript', body: twJs });
      }
      if (url.includes('fonts.googleapis.com') || url.includes('fonts.gstatic.com')) {
        return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      }
      if (url.includes(SB_HOST + '/rest/v1/')) return handleRest(route, request, label);
      if (url.includes(SB_HOST + '/storage/v1/')) return handleStorage(route, request);
      if (url.includes(SB_HOST + '/realtime/v1/api/broadcast')) {
        const body = JSON.parse(request.postData() || '{}');
        for (const m of body.messages || []) {
          stats.restBroadcast++;
          fanoutBroadcast('realtime:' + m.topic, m.event, m.payload, null, true);
        }
        return route.fulfill({ status: 202, headers: { 'access-control-allow-origin': '*' }, body: '' });
      }
      if (url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
      return route.abort();
    });
  }

  return { db, stats, attach, sockets, rt, storage, counters, pushSubs, lineHandoffs, pageHtml, setRpcAvailable: (v) => { rpcAvailable = v; }, setReadsAvailable: (v) => { readsAvailable = v; }, setResetPin: (v) => { resetPin = v; }, setPinLocked: (v) => { pinLocked = v; }, setPlansAvailable: (v) => { plansAvailable = v; }, planDrafts, setStorageAvailable: (v) => { storageAvailable = v; }, storageFail, APP_ORIGIN, nextCreatedAt };
}

module.exports = { createMock };
