// Node tests for the LINE bot's wording and rules (the parts that don't need LINE or Supabase).
// Run: node supabase/functions/line-webhook/test.mjs
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import {
  parseCommand, stripSelfMentions, inboxRowFromEvent, collectQuoted, imageExt, verifySignature,
  buildDraftReply, HOW_TO,
} from './logic.js';

const require = createRequire(import.meta.url);
const LineParse = require('../../../line-parse.js');

const results = [];
const ok = (name, cond, info = '') => { results.push(cond); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  — ' + info}`); };
const t = (text, extra = {}) => ({ type: 'text', id: '1', text, ...extra });
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 1) commands
ok('reply + "ใบงาน" takes the quoted message', eq(parseCommand(t('ใบงาน', { quotedMessageId: '99' })), { cmd: 'quote', quotedId: '99', extra: '' }));
ok('reply + "#ใบงาน" / "ส่งใบงาน" / " ใบงาน " also work',
  ['#ใบงาน', 'ส่งใบงาน', ' ใบงาน ', '＃ใบงาน', 'เปิด ใบงาน'].every(s => parseCommand(t(s, { quotedMessageId: '5' }))?.cmd === 'quote'));
ok('reply + "#ใบงาน ด่วนมาก" adds the extra text',
  eq(parseCommand(t('#ใบงาน ด่วนมาก', { quotedMessageId: '5' })), { cmd: 'quote', quotedId: '5', extra: 'ด่วนมาก' }));
ok('reply with ordinary talk is ignored',
  ['ใบงานนี้ปิดแล้ว', 'ใบงาน 5 เสร็จยัง', 'ok', 'ใบงาน?'].every(s => parseCommand(t(s, { quotedMessageId: '5' })) === null));
ok('"#ใบงาน <text>" without reply makes a draft from the text',
  eq(parseCommand(t('#ใบงาน บูธ 4D2 ไฟดับ\nด่วน')), { cmd: 'inline', text: 'บูธ 4D2 ไฟดับ\nด่วน' }));
ok('plain "ใบงาน ..." in conversation is ignored (needs #)',
  [ 'ใบงาน บูธ 4D2 ไฟดับ', 'ใบงาน', 'ส่งใบงานยัง', 'วันนี้มีใบงานเยอะ'].every(s => parseCommand(t(s)) === null));
ok('"#ใบงาน" alone asks for help', eq(parseCommand(t('#ใบงาน')), { cmd: 'help' }));
const botMention = (text, at) => t(text, { mention: { mentionees: [{ index: at, length: 7, type: 'user', isSelf: true }] } });
ok('"@JobBot ใบงาน <text>" makes a draft', eq(parseCommand(botMention('@JobBot ใบงาน ไฟดับ 3A1', 0)), { cmd: 'inline', text: 'ไฟดับ 3A1' }));
ok('"@JobBot" alone asks for help', eq(parseCommand(botMention('@JobBot', 0)), { cmd: 'help' }));
ok('reply with only "@JobBot" takes the quoted message',
  parseCommand({ ...botMention('@JobBot', 0), quotedMessageId: '7' })?.cmd === 'quote');
ok('mentions of other people stay in the text',
  stripSelfMentions('@สมชาย ใบงาน', { mentionees: [{ index: 0, length: 7, isSelf: false }] }) === '@สมชาย ใบงาน');
ok('photos and stickers are not commands', parseCommand({ type: 'image', id: '1' }) === null && parseCommand({ type: 'sticker', id: '2' }) === null);

// 2) what is kept from group messages
const grp = { type: 'group', groupId: 'Cgrp', userId: 'Uabc' };
ok('text message row', eq(inboxRowFromEvent({ source: grp, message: { type: 'text', id: '11', text: 'บูธ 4D2' } }),
  { message_id: '11', chat_id: 'Cgrp', user_id: 'Uabc', type: 'text', body: 'บูธ 4D2', set_id: null, set_index: null, set_total: null }));
ok('album photo row keeps the album id and order',
  eq(inboxRowFromEvent({ source: grp, message: { type: 'image', id: '12', contentProvider: { type: 'line' }, imageSet: { id: 'S1', index: 2, total: 3 } } }),
    { message_id: '12', chat_id: 'Cgrp', user_id: 'Uabc', type: 'image', body: '', set_id: 'S1', set_index: 2, set_total: 3 }));
ok('photo from an outside link keeps the https link only',
  inboxRowFromEvent({ source: grp, message: { type: 'image', id: '13', contentProvider: { type: 'external', originalContentUrl: 'https://x.test/a.jpg' } } }).body === 'https://x.test/a.jpg'
  && inboxRowFromEvent({ source: grp, message: { type: 'image', id: '14', contentProvider: { type: 'external', originalContentUrl: 'http://x.test/a.jpg' } } }).body === '');
ok('stickers and private chats are not kept',
  inboxRowFromEvent({ source: grp, message: { type: 'sticker', id: '15' } }) === null
  && inboxRowFromEvent({ source: { type: 'user', userId: 'U1' }, message: { type: 'text', id: '16', text: 'x' } }) === null);

// 3) quoted album comes back in order
const got = collectQuoted([
  { message_id: '30', type: 'image', body: '', set_index: 3 },
  { message_id: '28', type: 'image', body: '', set_index: 1 },
  { message_id: '29', type: 'image', body: '', set_index: 2 },
]);
ok('album photos in the order they were sent', eq(got.images.map(i => i.messageId), ['28', '29', '30']) && got.texts.length === 0);
ok('quoted text', eq(collectQuoted([{ message_id: '1', type: 'text', body: ' บูธ 1A1 ไฟดับ ' }]).texts, ['บูธ 1A1 ไฟดับ']));
ok('nothing found -> empty', eq(collectQuoted(null), { texts: [], images: [] }));

// 4) photo types the bucket takes
ok('jpeg/png/webp allowed, others not', imageExt('image/jpeg') === 'jpg' && imageExt('image/PNG; x=1') === 'png'
  && imageExt('image/webp') === 'webp' && imageExt('image/gif') === '' && imageExt('') === '');

// 5) LINE signature
const secret = 'abc123secret';
const raw = JSON.stringify({ destination: 'U1', events: [{ type: 'message', message: { type: 'text', text: 'ใบงาน' } }] });
const sig = crypto.createHmac('sha256', secret).update(raw).digest('base64');
ok('correct signature accepted', await verifySignature(secret, raw, sig));
ok('changed body rejected', !(await verifySignature(secret, raw.replace('ใบงาน', 'xx'), sig)));
ok('wrong secret / missing signature rejected', !(await verifySignature('other', raw, sig)) && !(await verifySignature(secret, raw, '')));

// 6) the bot's answer
const text = 'บูธ A12 ไฟดับ ด่วน';
const r1 = buildDraftReply({ text, images: ['a', 'b'] }, { parsed: LineParse.parseLineJob(text), appUrl: 'https://example.test/app/' });
ok('answer shows booth, category, photo count and the link',
  r1.split('\n')[0] === '📥 รับร่างใบงานแล้ว' && r1.split('\n')[1] === 'บูธ A12 · งานเร่งด่วน · รูป 2 รูป'
  && r1.includes('รอ Counter') && r1.endsWith('https://example.test/app/'), r1);
const r2 = buildDraftReply({ text: '', images: ['a'] }, { merged: true, failedImages: 1 });
ok('merged answer and failed photos', r2.includes('เพิ่มเข้าร่างใบงานเดิมแล้ว') && r2.includes('เก็บรูปไม่ได้ 1 รูป') && !r2.includes('""'), r2);
ok('long text is cut', buildDraftReply({ text: 'ก'.repeat(300), images: [] }).length < 200);
ok('how-to mentions both ways', HOW_TO.includes('ตอบกลับ') && HOW_TO.includes('#ใบงาน'));

// 7) line-parse.js still loads where there is no window (Edge Function / Deno uses globalThis)
const g = globalThis;
delete g.LineParse;
const src = (await import('node:fs')).readFileSync(new URL('../../../line-parse.js', import.meta.url), 'utf8');
new Function('module', '"use strict";' + src)(undefined);
ok('line-parse.js sets globalThis.LineParse without module/window', typeof g.LineParse?.parseLineJob === 'function');

const failed = results.filter(r => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
