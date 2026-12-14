// Event plan analysis (setup screen): finds pit dots, used pits (blue rings), the pit grid and pit names, walls and booth
// boxes, and booth names from OCR words. Pure JS on RGBA pixels; runs in the page (window.PlanAnalyze) and in Node tests.
// Pit naming: docs/floor-plan-holes.md. All coordinates are pixels of the stored plan image.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PlanAnalyze = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const median = (arr) => {
    if (!arr.length) return 0;
    const s = arr.slice().sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };

  // Pit dots are orange-red (255,63,0): hue about 15°. Red text (255,0,0) has hue 0°, so it is never a dot. Where a wall
  // line crosses a dot its edges are dark orange (79,19,0), (112,30,5); on the Hall 5–6 plan that colour appears nowhere else.
  function isDotPx(r, g, b) {
    if (r < 60 || g < b || g > r) return false;
    const mn = b;
    if ((r - mn) / r < (r >= 180 ? 0.45 : 0.6)) return false;
    const hue = 60 * (g - b) / (r - mn);
    return hue >= 7 && hue <= 28;
  }
  // Rings and cable lines are blue (0,0,255) with lighter edges (63,63,255), (127,127,255).
  function isBluePx(r, g, b) {
    return b >= 150 && r <= 170 && g <= 170 && b - Math.max(r, g) >= 60;
  }

  // ---- dots ----
  function findDots(img) {
    const { width: w, height: h, data } = img;
    const cls = new Uint8Array(w * h);
    for (let i = 0, p = 0; i < cls.length; i++, p += 4) if (isDotPx(data[p], data[p + 1], data[p + 2])) cls[i] = 1;
    // A thin wall or cable line drawn across a dot splits it in two (lines D and H on the Hall 5–6 plan). Bridge short
    // dark or blue gaps between dot pixels, along rows and then columns, so the dot is found whole.
    const G = Math.max(3, Math.round(0.0012 * Math.max(w, h)));
    const bridgeable = (k) => { const p = k * 4, r = data[p], g = data[p + 1], b = data[p + 2]; return r + g + b < 450 || isBluePx(r, g, b); };
    const bridge = (start, step, len) => {
      let last = -1; // index along the line of the last dot pixel
      for (let k = 0; k < len; k++) {
        const q = start + k * step;
        if (cls[q] === 1) {
          if (last >= 0 && k - last > 1 && k - last - 1 <= G) {
            let ok = true;
            for (let j = last + 1; j < k; j++) if (!bridgeable(start + j * step)) { ok = false; break; }
            if (ok) for (let j = last + 1; j < k; j++) cls[start + j * step] = 1;
          }
          last = k;
        }
      }
    };
    for (let y = 0; y < h; y++) bridge(y * w, 1, w);
    for (let x = 0; x < w; x++) bridge(x, w, h);
    const comps = [];
    const stack = [];
    for (let i = 0; i < cls.length; i++) {
      if (cls[i] !== 1) continue;
      cls[i] = 2; stack.length = 0; stack.push(i);
      let n = 0, sx = 0, sy = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
      while (stack.length) {
        const k = stack.pop();
        const x = k % w, y = (k - x) / w;
        n++; sx += x; sy += y;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx; if (xx < 0 || xx >= w) continue;
            const q = yy * w + xx;
            if (cls[q] === 1) { cls[q] = 2; stack.push(q); }
          }
        }
      }
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      if (n < 6) continue;
      if (Math.max(bw, bh) / Math.min(bw, bh) > 1.6) continue;
      if (n / (bw * bh) < 0.55) continue;
      comps.push({ x: sx / n, y: sy / n, r: Math.sqrt(n / Math.PI), n });
    }
    const med = median(comps.map(c => c.n));
    return comps.filter(c => c.n >= 0.3 * med && c.n <= 3 * med).map(c => ({ x: c.x, y: c.y, r: c.r }));
  }

  // ---- used pits: a blue ring around the dot (on the real plan the ring touches the dot: 1.1–2.1 × dot r) ----
  function findRings(img, dots) {
    const { width: w, height: h, data } = img;
    const ks = [1.3, 1.5, 1.7, 1.9, 2.1];
    return dots.map(d => {
      let hits = 0;
      for (let a = 0; a < 32; a++) {
        const ca = Math.cos(a * Math.PI / 16), sa = Math.sin(a * Math.PI / 16);
        for (const k of ks) {
          const x = Math.round(d.x + ca * k * d.r), y = Math.round(d.y + sa * k * d.r);
          if (x < 0 || y < 0 || x >= w || y >= h) continue;
          const p = (y * w + x) * 4;
          if (isBluePx(data[p], data[p + 1], data[p + 2])) { hits++; break; }
        }
      }
      return hits >= 0.7 * 32;
    });
  }

  // ---- cables: the blue line from each ring to the booth it feeds ----
  // Pixels (x, y pairs, flat) of the blue component touching each ringed dot; null for unringed dots, and for rings
  // that share one blue component (ambiguous) or whose component is huge (not a cable).
  function findCables(img, dots, used) {
    const { width: w, height: h, data } = img;
    const owner = new Uint16Array(w * h);
    const cap = Math.max(1000, Math.round(0.02 * w * h));
    const blueAt = (k) => { const p = k * 4; return isBluePx(data[p], data[p + 1], data[p + 2]); };
    const darkAt = (k) => { const p = k * 4; return data[p] + data[p + 1] + data[p + 2] < 450; };
    // walls are drawn over rings and cables: step over up to G dark pixels (same gap as for dots)
    const G = Math.max(3, Math.round(0.0012 * Math.max(w, h)));
    const out = dots.map(() => null);
    let ord = 0;
    const ordToDot = [];
    dots.forEach((d, i) => {
      if (!used[i] || ord >= 65534) return;
      const me = ++ord; ordToDot[me] = i;
      const stack = [], px = [];
      let shared = 0;
      for (let a = 0; a < 32; a++) {
        const x = Math.round(d.x + Math.cos(a * Math.PI / 16) * 1.7 * d.r), y = Math.round(d.y + Math.sin(a * Math.PI / 16) * 1.7 * d.r);
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const k = y * w + x;
        if (!blueAt(k)) continue;
        if (owner[k] && owner[k] !== me) { shared = owner[k]; continue; }
        if (!owner[k]) { owner[k] = me; stack.push(k); }
      }
      let big = false;
      while (stack.length) {
        const k = stack.pop();
        px.push(k);
        if (px.length > cap) { big = true; break; }
        const x = k % w, y = (k - x) / w;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx; if (xx < 0 || xx >= w) continue;
            const q = yy * w + xx;
            if (owner[q] === me || !blueAt(q)) continue;
            if (owner[q]) { shared = owner[q]; continue; }
            owner[q] = me; stack.push(q);
          }
        }
        for (const [sx, sy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          let xx = x + sx, yy = y + sy, n = 0;
          while (n <= G && xx >= 0 && yy >= 0 && xx < w && yy < h && !blueAt(yy * w + xx) && darkAt(yy * w + xx)) { n++; xx += sx; yy += sy; }
          if (n === 0 || n > G || xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const q = yy * w + xx;
          if (owner[q] === me || !blueAt(q)) continue;
          if (owner[q]) { shared = owner[q]; continue; }
          owner[q] = me; stack.push(q);
        }
      }
      if (shared) { out[ordToDot[shared]] = null; return; }
      if (!big) { const xy = new Int32Array(px.length * 2); px.forEach((k, j) => { const x = k % w; xy[2 * j] = x; xy[2 * j + 1] = (k - x) / w; }); out[i] = xy; }
    });
    return out;
  }

  // ---- grid ----
  // 1-D clusters of dot positions (sub-columns or sub-rows), then pairs of clusters (the 2 columns / 2 rows of a pit).
  function cluster1d(values, tol) {
    const s = values.slice().sort((a, b) => a - b);
    const out = [];
    let sum = 0, n = 0, last = null;
    for (const v of s) {
      if (last !== null && v - last > tol) { out.push(sum / n); sum = 0; n = 0; }
      sum += v; n++; last = v;
    }
    if (n) out.push(sum / n);
    return out;
  }
  function pairClusters(c) {
    const gaps = [];
    for (let i = 0; i + 1 < c.length; i++) gaps.push(c[i + 1] - c[i]);
    const minG = gaps.length ? Math.min(...gaps) : 0;
    const pairs = [];
    for (let i = 0; i < c.length;) {
      if (i + 1 < c.length && c[i + 1] - c[i] <= 1.8 * minG) { pairs.push([c[i], c[i + 1]]); i += 2; } else { pairs.push([c[i], null]); i += 1; }
    }
    const pg = median(pairs.filter(p => p[1] !== null).map(p => p[1] - p[0])) || minG;
    return { pairs, pg };
  }
  // Insert missing entries where the spacing jumps (> 1.5 × median), so letters / numbers skip the gap instead of shifting.
  function fillGaps(items, key) {
    if (items.length < 2) return items;
    const sp = [];
    for (let i = 0; i + 1 < items.length; i++) sp.push(Math.abs(items[i + 1][key] - items[i][key]));
    const med = median(sp);
    const out = [items[0]];
    for (let i = 0; i + 1 < items.length; i++) {
      const a = items[i][key], b = items[i + 1][key], gap = Math.abs(b - a);
      if (med > 0 && gap > 1.5 * med) {
        const k = Math.max(1, Math.round(gap / med) - 1);
        for (let j = 1; j <= k; j++) {
          const v = a + (b - a) * j / (k + 1);
          out.push(key === 'x' ? { x: v, l: null, r: null } : { y: v, b: null, t: null });
        }
      }
      out.push(items[i + 1]);
    }
    return out;
  }
  function inferGrid(dots) {
    if (!dots.length) return { lines: [], rows: [] };
    const tol = Math.max(3, 1.5 * median(dots.map(d => d.r)));
    const cx = pairClusters(cluster1d(dots.map(d => d.x), tol));
    const lines = cx.pairs.map(([l, r]) => (r === null ? { x: l + cx.pg / 2, l, r: null } : { x: (l + r) / 2, l, r }));
    // rows count up from the bottom: largest y first
    const cyAsc = cluster1d(dots.map(d => d.y), tol);
    const cy = pairClusters(cyAsc.map(v => -v).reverse());
    const rows = cy.pairs.map(([b, t]) => (t === null ? { y: -b - cy.pg / 2, b: -b, t: null } : { y: (-b + -t) / 2, b: -b, t: -t }));
    return { lines: fillGaps(lines, 'x'), rows: fillGaps(rows, 'y') };
  }

  function nearestIndex(list, key, v) {
    let best = -1, bd = Infinity;
    for (let i = 0; i < list.length; i++) { const d = Math.abs(list[i][key] - v); if (d < bd) { bd = d; best = i; } }
    return best;
  }
  const letterFor = (li, opts) => String.fromCharCode(String((opts && opts.firstLetter) || 'A').toUpperCase().charCodeAt(0) + li);
  const rowFor = (ri, opts) => (Number(opts && opts.firstRow) || 1) + ri;

  // Which pits have a dot in their left-top quarter (those use 4-sub-pit numbering). Cached per dots array + grid.
  const leftTopCache = new WeakMap();
  function leftTopPits(grid, dots) {
    const c = leftTopCache.get(dots);
    if (c && c.grid === grid) return c.set;
    const set = new Set();
    for (const d of dots) {
      const li = nearestIndex(grid.lines, 'x', d.x), ri = nearestIndex(grid.rows, 'y', d.y);
      if (li < 0 || ri < 0) continue;
      if (d.x < grid.lines[li].x && d.y < grid.rows[ri].y) set.add(li + ',' + ri);
    }
    leftTopCache.set(dots, { grid, set });
    return set;
  }

  // Pit name = row + line letter + sub-pit. 4 sub-pits: left bottom 1, left top 2, right bottom 3, right top 4.
  // A pit without a left-top dot (row 17) numbers left 1, right 2 (a dot above the right one is also 2: 17C2).
  function pitName(grid, dots, i, opts) {
    const d = dots[i];
    if (!d || !grid.lines.length || !grid.rows.length) return '';
    const li = nearestIndex(grid.lines, 'x', d.x), ri = nearestIndex(grid.rows, 'y', d.y);
    const left = d.x < grid.lines[li].x, top = d.y < grid.rows[ri].y;
    const four = leftTopPits(grid, dots).has(li + ',' + ri);
    const sub = four ? (left ? (top ? 2 : 1) : (top ? 4 : 3)) : (left ? 1 : 2);
    return `${rowFor(ri, opts)}${letterFor(li, opts)}${sub}`;
  }

  function nearestPit(grid, x, y, opts) {
    if (!grid.lines.length || !grid.rows.length) return '';
    return `${rowFor(nearestIndex(grid.rows, 'y', y), opts)}${letterFor(nearestIndex(grid.lines, 'x', x), opts)}`;
  }

  // ---- walls ----
  // Dark pixels in straight runs >= 0.6 % of the long side (booth labels are shorter), gaps up to 2 runs bridged
  // (a coloured line crossing a wall), each run's ends extended (closes small corner gaps).
  function wallMask(img) {
    const { width: w, height: h, data } = img;
    const L = Math.max(3, Math.ceil(0.006 * Math.max(w, h)));
    const G = 2 * L, D = Math.round(0.85 * L);
    const dark = new Uint8Array(w * h);
    for (let i = 0, p = 0; i < dark.length; i++, p += 4) if (data[p] < 110 && data[p + 1] < 110 && data[p + 2] < 110) dark[i] = 1;
    const mask = new Uint8Array(w * h);
    const runs = [];
    // one line of pixels: start index, step, length
    const pass = (start, step, len) => {
      runs.length = 0;
      let s = -1;
      for (let k = 0; k <= len; k++) {
        const on = k < len && dark[start + k * step] === 1;
        if (on && s < 0) s = k;
        else if (!on && s >= 0) { if (k - s >= L) runs.push(s, k - 1); s = -1; }
      }
      if (!runs.length) return;
      let a = runs[0], b = runs[1];
      const flush = () => {
        const from = Math.max(0, a - D), to = Math.min(len - 1, b + D);
        for (let k = from; k <= to; k++) mask[start + k * step] = 1;
      };
      for (let j = 2; j < runs.length; j += 2) {
        if (runs[j] - b - 1 <= G) b = runs[j + 1];
        else { flush(); a = runs[j]; b = runs[j + 1]; }
      }
      flush();
    };
    for (let y = 0; y < h; y++) pass(y * w, 1, w);
    for (let x = 0; x < w; x++) pass(x, w, h);
    return mask;
  }

  // ---- booth boxes ----
  // Fill bookkeeping reused across calls: a queue, and a stamp per pixel (pixel visited by fill s when stamp[p] === s),
  // so nothing has to be cleared between fills; the stamps are reset only when the counter wraps.
  let fillBuf = null, stamp = null, stampNo = 0;
  // Smallest wall-bounded region around the label: flood fill from 7 seeds beside it; the region must contain the label
  // and be no wider / taller than maxSide (else it leaked into an aisle).
  function boothBox(mask, w, h, label, maxSide) {
    const lx0 = Math.round(label.x0), ly0 = Math.round(label.y0), lx1 = Math.round(label.x1), ly1 = Math.round(label.y1);
    const lh = Math.max(1, ly1 - ly0);
    const d = Math.max(2, Math.round(0.32 * lh)), far = Math.max(d + 2, Math.round(0.8 * lh));
    const cx = (lx0 + lx1) >> 1, cy = (ly0 + ly1) >> 1;
    const seeds = [[lx0 + 3, ly1 + d], [cx, ly1 + d], [lx1 - 3, ly1 + d], [cx, ly0 - d], [lx1 + d, cy], [lx0 - d, cy], [cx, ly1 + far]];
    const cap = Math.min(w * h, (maxSide + 2) * (maxSide + 2));
    if (!fillBuf || fillBuf.length < cap) fillBuf = new Int32Array(cap);
    if (!stamp || stamp.length !== w * h) { stamp = new Uint8Array(w * h); stampNo = 0; }
    if (stampNo + seeds.length >= 255) { stamp.fill(0); stampNo = 0; }
    const firstStamp = stampNo + 1;
    let best = null, bestArea = Infinity;
    for (const [sx, sy] of seeds) {
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
      const s0 = sy * w + sx;
      // a wall, or a pixel an earlier seed's fill already reached (same region, same answer)
      if (mask[s0] || stamp[s0] >= firstStamp) continue;
      const s = ++stampNo;
      let head = 0, tail = 0, x0 = sx, x1 = sx, y0 = sy, y1 = sy, ok = true;
      fillBuf[tail++] = s0; stamp[s0] = s;
      while (head < tail) {
        const k = fillBuf[head++];
        const x = k % w, y = (k - x) / w;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x1 - x0 + 1 > maxSide || y1 - y0 + 1 > maxSide || tail + 4 > cap) { ok = false; break; }
        if (x > 0 && !mask[k - 1] && stamp[k - 1] !== s) { stamp[k - 1] = s; fillBuf[tail++] = k - 1; }
        if (x < w - 1 && !mask[k + 1] && stamp[k + 1] !== s) { stamp[k + 1] = s; fillBuf[tail++] = k + 1; }
        if (y > 0 && !mask[k - w] && stamp[k - w] !== s) { stamp[k - w] = s; fillBuf[tail++] = k - w; }
        if (y < h - 1 && !mask[k + w] && stamp[k + w] !== s) { stamp[k + w] = s; fillBuf[tail++] = k + w; }
      }
      if (ok && x0 <= lx0 && lx1 <= x1 && y0 <= ly0 && ly1 <= y1) {
        const area = (x1 - x0 + 1) * (y1 - y0 + 1);
        if (area < bestArea) { bestArea = area; best = [x0, y0, x1, y1]; }
      }
    }
    return best;
  }

  // ---- booth names ----
  const BOOTH_RE = /^[A-Z]{1,3}\d{1,3}(-\d{1,3})?$/;
  const NOT_BOOTH_RE = /^(PL|CE|CB)/;
  // letters OCR reads in place of digits (real plan: HB5 read as HBS, HA6 as HAG)
  const DIGIT_LIKE = { O: '0', I: '1', l: '1', Z: '2', S: '5', G: '6', B: '8' };
  // Booth names from tesseract words { text, bbox:{x0,y0,x1,y1}, confidence } (several OCR passes may be concatenated).
  function pickBoothWords(words) {
    const cands = [], maybe = [];
    for (const wd of words || []) {
      const t = String(wd.text || '').trim().replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
      const c = { name: t, box: wd.bbox, conf: Number(wd.confidence) || 0 };
      if (!c.box || NOT_BOOTH_RE.test(t)) continue;
      if (BOOTH_RE.test(t)) cands.push(c); else if (/^[A-Z]{2}[A-Za-z0-9]{1,3}$/.test(t)) maybe.push(c);
    }
    // A label is about as tall as the others and at least 0.45 x its height wide per character; junk read from symbols
    // or merged lines is not (real plan: C0 3.25 x tall, C52 0.32 per character, E19 1.9 x tall; real booths <= 1.7 x).
    const medH = cands.length >= 5 ? median(cands.map(c => c.box.y1 - c.box.y0)) : 0;
    const sizeOk = (c) => {
      if (!medH) return true;
      const hh = c.box.y1 - c.box.y0, ww = (c.box.x1 - c.box.x0) / c.name.length;
      return hh >= 0.6 * medH && hh <= 1.75 * medH && ww >= 0.45 * medH;
    };
    const kept = cands.filter(sizeOk);
    const prefixCount = new Map();
    for (const c of kept) { const p = /^[A-Z]+/.exec(c.name)[0]; prefixCount.set(p, (prefixCount.get(p) || 0) + 1); }
    for (const c of maybe) {
      const p = c.name.slice(0, 2), tail = c.name.slice(2);
      if ((prefixCount.get(p) || 0) < 2 || !sizeOk(c)) continue;
      let out = '', real = 0;
      for (const ch of tail) {
        if (/\d/.test(ch)) { out += ch; real++; } else if (DIGIT_LIKE[ch]) out += DIGIT_LIKE[ch]; else { out = null; break; }
      }
      if (out === null || (tail.length > 1 && !real)) continue;
      kept.push({ name: p + out, box: c.box, conf: c.conf, fixed: true });
    }
    const byName = new Map();
    for (const c of kept) { const prev = byName.get(c.name); if (!prev || c.conf > prev.conf) byName.set(c.name, c); }
    // 'HA12' read from the joined booth 'HA12-13' is the same booth
    for (const n of [...byName.keys()]) if (n.includes('-')) boothAliases(n).slice(1).forEach(a => byName.delete(a));
    // Two booth labels never overlap: one label read as two names (AT9 and ATO -> AT0) keeps one, a direct read before a
    // converted one, then the higher confidence.
    const area = (b) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
    const better = (a, b) => (a.fixed ? 1 : 0) - (b.fixed ? 1 : 0) || b.conf - a.conf;
    const list = [...byName.values()].sort(better);
    const out = [];
    for (const c of list) {
      const clash = out.some(o => {
        const ix = Math.min(o.box.x1, c.box.x1) - Math.max(o.box.x0, c.box.x0), iy = Math.min(o.box.y1, c.box.y1) - Math.max(o.box.y0, c.box.y0);
        return ix > 0 && iy > 0 && ix * iy > 0.5 * Math.min(area(o.box), area(c.box));
      });
      if (!clash) out.push(c);
    }
    return out.map(({ name, box }) => ({ name, box }));
  }
  // OCR reads more booth names, much faster, from a copy with only dark, uncoloured pixels (black text and walls) kept.
  function darkTextImage(img) {
    const { width, height, data } = img;
    const out = new Uint8ClampedArray(data.length);
    for (let p = 0; p < data.length; p += 4) {
      const r = data[p], g = data[p + 1], b = data[p + 2];
      const v = r + g + b < 330 && Math.max(r, g, b) - Math.min(r, g, b) < 60 ? 0 : 255;
      out[p] = out[p + 1] = out[p + 2] = v; out[p + 3] = 255;
    }
    return { width, height, data: out };
  }
  function normBooth(s) {
    return String(s == null ? '' : s).toUpperCase().replace(/บูธ/g, '').replace(/[–—]/g, '-').replace(/\s+/g, '');
  }
  // 'HA12-13' -> ['HA12-13', 'HA12', 'HA13'] so a job typed "HA12" finds the joined booth.
  function boothAliases(name) {
    const n = normBooth(name);
    const m = /^([A-Z]+)(\d+)-([A-Z]*)(\d+)$/.exec(n);
    if (!m) return [n];
    const [, p1, a, p2, b] = m;
    if (p2 && p2 !== p1) return [n, p1 + a, p2 + b];
    const ai = Number(a), bi = Number(b);
    if (bi > ai && bi - ai <= 10) { const out = [n]; for (let k = ai; k <= bi; k++) out.push(p1 + k); return out; }
    return [n, p1 + a, p1 + b];
  }

  // ---- main pit and full analysis ----
  function rowSpacing(grid, dots) {
    const sp = [];
    for (let i = 0; i + 1 < grid.rows.length; i++) sp.push(Math.abs(grid.rows[i + 1].y - grid.rows[i].y));
    if (sp.length) return median(sp);
    for (let i = 0; i + 1 < grid.lines.length; i++) sp.push(Math.abs(grid.lines[i + 1].x - grid.lines[i].x));
    if (sp.length) return median(sp);
    return 10 * median(dots.map(d => d.r));
  }
  function distToBox(box, x, y) {
    const dx = x < box[0] ? box[0] - x : x > box[2] ? x - box[2] : 0;
    const dy = y < box[1] ? box[1] - y : y > box[3] ? y - box[3] : 0;
    return Math.hypot(dx, dy);
  }
  // With cables (findCables), the ring whose cable has the most pixels inside the booth wins; otherwise, or when no cable
  // reaches the booth, the nearest ring within one row spacing of the box.
  function mainPitFor(box, dots, used, grid, opts, cables) {
    const lim = rowSpacing(grid, dots);
    const bcx = (box[0] + box[2]) / 2, bcy = (box[1] + box[3]) / 2;
    let best = -1, bd = Infinity, bc = Infinity;
    if (cables) {
      const minPx = Math.max(3, Math.round(1.5 * median(dots.map(d => d.r))));
      let top = 0;
      for (let i = 0; i < dots.length; i++) {
        const px = used[i] && cables[i];
        if (!px) continue;
        let n = 0;
        for (let j = 0; j < px.length; j += 2) {
          const x = px[j], y = px[j + 1];
          if (x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]) n++;
        }
        if (n >= minPx && n > top) { top = n; best = i; }
      }
      if (best >= 0) return { name: pitName(grid, dots, best, opts), x: dots[best].x, y: dots[best].y };
    }
    for (let i = 0; i < dots.length; i++) {
      if (!used[i]) continue;
      const d = distToBox(box, dots[i].x, dots[i].y);
      if (d > lim) continue;
      const c = Math.hypot(dots[i].x - bcx, dots[i].y - bcy);
      if (d < bd || (d === bd && c < bc)) { best = i; bd = d; bc = c; }
    }
    if (best < 0) return null;
    return { name: pitName(grid, dots, best, opts), x: dots[best].x, y: dots[best].y };
  }

  function analyzePlan(img, words, opts) {
    opts = opts || {};
    const dots = findDots(img);
    const used = findRings(img, dots);
    const cables = findCables(img, dots, used);
    const grid = inferGrid(dots);
    const mask = wallMask(img);
    const maxSide = opts.maxSide || Math.round(0.15 * Math.max(img.width, img.height));
    const booths = pickBoothWords(words).map(p => {
      const lb = p.box;
      let b = boothBox(mask, img.width, img.height, lb, maxSide);
      const guess = !b;
      if (!b) {
        const pad = Math.max(4, lb.y1 - lb.y0);
        b = [Math.max(0, lb.x0 - pad), Math.max(0, lb.y0 - pad), Math.min(img.width - 1, lb.x1 + pad), Math.min(img.height - 1, lb.y1 + pad)];
      }
      b = b.map(Math.round);
      const m = mainPitFor(b, dots, used, grid, opts, cables);
      return {
        n: p.name, b,
        m: m ? m.name : null,
        mx: m ? [Math.round(m.x), Math.round(m.y)] : null,
        near: nearestPit(grid, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2, opts),
        guess,
      };
    });
    fillBuf = null; stamp = null; stampNo = 0; // free the fill buffers (12 MB for a 12 MP plan) once the setup is done
    return { grid, dots, used, booths };
  }

  return { findDots, findRings, findCables, inferGrid, pitName, nearestPit, wallMask, boothBox, pickBoothWords, darkTextImage, mainPitFor, normBooth, boothAliases, analyzePlan };
});
