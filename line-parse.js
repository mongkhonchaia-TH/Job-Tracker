// อ่านข้อความใบงานที่แชร์/คัดลอกมาจาก LINE แล้วแยก บูธ / ประเภทงาน / วัน-เวลานัด / รายละเอียด
// ใช้ได้ทั้งในหน้าเว็บ (window.LineParse) และในการทดสอบด้วย Node (require)
// หลักการ: ไม่แน่ใจให้เว้นว่างดีกว่าเดาผิด ผู้ส่งใบงานแก้ได้ทุกช่องก่อนกดส่ง
(function (root) {
  'use strict';

  // ---------- คำที่ใช้จัดประเภท (เพิ่มคำใหม่ได้ที่นี่) ----------
  // เรียงตามลำดับความสำคัญ: นัดหมาย > เร่งด่วน > แก้ไข > เพิ่มเติม > ทั่วไป
  const URGENT_WORDS = ['ด่วน', 'ไฟดับ', 'ไม่มีไฟ', 'ไฟไม่ติด', 'ไฟไม่เข้า', 'ไฟไม่มา', 'ใช้ไม่ได้', 'ช็อต', 'ช๊อต', 'ช็อท', 'ช้อต',
    'ทริป', 'ทริบ', 'ตัดบ่อย', 'เบรกเกอร์ตัด', 'เบรคเกอร์ตัด', 'เบรกเกอร์ทริป', 'เบรคเกอร์ทริป', 'ไฟตก', 'ไฟรั่ว', 'ไฟดูด',
    'ไฟกระพริบ', 'ไฟกะพริบ', 'ไหม้', 'ควัน'];
  const CHANGE_WORDS = ['แก้', 'เก็บ', 'ย้าย', 'เปลี่ยน', 'ถอด', 'รื้อ', 'ลดขนาด', 'ลด', 'ปรับ'];
  const ADD_WORDS = ['เพิ่ม'];
  // ตัวอักษรนำหน้าตัวเลขที่เป็นชนิดสาย/อุปกรณ์/หน่วย ไม่ใช่เลขบูธ
  const NOT_BOOTH_PREFIXES = new Set(['VCT', 'THW', 'NYY', 'VAF', 'IEC', 'MCB', 'MCCB', 'RCBO', 'RCD', 'ELCB', 'LED', 'NO', 'QTY',
    'PCS', 'SQ', 'MM', 'CM', 'KW', 'KVA', 'HP', 'AC', 'DC', 'TV', 'PC', 'NCC']); // NCC = เมนของเราเอง (ชนิดเบรกเกอร์) ไม่ใช่บูธ

  const CATEGORY = { appt: 'งานนัดหมาย', urgent: 'งานเร่งด่วน', change: 'งานแก้ไข', add: 'งานเพิ่มเติม', general: 'งานทั่วไป' };

  // ---------- ตัวช่วย ----------
  const THAI_DIGITS = '๐๑๒๓๔๕๖๗๘๙';
  function normalizeDigits(s) {
    return s.replace(/[๐-๙]/g, (d) => String(THAI_DIGITS.indexOf(d)));
  }
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  function validDate(y, m, d) {
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }
  // ไม่บอกปี: นัดหมายเป็นเรื่องข้างหน้า ย้อนหลังได้ไม่เกิน 60 วัน ("2/1" ที่ส่งมา 30 ธ.ค. คือปีหน้า, "31/12" ที่ส่งมา 2 ม.ค. คือปีที่แล้ว)
  function toYear(yStr, now, mo, d) {
    if (!yStr) {
      const y = now.getFullYear(), days = (new Date(y, mo - 1, d) - now) / 86400000;
      return days < -60 ? y + 1 : days > 305 ? y - 1 : y;
    }
    let y = parseInt(yStr, 10);
    if (y < 100) y += y >= 40 ? 2500 : 2000; // 69 -> 2569 (พ.ศ.), 26 -> 2026
    if (y > 2400) y -= 543;
    return y;
  }

  // คำเลขไทย 1-12 (ชั่วโมง)
  const HOUR_WORDS = { 'หนึ่ง': 1, 'นึง': 1, 'สอง': 2, 'สาม': 3, 'สี่': 4, 'ห้า': 5, 'หก': 6, 'เจ็ด': 7, 'แปด': 8, 'เก้า': 9,
    'สิบ': 10, 'สิบเอ็ด': 11, 'สิบสอง': 12 };
  const HOUR = '(สิบเอ็ด|สิบสอง|สิบ|หนึ่ง|นึง|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|\\d{1,2})';
  // นาที: "ครึ่ง", คำเลขที่ลงท้ายด้วยสิบ/สิบห้า (เช่น ห้าสิบ, สี่สิบห้า), หรือ ตัวเลข/คำเลข + "นาที"
  const UNIT_WORD = '(?:เอ็ด|หนึ่ง|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า)';
  const MIN = `(ครึ่ง|(?:\\d{1,2}|(?:(?:ยี่|สาม|สี่|ห้า)?สิบ)?${UNIT_WORD}?)\\s*นาที|(?:ยี่|สาม|สี่|ห้า)?สิบ(?:ห้า)?)`;

  function hourValue(s) {
    if (/^\d+$/.test(s)) return parseInt(s, 10);
    return HOUR_WORDS[s];
  }
  function thaiNumber(s) { // 0-59
    if (/^\d+$/.test(s)) return parseInt(s, 10);
    const units = { 'เอ็ด': 1, 'หนึ่ง': 1, 'สอง': 2, 'สาม': 3, 'สี่': 4, 'ห้า': 5, 'หก': 6, 'เจ็ด': 7, 'แปด': 8, 'เก้า': 9 };
    let n = 0;
    const m = s.match(/^(?:(ยี่|สาม|สี่|ห้า)?(สิบ))?(.*)$/);
    if (m && m[2]) n += m[1] ? { 'ยี่': 2, 'สาม': 3, 'สี่': 4, 'ห้า': 5 }[m[1]] * 10 : 10;
    const rest = m ? m[3] : s;
    if (rest) {
      if (units[rest] === undefined) return null;
      n += units[rest];
    }
    return n;
  }
  function minuteValue(s) {
    if (!s) return 0;
    if (s === 'ครึ่ง') return 30;
    const n = thaiNumber(s.replace(/\s*นาที$/, ''));
    return n !== null && n >= 0 && n <= 59 ? n : null;
  }
  function clock(h, m) {
    if (h === null || h === undefined || isNaN(h) || h < 0 || h > 23 || m === null || m < 0 || m > 59) return null;
    return `${pad(h)}:${pad(m)}`;
  }

  // หาเวลาทุกแบบในข้อความ: คืน [{ index, end, time, unclear }]
  function findTimes(s) {
    const out = [];
    const add = (m, time, unclear) => out.push({ index: m.index, end: m.index + m[0].length, time: time || '', unclear: Boolean(unclear) });
    let m;

    // บ่าย: บ่ายโมง, บ่ายสาม, บ่าย 3 โมงครึ่ง, บ่ายสามห้าสิบ, บ่าย 3.20
    const reAfternoon = new RegExp(`บ่าย\\s*(?:(โมง)|${HOUR}\\s*(?:โมง)?)\\s*(?:[:.]\\s*(\\d{2})|${MIN})?`, 'g');
    while ((m = reAfternoon.exec(s))) {
      let h = m[1] ? 1 : hourValue(m[2]);
      if (h >= 1 && h <= 6) h += 12;
      const min = m[3] ? parseInt(m[3], 10) : minuteValue(m[4]);
      add(m, clock(h, min));
    }
    // ทุ่ม: ทุ่มนึง, 2 ทุ่ม, สองทุ่มครึ่ง
    const reEvening = new RegExp(`(?:${HOUR}\\s*ทุ่ม|ทุ่ม\\s*(?:นึง|หนึ่ง)?)\\s*${MIN}?`, 'g');
    while ((m = reEvening.exec(s))) {
      const n = m[1] ? hourValue(m[1]) : 1;
      add(m, n >= 1 && n <= 5 ? clock(18 + n, minuteValue(m[2])) : null);
    }
    // ตี 1-5
    const reNight = new RegExp(`ตี\\s*${HOUR}\\s*${MIN}?`, 'g');
    while ((m = reNight.exec(s))) {
      const n = hourValue(m[1]);
      if (n >= 1 && n <= 5) add(m, clock(n, minuteValue(m[2])));
    }
    // เที่ยง / เที่ยงคืน
    const reNoon = new RegExp(`เที่ยง(คืน)?\\s*${MIN}?`, 'g');
    while ((m = reNoon.exec(s))) add(m, clock(m[1] ? 0 : 12, minuteValue(m[2])));
    // X โมง (เช้า/เย็น/ตรง) (นาที) (เย็น)
    const reHour = new RegExp(`(?<!บ่าย\\s*)${HOUR}\\s*โมง\\s*(เช้า|เย็น|ตรง)?\\s*${MIN}?\\s*(เช้า|เย็น)?`, 'g');
    while ((m = reHour.exec(s))) {
      if (/บ่าย\s*$/.test(s.slice(0, m.index))) continue;
      const n = hourValue(m[1]);
      const part = m[2] || m[4] || '';
      const min = minuteValue(m[3]);
      let h = null;
      let unclear = false;
      if (part === 'เช้า') h = n >= 1 && n <= 12 ? n : null;
      else if (part === 'เย็น') h = n >= 1 && n <= 11 ? n + 12 : null;
      else if (n >= 13 && n <= 23) h = n;
      else if (n >= 7 && n <= 12) h = n;
      else unclear = true; // 1-6 โมง: เช้าหรือบ่ายไม่ชัด
      add(m, unclear ? null : clock(h, min), unclear);
    }
    // 15:50 / 15.50 น. (ไม่นับขนาดสาย 2x2.50 หรือ 1.50 เมตร)
    const reClock = /(?<![\dx×*.:\/])([01]?\d|2[0-3])\s*[:.]\s*([0-5]\d)(?![\d])(?!\s*(?:เมตร|ม\.|มม|ซม|mm|cm|sq|ตร|A\b|แอมป์|V\b|โวลต์))/g;
    while ((m = reClock.exec(s))) {
      if (/(บ่าย|ตี)\s*$/.test(s.slice(0, m.index))) continue; // ส่วนหนึ่งของ "บ่าย 3.20" ที่นับไปแล้ว
      add(m, clock(parseInt(m[1], 10), parseInt(m[2], 10)));
    }
    // 15 นาฬิกา
    const reOclock = /(?<![\d.])(\d{1,2})\s*นาฬิกา/g;
    while ((m = reOclock.exec(s))) add(m, clock(parseInt(m[1], 10), 0));

    // ซ้อนกัน: เก็บอันที่เริ่มก่อน / ยาวกว่า
    out.sort((a, b) => a.index - b.index || (b.end - b.index) - (a.end - a.index));
    const kept = [];
    for (const t of out) {
      if (kept.length && t.index < kept[kept.length - 1].end) continue;
      kept.push(t);
    }
    return kept;
  }

  const MONTHS = [
    ['ม.ค.', 'มกรา'], ['ก.พ.', 'กุมภา'], ['มี.ค.', 'มีนา'], ['เม.ย.', 'เมษา'], ['พ.ค.', 'พฤษภา'], ['มิ.ย.', 'มิถุนา'],
    ['ก.ค.', 'กรกฎา'], ['ส.ค.', 'สิงหา'], ['ก.ย.', 'กันยา'], ['ต.ค.', 'ตุลา'], ['พ.ย.', 'พฤศจิกา'], ['ธ.ค.', 'ธันวา']
  ];
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const noDot = (x) => x.replace(/\./g, '');
  // จุดในชื่อย่อจะพิมพ์หรือไม่พิมพ์ก็ได้: ม.ค. / ม.ค / มค
  const MONTH_RE = MONTHS.map(([a, b]) => `${esc(a).replace(/\\\./g, '\\.?')}(?![ก-๎])|${b}(?:คม|ยน|พันธ์)?`).join('|');

  const DATE_SLASH = /(?<![A-Za-z\d\/.])(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?![A-Za-z\d\/]|\.\d(?![\d:]))/g; // ไม่ใช่ HB2/4 และสาย 2/1.5
  const DATE_MONTH = new RegExp(`(?<!\\d)(\\d{1,2})\\s*(${MONTH_RE})(?:\\s*(\\d{4}|\\d{2})(?!\\d|[:.]\\d|\\s*(?:จุด|ตัว|ดวง|ชุด|เส้น|อัน|คน|หลอด|เมตร|ปลั๊ก|แผง|เครื่อง|บูธ(?!\\s*[A-Za-z])|โมง|นาฬิกา|ทุ่ม|น\\.)))?`, 'g');
  const DATE_DAY = /วันที่\s*(\d{1,2})(?![\d\/])/g;
  const MONTH_NEXT = new RegExp(`^\\s*(?:${MONTH_RE})`);

  // เลข a/b ที่ไม่ใช่วันที่: ขนาดท่อ (1/2 นิ้ว, ท่อ EMT 3/4) และบูธคู่ที่เว้นวรรค (HB 2/4) — "ท่อ 25/1", "TV 25/1", "CB 1/2 เวลา 10:00" เป็นวันที่
  const NOT_ZONE = new Set(['CB', 'DB', 'MB', 'AV', 'QC', 'PM']);
  function notDate(m, raw, tail) {
    const a = parseInt(m[1], 10), b = parseInt(m[2], 10);
    if (m[3] || /วันที่\s*$/.test(raw) || /^\s*(?:เวลา|\d{1,2}[:.]\d{2})/.test(tail)) return false;
    if (a % 2 && a < b && (b === 2 || b === 4 || b === 8) && (/^\s*(?:นิ้ว|หุน|["”″])/.test(tail) || /(?:ท่อ(?:อ่อน|แข็ง|เหล็ก|ร้อยสาย|เฟล็กซ์)?|ข้องอ|ข้อต่อ)\s*(?:[A-Za-z]{2,4}\s*)?$/.test(raw))) return true;
    const zone = /(\d\s*)?\b([A-Za-z]{1,2}) $/.exec(raw), z = zone && zone[2].toUpperCase();
    return !!zone && !zone[1] && (b === a + 1 || b === a + 2) && !NOT_BOOTH_PREFIXES.has(z) && !NOT_ZONE.has(z);
  }

  // วันนัดในข้อความ ('' = ไม่มี) ข้ามวันที่ของเรื่องที่เกิดไปแล้ว ("แจ้งเมื่อ 3/1", "ไฟดับตั้งแต่ 10 ม.ค.") แล้วดูวันถัดไปในข้อความ
  function findDate(s, now) {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const shift = (days) => ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() + days));
    const before = (m) => s.slice(0, m.index).replace(/วันที่\s*$/, '');
    const after = (m) => s.slice(m.index + m[0].length);
    const happened = (m, past) => /เมื่อ\s*$/.test(before(m)) || (past && /ตั้งแต่\s*$/.test(before(m)));
    if (/มะรืน/.test(s)) return shift(2);
    if (/พรุ่งนี้/.test(s)) return shift(1);
    for (const m of s.matchAll(DATE_SLASH)) {
      if (notDate(m, s.slice(0, m.index), after(m))) continue;
      const mo = parseInt(m[2], 10), d = parseInt(m[1], 10), y = toYear(m[3], now, mo, d);
      const date = `${y}-${pad(mo)}-${pad(d)}`;
      if (validDate(y, mo, d) && !happened(m, date < shift(0))) return date;
    }
    for (const m of s.matchAll(DATE_MONTH)) {
      const mo = MONTHS.findIndex(([a, b]) => noDot(m[2]) === noDot(a) || m[2].startsWith(b)) + 1;
      const d = parseInt(m[1], 10);
      let y = toYear(m[3], now, mo, d);
      // เลขหลังชื่อเดือนที่ห่างจากปีนี้เกิน 1 ปี ไม่ใช่ปี
      if (Math.abs(y - now.getFullYear()) > 1) y = toYear('', now, mo, d);
      const date = `${y}-${pad(mo)}-${pad(d)}`;
      if (mo > 0 && validDate(y, mo, d) && !happened(m, date < shift(0))) return date;
    }
    for (const m of s.matchAll(DATE_DAY)) {
      const d = parseInt(m[1], 10), gone = now.getDate() - d, tail = after(m);
      const nextSaid = /^\s*เดือนหน้า/.test(tail) || /เดือนหน้า\s*$/.test(before(m));
      if (MONTH_NEXT.test(tail) || /^\s*เดือน(?:ที่แล้ว|ก่อน)/.test(tail) || /(?<!สิ้น)เดือน(?:ที่แล้ว|ก่อน)\s*$/.test(before(m)) || happened(m, gone > 0 && !nextSaid)) continue;
      // บอกแค่วันที่ และผ่านไปเกิน 7 วันแล้ว = เดือนหน้า ("วันที่ 2" ที่ส่งมาวันที่ 30)
      const next = nextSaid || (gone > 7 && !/^\s*เดือนนี้/.test(tail));
      const of = new Date(now.getFullYear(), now.getMonth() + (next ? 1 : 0), 1);
      if (validDate(of.getFullYear(), of.getMonth() + 1, d)) return `${of.getFullYear()}-${pad(of.getMonth() + 1)}-${pad(d)}`;
    }
    if (/วันนี้/.test(s)) return shift(0);
    return '';
  }

  // เลขบูธ: ตัวอักษร 1-3 ตัว + ตัวเลข เช่น HA 11, HA5, JK45, hc-10 บูธย่อย C08.1 และบูธคู่ TV05-06
  // (ไม่นับ 5A, 15A/S, VCT 2x2.5, x2, เวลา 10.30, ความยาว 1.50 เมตร)
  const AFTER_SIZE = /^[ \t]*(?:มม|ซม|เมตร|นิ้ว|ม\.|น\.(?!ส)|ตร\.?[ \t]*ม|ตารางเมตร|ตัน(?![ก-ฮ])|แอมป์|โวลต์|วัตต์|(?:mm|cm|sq|kw)(?![a-z])|[AV](?!\s*[A-Za-z]))/i;
  const AFTER_COUNT = /^[ \t]*(?:จุด|ตัว(?!แทน)|ชุด(?!ไฟ)|อัน|ดวง|เส้น|หัว|ลูก|แผง|ม้วน|เครื่อง)/; // "HA11-12 จุด" = 12 จุด ไม่ใช่บูธ 11 ถึง 12
  // ตัวอักษรที่มักเป็นขนาดหรือรุ่นเมื่อตามด้วยเลขตัวเดียวกับจุด: P3.9, W1.2, H2.5, T5.8, V1.2, USB3.0 (H02.5 ที่มีศูนย์นำยังเป็นบูธ)
  const SIZE_PREFIXES = new Set(['P', 'W', 'H', 'L', 'D', 'T', 'V', 'M', 'R', 'IP', 'BT', 'DP', 'CAT', 'USB', 'VER', 'REV']);
  function scanBooths(s) {
    const re = /(?<![A-Za-z0-9\/])([A-Za-z]{1,3})([ \-]?)(\d{1,4})(?:\.(\d{1,2})|-(\d{2,4}))?(?![A-Za-z0-9\/])(?![.x×*]\d)/g;
    const found = [];
    let m;
    while ((m = re.exec(s))) {
      const prefix = m[1].toUpperCase();
      const num = m[3], sub = m[4], to = m[5];
      const spaced = m[2] === ' ', zero = num.length > 1 && num[0] === '0';
      const after = s.slice(re.lastIndex);
      const preferred = /(บูธ|booth|คูหา)\s*(?:no\.?|เลขที่|ที่|:)?\s*$/i.test(s.slice(Math.max(0, m.index - 16), m.index));
      if (prefix === 'X' && !preferred && !zero) continue; // "ปลั๊ก x2" คือจำนวน
      // TV05 เป็นบูธ แต่ "TV 2 เครื่อง" และ "TV55 นิ้ว" ไม่ใช่
      if (NOT_BOOTH_PREFIXES.has(prefix) && !(prefix === 'TV' && !spaced && (zero || (preferred && !AFTER_SIZE.test(after))))) continue;
      if (sub && !preferred) {
        if (sub.length > 1 || (spaced && !zero)) continue; // "B 10.30" อาจเป็นเวลา
        if (num.length === 1 && SIZE_PREFIXES.has(prefix)) continue;
        if (!zero && AFTER_SIZE.test(after)) continue;
      }
      const range = to && to.length === num.length && Number(to) > Number(num) && (to[0] === '0' || !(AFTER_SIZE.test(after) || AFTER_COUNT.test(after)));
      found.push({ code: prefix + num + (sub ? '.' + sub : range ? '-' + to : ''), preferred, index: m.index, end: re.lastIndex - (to && !range ? to.length + 1 : 0) });
    }
    return found;
  }
  function findBooths(s) {
    const found = scanBooths(s).sort((a, b) => (b.preferred - a.preferred) || (a.index - b.index));
    return [...new Set(found.map((f) => f.code))];
  }

  function cleanText(raw) {
    let s = String(raw || '').replace(/\r\n?/g, '\n').replace(/[​-‍﻿]/g, '').replace(/ /g, ' ');
    s = normalizeDigits(s);
    s = s.replace(/(^|[\s,(])@[^\s@,]+/g, '$1'); // ชื่อที่แท็กใน LINE
    return s.split('\n').map((line) => line.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  function firstWord(s, words) {
    let best = null;
    for (const w of words) {
      const i = s.indexOf(w);
      if (i >= 0 && (best === null || i < best.i)) best = { i, w };
    }
    return best ? best.w : '';
  }

  function parseLineJob(raw, now) {
    now = now || new Date();
    const text = cleanText(raw);
    const booths = findBooths(text);

    // นัดหมาย: มีคำว่า "นัด" (ไม่ใช่ "ถนัด") หรือมีเวลาต่อจาก "ตอน"/"เวลา"
    const times = findTimes(text);
    const apptWord = text.search(/(?<!ถ)นัด/);
    let picked = null;
    if (apptWord >= 0) {
      picked = times.find((t) => t.index >= apptWord) || times[0] || null;
    } else {
      picked = times.find((t) => /(ตอน|เวลา)\s*$/.test(text.slice(Math.max(0, t.index - 8), t.index))) || null;
    }
    const isAppointment = apptWord >= 0 || picked !== null;
    const scheduledTime = isAppointment && picked && picked.time ? picked.time : '';
    const scheduledDate = isAppointment ? (findDate(text, now) || ymd(now)) : '';

    let category = CATEGORY.general;
    let reason = '';
    if (isAppointment) { category = CATEGORY.appt; reason = apptWord >= 0 ? 'นัด' : 'เวลา'; }
    else if ((reason = firstWord(text, URGENT_WORDS))) category = CATEGORY.urgent;
    else if ((reason = firstWord(text, CHANGE_WORDS))) category = CATEGORY.change;
    else if ((reason = firstWord(text, ADD_WORDS))) category = CATEGORY.add;

    return {
      text,
      booth: booths[0] || '',
      booths,
      category,
      reason,
      isAppointment,
      scheduledDate,
      scheduledTime,
      timeUnclear: isAppointment && !scheduledTime
    };
  }

  // ---------- ประวัติบูธ: อ่านว่า "เพิ่ม/เก็บ อะไร กี่ชิ้น" จากข้อความใบงาน ----------
  // ไม่แน่ใจให้ข้ามดีกว่าเดาผิด: อ่านไม่ออกก็ยังเห็นใบงานนั้นใน "ทุกงาน" พร้อมข้อความเต็ม
  const ITEM_VERBS = [
    { w: 'เพิ่ม', kind: 'add' },
    { w: 'เก็บ', kind: 'remove' }, { w: 'ถอด', kind: 'remove' }, { w: 'รื้อ', kind: 'remove' }
  ];
  const ITEM_UNITS = 'ตัว|ดวง|จุด|ชุด|อัน|เส้น|ตู้|ช่อง|หัว|ลูก|แผง|ม้วน|เมตร';
  const NUM_WORDS = { 'หนึ่ง': 1, 'นึง': 1, 'สอง': 2, 'สาม': 3, 'สี่': 4, 'ห้า': 5, 'หก': 6, 'เจ็ด': 7, 'แปด': 8, 'เก้า': 9, 'สิบ': 10 };
  const QTY_RE = new RegExp(
    `(?:จำนวน\\s*)?(?<![\\d.])(\\d{1,4}|${Object.keys(NUM_WORDS).join('|')})\\s*(${ITEM_UNITS})` +
    `|(?<![\\dA-Za-z])[x×]\\s*(\\d{1,4})(?![\\d.])`);
  // คำที่บอกว่าชื่ออุปกรณ์จบแล้ว
  const ITEM_STOPS = ['ลงให้', 'ให้', 'ลง', 'ค่ะ', 'คะ', 'ครับ', 'นะ', 'ลูกค้า', 'รบกวน', 'ตรง', 'หน้า', 'จุดที่', 'ด้วย', 'ก่อน',
    'หน่อย', 'เพราะ', 'เนื่องจาก', 'ที่', 'ไว้', 'เพื่อ', 'สำหรับ', 'ใน', 'ไป', 'จ้า', 'จ้ะ', 'ค่า', 'ขอบคุณ'];

  // ชื่อบูธสำหรับแสดงและค้นหา: "c 08.1" -> C08.1, "HA-11" -> HA11, "Tv05-06" -> TV05-06 (จุดและขีดระหว่างตัวเลขต้องอยู่ครบ: C2.2 ไม่ใช่ C22)
  function normalizeBooth(s) {
    return normalizeDigits(String(s || '')).toUpperCase()
      .replace(/^\s*(?:บูธ|BOOTH|คูหา)\s*(?:NO\.?|เลขที่|ที่)?[\s:.\-_]*(?=[A-Z]{1,3}[\s\-_.]*\d)/, '')
      .replace(/\s+/g, '')
      .replace(/(^|[^A-Z])([A-Z]{1,3})[\-_.]+(?=\d)/g, '$1$2')
      .replace(/^[\-_.,;:]+|[\-_.,;:]+$/g, '');
  }
  // บูธเดียวกันที่พิมพ์ต่างกัน ได้รหัสเดียวกัน: B2 = B02, C2.2 = C02.2 = C02-2 (ผังฮอลล์ 3 มิติก็นับแบบนี้), เวที-1 = เวที 1
  function boothId(s) {
    return normalizeBooth(s)
      .replace(/^([A-Z]+\d{2,})[\-\/](\d)$/, '$1.$2')
      .replace(/(\d?)[\-_.]+(?=(\d?))/g, (m, a, b) => (a && b ? m : a))
      .replace(/([A-Z\-.])0+(?=\d)/g, '$1');
  }
  // บูธนี้ตรงกับคำค้นไหม / exact = กดมาจากบูธ: เอาบูธนั้นบูธเดียว (รวมใบที่เขียนหลายบูธ เช่น "H25,H26")
  function boothMatches(booth, query, exact) {
    const q = normalizeBooth(query), name = normalizeBooth(booth);
    if (!q || !name) return false;
    const qid = boothId(q);
    const ids = [boothId(name), ...name.split(/[,+&\/(]|และ|กับ|-(?=[A-Z])/).filter(Boolean).map(boothId)];
    if (exact) return ids.includes(qid);
    return name.includes(q) || ids.some((id) => id === qid || id.startsWith(qid + '.') || id.startsWith(qid + '-'));
  }

  function stripBoothCodes(s) {
    let out = '', at = 0;
    for (const f of scanBooths(s)) { out += s.slice(at, f.index) + ' '; at = f.end; }
    return (out + s.slice(at)).replace(/(บูธ|booth|คูหา)\s*(no\.?|เลขที่|:)?/gi, ' ');
  }

  function readItem(kind, rest) {
    rest = rest.replace(/^\s*เติม/, ''); // "เพิ่มเติม" ไม่ใช่การเพิ่มของ
    let stop = rest.length;
    for (const w of ITEM_STOPS) {
      const i = rest.indexOf(w);
      if (i >= 0 && i < stop) stop = i;
    }
    const q = QTY_RE.exec(rest);
    let nameEnd = stop;
    let qty = 1, unit = '', qtyGuessed = true;
    if (q && (q.index < stop || q.index - stop <= 12)) {
      if (q.index < stop) nameEnd = q.index;
      if (q[3]) qty = parseInt(q[3], 10);
      else { qty = /^\d+$/.test(q[1]) ? parseInt(q[1], 10) : NUM_WORDS[q[1]]; unit = q[2]; }
      qtyGuessed = false;
    }
    const name = rest.slice(0, nameEnd).replace(/\s+/g, ' ').replace(/^[\s:\-]+|[\s:\-.]+$/g, '').slice(0, 40).trim();
    if (!name || !qty) return null;
    return { kind, name, qty, unit, qtyGuessed };
  }

  function parseBoothItems(raw) {
    const text = stripBoothCodes(cleanText(raw));
    const out = [];
    let lastKind = '';
    for (const part of text.split(/และ|กับ|[\n,;]/)) {
      // ตำแหน่งคำกริยาทั้งหมดในท่อนนี้ (ไม่นับ "ไม่ต้องเก็บ")
      const hits = [];
      for (const v of ITEM_VERBS) {
        let i = part.indexOf(v.w);
        while (i >= 0) {
          if (!/ไม่(ต้อง)?\s*$/.test(part.slice(Math.max(0, i - 8), i))) hits.push({ i, len: v.w.length, kind: v.kind });
          i = part.indexOf(v.w, i + 1);
        }
      }
      hits.sort((a, b) => a.i - b.i);
      if (!hits.length) {
        if (lastKind && QTY_RE.test(part)) {
          const it = readItem(lastKind, part);
          if (it) out.push(it);
        }
        continue;
      }
      hits.forEach((h, k) => {
        const end = k + 1 < hits.length ? hits[k + 1].i : part.length;
        lastKind = h.kind;
        const it = readItem(h.kind, part.slice(h.i + h.len, end));
        if (it) out.push(it);
      });
    }
    return out;
  }

  const api = { parseLineJob, findBooths, findTimes, findDate, cleanText, parseBoothItems, normalizeBooth, boothId, boothMatches };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LineParse = api;
})(typeof window !== 'undefined' ? window : this);
