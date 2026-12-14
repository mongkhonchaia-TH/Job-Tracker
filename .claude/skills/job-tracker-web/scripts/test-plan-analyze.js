// plan-analyze.js (event plan setup): pit dots, used pits (blue rings), grid and pit names, walls and booth boxes,
// booth names from OCR words. Runs in Node on synthetic plans drawn pixel by pixel (no browser, no real plan).
const path = require('path');
const PA = require(path.resolve(__dirname, '../../../../plan-analyze.js'));

const results = [];
function record(name, ok, info = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !info ? '' : '  — ' + info}`);
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- tiny raster helper ----
const ORANGE = [255, 63, 0], BLUE = [0, 0, 255], BLACK = [0, 0, 0], RED = [255, 0, 0];
function canvas(w, h) { const data = new Uint8ClampedArray(w * h * 4).fill(255); return { width: w, height: h, data }; }
function px(img, x, y, c) {
  x = Math.round(x); y = Math.round(y);
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const i = (y * img.width + x) * 4; img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
}
function rect(img, x0, y0, x1, y1, c) { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) px(img, x, y, c); }
function disc(img, cx, cy, r, c) { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r) px(img, cx + x, cy + y, c); }
function ring(img, cx, cy, r, t, c) {
  for (let y = -r - t; y <= r + t; y++) for (let x = -r - t; x <= r + t; x++) { const d = Math.hypot(x, y); if (d >= r - t / 2 && d <= r + t / 2) px(img, cx + x, cy + y, c); }
}
// a pit = 2 x 2 dots around (lx, ry); `only` limits which sub-pits are drawn
function pit(img, lx, ry, only = [1, 2, 3, 4]) {
  const at = { 1: [lx - 11, ry + 16], 2: [lx - 11, ry - 16], 3: [lx + 11, ry + 16], 4: [lx + 11, ry - 16] };
  only.forEach(s => disc(img, at[s][0], at[s][1], 4, ORANGE));
  return at;
}

// ---- 1) dots and grid: lines A, B, C at x 200 / 450 / 700, rows 1..4 at y 800 / 600 / 400 / 200 ----
{
  const img = canvas(1000, 1000);
  const LX = [200, 450, 700], RY = [800, 600, 400, 200];
  let pos = {};
  RY.forEach((ry, ri) => LX.forEach((lx, li) => { pos[`${ri + 1}${'ABC'[li]}`] = pit(img, lx, ry); }));
  // red text and a blue line must not be dots
  rect(img, 300, 690, 340, 700, RED);
  rect(img, 600, 500, 900, 502, BLUE);
  const dots = PA.findDots(img);
  record('findDots: 48 pit dots, red text and blue lines ignored', dots.length === 48, String(dots.length));
  const grid = PA.inferGrid(dots);
  record('inferGrid: 3 lines, 4 rows', grid.lines.length === 3 && grid.rows.length === 4, JSON.stringify([grid.lines.length, grid.rows.length]));
  record('inferGrid: rows bottom to top', grid.rows[0].y > grid.rows[3].y, JSON.stringify(grid.rows.map(r => Math.round(r.y))));
  const opts = { firstLetter: 'A', firstRow: 1 };
  const nameAt = (x, y) => { const i = dots.findIndex(d => Math.abs(d.x - x) < 2 && Math.abs(d.y - y) < 2); return i < 0 ? 'none' : PA.pitName(grid, dots, i, opts); };
  const p1a = pos['1A'];
  record('pitName: 1A1..1A4 (left bottom→top, then right)', eq([1, 2, 3, 4].map(s => nameAt(...p1a[s])), ['1A1', '1A2', '1A3', '1A4']), [1, 2, 3, 4].map(s => nameAt(...p1a[s])).join(','));
  record('pitName: 4C2', nameAt(...pos['4C'][2]) === '4C2', nameAt(...pos['4C'][2]));
  record('pitName: first letter / row from options', PA.pitName(grid, dots, dots.findIndex(d => Math.abs(d.x - pos['1A'][1][0]) < 2 && Math.abs(d.y - pos['1A'][1][1]) < 2), { firstLetter: 'C', firstRow: 5 }) === '5C1');
  record('nearestPit: crossing nearest the point', PA.nearestPit(grid, 460, 590, opts) === '2B' && PA.nearestPit(grid, 690, 220, opts) === '4C', PA.nearestPit(grid, 460, 590, opts) + ' ' + PA.nearestPit(grid, 690, 220, opts));
}

// ---- 2) row 17 pits with 2 sub-pits; a dot above the right one is 2 ----
{
  const img = canvas(1000, 1000);
  const LX = [200, 450, 700], RY = [800, 600, 400];
  RY.forEach((ry, ri) => LX.forEach(lx => pit(img, lx, ry, ri === 2 ? [1, 3] : [1, 2, 3, 4])));
  disc(img, 450 + 11, 400 - 16, 4, ORANGE); // the extra dot above line B's right sub-pit (like 17C2)
  const dots = PA.findDots(img);
  const grid = PA.inferGrid(dots);
  const opts = { firstLetter: 'A', firstRow: 15 };
  const nameAt = (x, y) => PA.pitName(grid, dots, dots.findIndex(d => Math.abs(d.x - x) < 2 && Math.abs(d.y - y) < 2), opts);
  record('row 17: 2 sub-pits numbered left 1, right 2', nameAt(189, 416) === '17A1' && nameAt(211, 416) === '17A2', nameAt(189, 416) + ' ' + nameAt(211, 416));
  record('row 17: dot above the right one is 2 (17C2 rule)', nameAt(461, 384) === '17B2', nameAt(461, 384));
  record('row 16 still has 4 sub-pits', nameAt(211, 584) === '16A4', nameAt(211, 584));
}

// ---- 3) a line with no dots at all keeps its letter (gap skipped, not shifted) ----
{
  const img = canvas(1300, 700);
  const LX = [200, 700, 950, 1200], RY = [500, 300];
  RY.forEach(ry => LX.forEach(lx => pit(img, lx, ry)));
  const dots = PA.findDots(img);
  const grid = PA.inferGrid(dots);
  const opts = { firstLetter: 'A', firstRow: 1 };
  const i = dots.findIndex(d => Math.abs(d.x - 689) < 2 && Math.abs(d.y - 516) < 2);
  record('missing line B: next line is still C', grid.lines.length === 5 && PA.pitName(grid, dots, i, opts) === '1C1', grid.lines.length + ' ' + (i >= 0 ? PA.pitName(grid, dots, i, opts) : 'no dot'));
}

// ---- 4) used pits: blue ring around the dot; a blue line through a dot is not a ring ----
{
  const img = canvas(800, 600);
  const at = pit(img, 300, 300);
  ring(img, at[2][0], at[2][1], 6, 3, BLUE);
  rect(img, at[3][0] - 40, at[3][1] - 12, at[3][0] + 60, at[3][1] - 9, BLUE); // line just above sub-pit 3, as on the real plan
  const dots = PA.findDots(img);
  const used = PA.findRings(img, dots);
  const isUsed = (s) => used[dots.findIndex(d => Math.abs(d.x - at[s][0]) < 2 && Math.abs(d.y - at[s][1]) < 2)];
  record('findRings: ringed dot is used', isUsed(2) === true, String(isUsed(2)));
  record('findRings: a blue line next to a dot is not a ring', isUsed(3) === false && isUsed(1) === false && isUsed(4) === false, [1, 3, 4].map(isUsed).join(','));
}

// ---- 4b) a wall line drawn through a column of dots (lines D and H on the real plan): the dots and the ring still count ----
{
  const img = canvas(800, 600);
  const at = pit(img, 300, 300);
  ring(img, at[1][0], at[1][1], 6, 3, BLUE);
  rect(img, at[1][0] - 1, 230, at[1][0] + 1, 370, BLACK); // 3 px wall through sub-pits 1 and 2
  const dots = PA.findDots(img);
  const i1 = dots.findIndex(d => Math.abs(d.x - at[1][0]) < 1 && Math.abs(d.y - at[1][1]) < 1);
  record('findDots: dots split by a wall line are found whole', dots.length === 4 && i1 >= 0, JSON.stringify(dots.map(d => [Math.round(d.x), Math.round(d.y)])));
  const used = PA.findRings(img, dots);
  record('findRings: a ring crossed by a wall line still counts', i1 >= 0 && used[i1] === true && used.filter(Boolean).length === 1, JSON.stringify(used));
  const grid = PA.inferGrid(dots);
  record('pitName: split dot keeps its sub-pit number', i1 >= 0 && PA.pitName(grid, dots, i1, { firstLetter: 'A', firstRow: 1 }) === '1A1', i1 >= 0 ? PA.pitName(grid, dots, i1, { firstLetter: 'A', firstRow: 1 }) : 'no dot');
}

// ---- 4c) a wall covering the centre of the left dots, with dark-orange edges (line H on the real plan, measured: 2 px black
// on the dot's centre, 1 px dark orange each side): the left-top dot still counts, so the ringed right-top dot is 4, not 2 ----
{
  const img = canvas(800, 600);
  const at = pit(img, 300, 300);
  ring(img, at[4][0], at[4][1], 6, 3, BLUE);
  for (const s of [1, 2]) {
    const [cx, cy] = at[s];
    for (let y = cy - 4; y <= cy + 4; y++) {
      const inDot = (x) => (x - cx) * (x - cx) + (y - cy) * (y - cy) <= 16;
      if (inDot(cx - 2)) px(img, cx - 2, y, [112, 27, 0]);
      if (inDot(cx + 1)) px(img, cx + 1, y, [79, 19, 0]);
    }
  }
  rect(img, at[1][0] - 1, 230, at[1][0], 370, BLACK);
  const dots = PA.findDots(img);
  const used = PA.findRings(img, dots);
  const grid = PA.inferGrid(dots);
  const i4 = dots.findIndex(d => Math.abs(d.x - at[4][0]) < 1 && Math.abs(d.y - at[4][1]) < 1);
  record('findDots: dots mostly hidden by a wall are still found', dots.length === 4, JSON.stringify(dots.map(d => [Math.round(d.x), Math.round(d.y)])));
  record('pitName: ringed right-top dot next to hidden dots is 1A4', i4 >= 0 && used[i4] && PA.pitName(grid, dots, i4, { firstLetter: 'A', firstRow: 1 }) === '1A4', i4 >= 0 ? PA.pitName(grid, dots, i4, { firstLetter: 'A', firstRow: 1 }) : 'no dot');
}

// ---- 5) walls and booth boxes ----
{
  const img = canvas(1200, 900);
  // two booths side by side: HB21 room (100..400 x 100..400), HB22 room (400..700 x 100..400), open aisle below y 400
  const wall = (x0, y0, x1, y1) => rect(img, x0, y0, x1, y1, BLACK);
  wall(100, 100, 700, 103); wall(100, 397, 700, 400); wall(100, 100, 103, 400); wall(397, 100, 400, 400); wall(697, 100, 700, 400);
  // a room with a big opening (leaks into the aisle): 800..1100 x 100..400, bottom wall missing
  wall(800, 100, 1100, 103); wall(800, 100, 803, 400); wall(1097, 100, 1100, 400);
  // label strokes (short, like letters) and a blue line crossing a wall with a small gap
  for (let k = 0; k < 4; k++) rect(img, 130 + k * 14, 125, 134 + k * 14, 130, BLACK);
  rect(img, 250, 397, 256, 400, [255, 255, 255]);
  const mask = PA.wallMask(img);
  record('wallMask: long walls are walls, short letter strokes are not', mask[150 * 1200 + 101] === 1 && mask[127 * 1200 + 132] === 0);
  const box = PA.boothBox(mask, 1200, 900, { x0: 128, y0: 118, x1: 186, y1: 144 }, 500);
  record('boothBox: the room around the label', box && box[0] >= 100 && box[0] <= 106 && box[2] >= 394 && box[2] <= 400 && box[3] >= 394 && box[3] <= 400, JSON.stringify(box));
  const leak = PA.boothBox(mask, 1200, 900, { x0: 830, y0: 118, x1: 890, y1: 144 }, 500);
  record('boothBox: a room open to the aisle gives null', leak === null, JSON.stringify(leak));
}

// ---- 6) booth words, names, aliases ----
{
  // sizes like the real plan's labels: 20 px tall, about 16 px per character
  const w = (text, x, confidence = 90, h = 20, cw = 16) => ({ text, confidence, bbox: { x0: x, y0: 10, x1: x + cw * text.length, y1: 10 + h } });
  const picked = PA.pickBoothWords([w('HB21', 0), w('HA12-13', 50), w('PL31,32', 100), w('15/s', 150), w('CE2', 200), w('HB21', 250, 40), w('CA3', 300), w('+Set', 350)]);
  record('pickBoothWords: booth codes only, one per name (higher confidence)', eq(picked.map(p => p.name).sort(), ['CA3', 'HA12-13', 'HB21']) && picked.find(p => p.name === 'HB21').box.x0 === 0, JSON.stringify(picked.map(p => p.name)));
  record('normBooth', PA.normBooth('บูธ hb 21') === 'HB21' && PA.normBooth(' HA12-13 ') === 'HA12-13', PA.normBooth('บูธ hb 21'));
  // real-plan misreads: wrong-sized junk (C0 65 px tall, C52 6 px per character), 5 read as S, 6 read as G, and HA12 read
  // from the joined booth HA12-13's label; HALL (the hall title) must not become HA11
  const many = ['HB1', 'HB2', 'HB3', 'HA1', 'HA2', 'HA3'].map((t, k) => w(t, 400 + 60 * k));
  const picked2 = PA.pickBoothWords([...many, w('C0', 0, 29, 65, 67), w('C52', 1000, 63, 19, 6), w('HC14', 1100, 53, 34), w('HBS', 1200, 96), w('HAG', 1300, 27), w('HALL', 1400, 96), w('HA12', 1500, 92), w('HA12-13', 1500, 39)]);
  const names2 = picked2.map(p => p.name).sort();
  record('pickBoothWords: wrong-sized words dropped, slightly tall booth kept', !names2.includes('C0') && !names2.includes('C52') && names2.includes('HC14'), JSON.stringify(names2));
  record('pickBoothWords: S→5 and G→6 after a known prefix, HALL is not a booth', names2.includes('HB5') && names2.includes('HA6') && !names2.includes('HA11') && !names2.includes('HALL'), JSON.stringify(names2));
  // the same label read twice (two OCR passes): AT9 directly, ATO converted to AT0 with a higher confidence -> one booth, AT9
  const picked3 = PA.pickBoothWords([...many, w('AT7', 900), w('AT8', 960), w('AT9', 1020, 51), w('ATO', 1021, 80)]);
  const names3 = picked3.map(p => p.name);
  record('pickBoothWords: one name per label place, a direct read beats a converted one', names3.includes('AT9') && !names3.includes('AT0'), JSON.stringify(names3));
  record('pickBoothWords: HA12 dropped when HA12-13 was read', names2.includes('HA12-13') && !names2.includes('HA12'), JSON.stringify(names2));
  record('boothAliases: range expands', eq(PA.boothAliases('HA12-13'), ['HA12-13', 'HA12', 'HA13']) && eq(PA.boothAliases('HB21'), ['HB21']), JSON.stringify(PA.boothAliases('HA12-13')));
}

// ---- 6b) dark text only (OCR runs on this copy too: 2 s instead of 17 s on the real plan, more booths read) ----
{
  const img = canvas(60, 10);
  rect(img, 0, 0, 9, 9, BLACK); rect(img, 10, 0, 19, 9, [79, 79, 79]); rect(img, 20, 0, 29, 9, BLUE); rect(img, 30, 0, 39, 9, ORANGE);
  rect(img, 40, 0, 49, 9, RED); rect(img, 50, 0, 59, 9, [128, 128, 128]);
  const t = PA.darkTextImage(img);
  const at = (x) => [t.data[(5 * 60 + x) * 4], t.data[(5 * 60 + x) * 4 + 1], t.data[(5 * 60 + x) * 4 + 2]];
  record('darkTextImage: black and dark grey stay black; blue, orange, red, grey become white',
    t.width === 60 && t.height === 10 && eq(at(5), [0, 0, 0]) && eq(at(15), [0, 0, 0]) && [25, 35, 45, 55].every(x => eq(at(x), [255, 255, 255])) && img.data[25 * 4 + 2] === 255,
    JSON.stringify([5, 15, 25, 35, 45, 55].map(at)));
}

// ---- 7) main pit: nearest used dot within one row spacing of the booth ----
{
  const img = canvas(1000, 1000);
  const LX = [200, 450, 700], RY = [800, 600, 400, 200];
  const pos = {};
  RY.forEach((ry, ri) => LX.forEach((lx, li) => { pos[`${ri + 1}${'ABC'[li]}`] = pit(img, lx, ry); }));
  ring(img, pos['2B'][1][0], pos['2B'][1][1], 6, 3, BLUE);
  ring(img, pos['4C'][4][0], pos['4C'][4][1], 6, 3, BLUE);
  const dots = PA.findDots(img);
  const used = PA.findRings(img, dots);
  const grid = PA.inferGrid(dots);
  const opts = { firstLetter: 'A', firstRow: 1 };
  const m = PA.mainPitFor([440, 630, 560, 700], dots, used, grid, opts);
  record('mainPitFor: ring next to the booth', m && m.name === '2B1', JSON.stringify(m));
  record('mainPitFor: nothing within one row spacing → null', PA.mainPitFor([20, 900, 80, 990], dots, used, grid, opts) === null);
}

// ---- 7b) main pit by cable: the ring whose blue cable line runs into the booth wins over a nearer ring whose cable goes
// elsewhere (on the real plan every ring has its own cable line; nearest-ring alone got 51 of 56 booths, cables 56 of 56) ----
{
  const img = canvas(1000, 1000);
  const LX = [200, 450, 700], RY = [800, 600, 400, 200];
  const pos = {};
  RY.forEach((ry, ri) => LX.forEach((lx, li) => { pos[`${ri + 1}${'ABC'[li]}`] = pit(img, lx, ry); }));
  const [ax, ay] = pos['2B'][1], [bx, by] = pos['2B'][4];
  ring(img, ax, ay, 6, 3, BLUE);
  ring(img, bx, by, 6, 3, BLUE);
  rect(img, 300, ay - 1, ax - 7, ay + 1, BLUE);      // 2B1's cable goes left, away from the booth
  rect(img, bx + 7, by - 1, 501, by + 1, BLUE);      // 2B4's cable goes right, then down into the booth
  rect(img, 499, by - 1, 501, 660, BLUE);
  const dots = PA.findDots(img);
  const used = PA.findRings(img, dots);
  const grid = PA.inferGrid(dots);
  const opts = { firstLetter: 'A', firstRow: 1 };
  const cables = PA.findCables(img, dots, used);
  const iA = dots.findIndex(d => Math.abs(d.x - ax) < 1 && Math.abs(d.y - ay) < 1);
  const iU = dots.findIndex((d, i) => !used[i]);
  record('findCables: a ringed dot has its cable pixels, an unringed dot none', cables[iA] && cables[iA].length > 100 && cables[iU] === null, cables[iA] && cables[iA].length);
  const box = [440, 630, 560, 700];
  const withCable = PA.mainPitFor(box, dots, used, grid, opts, cables);
  const nearest = PA.mainPitFor(box, dots, used, grid, opts);
  record('mainPitFor: the ring whose cable runs into the booth (2B4), not the nearest (2B1)', withCable && withCable.name === '2B4' && nearest && nearest.name === '2B1', JSON.stringify([withCable, nearest]));
  const wall = (x0, y0, x1, y1) => rect(img, x0, y0, x1, y1, BLACK);
  wall(470, 625, 590, 627); wall(470, 700, 590, 702); wall(470, 625, 472, 702); wall(588, 625, 590, 702);
  const r = PA.analyzePlan(img, [{ text: 'HB21', confidence: 90, bbox: { x0: 520, y0: 640, x1: 570, y1: 660 } }], opts);
  record('analyzePlan: uses the cable', r.booths[0] && r.booths[0].m === '2B4', JSON.stringify(r.booths[0]));
}

// ---- 8) analyzePlan puts it together ----
{
  const img = canvas(1000, 1000);
  const LX = [200, 450, 700], RY = [800, 600, 400, 200];
  const pos = {};
  RY.forEach((ry, ri) => LX.forEach((lx, li) => { pos[`${ri + 1}${'ABC'[li]}`] = pit(img, lx, ry); }));
  ring(img, pos['2B'][1][0], pos['2B'][1][1], 6, 3, BLUE);
  const wall = (x0, y0, x1, y1) => rect(img, x0, y0, x1, y1, BLACK);
  wall(470, 560, 590, 562); wall(470, 668, 590, 670); wall(470, 560, 472, 670); wall(588, 560, 590, 670);
  const words = [{ text: 'HB21', confidence: 91, bbox: { x0: 500, y0: 580, x1: 550, y1: 600 } }, { text: 'HZ9', confidence: 88, bbox: { x0: 900, y0: 30, x1: 950, y1: 55 } }];
  const r = PA.analyzePlan(img, words, { firstLetter: 'A', firstRow: 1 });
  const hb = r.booths.find(b => b.n === 'HB21');
  record('analyzePlan: booth box, main pit, nearest pit', hb && hb.b[0] <= 474 && hb.b[2] >= 586 && hb.b[0] >= 470 && hb.b[2] <= 590 && hb.m === '2B1' && hb.near === '2B' && !hb.guess, JSON.stringify(hb));
  const hz = r.booths.find(b => b.n === 'HZ9');
  record('analyzePlan: booth without walls gets a guessed box', hz && hz.guess === true && hz.b[0] < 900 && hz.b[2] > 950, JSON.stringify(hz));
}

const passed = results.filter(x => x.ok).length;
console.log(`\n${passed}/${results.length} passed`);
process.exit(passed === results.length ? 0 : 1);
