// แปลนบูธ 3 มิติ วาดเองด้วย canvas (ไม่ใช้ไลบรารีเพิ่ม): หน้าล็อกอิน และหัวเว็บ
// ฮอลล์งานแสดงสินค้า 60 บูธ: ตอนเปิด เส้นพื้นวาดตัวเองแล้วผนังบูธผุดขึ้นเป็นคลื่นจาก Counter
// กล้องค่อยๆ หมุนรอบฮอลล์ มีคนเดินชมงานตามทางเดิน และแสงสแกนกวาดผ่านฮอลล์เป็นระยะ
// ใบงานวิ่งเป็นเส้นจาก Counter ไปบูธ ช่างเดินตามเส้นไปถึง บูธขึ้นสีส้ม (กำลังทำ) แล้วเป็นสีเขียวพร้อมพลุ (ปิดงาน)
// หน้าล็อกอิน: ลากเพื่อหมุนฮอลล์ เมาส์ขยับแล้วฮอลล์เอียงตาม แตะบูธแล้วมีใบงานวิ่งไปบูธนั้น (เป็นภาพเฉยๆ ไม่ได้ส่งใบงานจริง)
// หัวเว็บ: เล่นสั้นๆ ตามใบงานจริงที่เข้ามา/รับ/ปิด (ping) แล้วหยุดนิ่ง ใช้งานทั้งวันไม่กินแบตเตอรี่
(function () {
  'use strict';
  var REDUCE = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  // ---------- แปลนฮอลล์ (หน่วยของแปลน: บูธกว้าง 34 ลึก 26) ----------
  var COLS = 10, ROWS = 6, BW = 34, BD = 26, WALL = 15, AV = 26, A = 22;
  function xOf(c) { return c * BW + (c >= COLS / 2 ? AV : 0); }
  function pairTop(p) { return A + p * (2 * BD + A); }
  var PW = xOf(COLS - 1) + BW, PH = pairTop(ROWS / 2);
  var MIDX = (xOf(COLS / 2 - 1) + BW + xOf(COLS / 2)) / 2; // ทางเดินกลางฮอลล์
  var CTR = { x0: MIDX - 30, x1: MIDX + 30, z0: PH + 8, z1: PH + 22, h: 10 };
  var CZ = (CTR.z0 + CTR.z1) / 2;
  var HALL = { x0: -14, x1: PW + 14, z0: 0, z1: PH + 34 };
  var OX = (HALL.x0 + HALL.x1) / 2, OZ = (HALL.z0 + HALL.z1) / 2;
  var RH = Math.sqrt(Math.pow(HALL.x1 - HALL.x0, 2) + Math.pow(HALL.z1 - HALL.z0, 2)) / 2;
  var DC = RH * 2.6; // ระยะกล้อง: ยิ่งไกล มุมมองยิ่งแบน
  var BOOTHS = [], WALLS = [], AISLES = [], MAXD = 1;
  function distC(x, z) { return Math.sqrt((x - MIDX) * (x - MIDX) + (z - CZ) * (z - CZ)); }
  (function () {
    var r, c, p, h, k, zA, seen = {};
    for (r = 0; r < ROWS; r++) for (c = 0; c < COLS; c++) {
      zA = pairTop(r >> 1);
      // แถวคู่หันหลังชนกัน: แถวบนเปิดหน้าออกทางเดินด้านบน แถวล่างเปิดออกทางเดินด้านล่าง
      var b = { x: xOf(c), z: zA + (r & 1) * BD, label: 'ABCDEF'.charAt(r) + (c + 1),
        aisle: (r & 1) ? zA + 2 * BD + A / 2 : zA - A / 2, q: null, d: 0 };
      b.cx = b.x + BW / 2; b.cz = b.z + BD / 2; b.dc = distC(b.cx, b.cz);
      BOOTHS.push(b);
      if (!seen[b.aisle]) { seen[b.aisle] = 1; AISLES.push(b.aisle); }
    }
    for (p = 0; p < ROWS / 2; p++) for (h = 0; h < 2; h++) {
      zA = pairTop(p);
      var zS = zA + BD, zB = zS + BD, c0 = h * COLS / 2;
      for (k = 0; k < COLS / 2; k++) WALLS.push({ ax: xOf(c0 + k), az: zS, bx: xOf(c0 + k) + BW, bz: zS, spine: true });
      for (k = 0; k <= COLS / 2; k++) {
        var x = k < COLS / 2 ? xOf(c0 + k) : xOf(c0 + k - 1) + BW;
        WALLS.push({ ax: x, az: zA, bx: x, bz: zS, spine: false });
        WALLS.push({ ax: x, az: zS, bx: x, bz: zB, spine: false });
      }
    }
    WALLS.forEach(function (w) { w.dc = distC((w.ax + w.bx) / 2, (w.az + w.bz) / 2); MAXD = Math.max(MAXD, w.dc); });
    AISLES.sort(function (m, n) { return m - n; });
  })();
  var COLOR = { ember: '255,138,76', green: '61,220,151', amber: '255,181,71', sky: '120,170,255' };
  var SPEED = 120;      // ช่างเดิน (หน่วยแปลน/วินาที)
  var INTRO = 1.7;      // วินาทีที่ใช้สร้างฮอลล์ตอนเปิด
  var MAX_JOBS = 6, MAX_SPARKS = 220;

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function outCubic(v) { v = clamp01(v); return 1 - (1 - v) * (1 - v) * (1 - v); }
  function outBack(v) { v = clamp01(v); var c = 1.25; return 1 + (c + 1) * Math.pow(v - 1, 3) + c * Math.pow(v - 1, 2); }
  function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

  // place(W, H) → { cx, cy, r }: จุดกลางฮอลล์บนจอ และรัศมีที่ฮอลล์กินพื้นที่ (พิกเซล)
  // opts.speed เรเดียน/วินาทีที่กล้องหมุน · opts.runFor ขยับกี่มิลลิวินาทีแล้วค้างภาพ (ประหยัดแบตเตอรี่)
  // opts.fps วาดกี่ภาพต่อวินาที (ไม่ใส่ = ตามจอ) · เลื่อนพ้นจอหรือสลับแอป: หยุดวาดจนกว่าจะกลับมา
  // opts.tilt มุมกล้องก้มลง (เรเดียน, ค่าเดิม 0.86): น้อยลง = มองเฉียงขึ้น ฮอลล์เตี้ยลง เหมาะกับแถบเตี้ยๆ อย่างหัวเว็บ
  // opts.demo ใบงานสาธิตวิ่งเองไม่หยุด (ค่าเดิม เปิด) · opts.people จำนวนคนเดินชมงาน (ค่าเดิม 22)
  function create(canvas, place, opts) {
    opts = opts || {};
    var ctx = canvas.getContext('2d');
    var W = 0, H = 0, dpr = 1, cx = 0, cy = 0, F = 1, raf = 0, running = false, runUntil = 0, lastMs = 0, onScreen = true;
    var minGap = opts.fps ? 1000 / opts.fps - 2 : 0, spin = opts.speed || 0.07, tilt = opts.tilt || 0.86;
    var demo = opts.demo !== false;
    var clock = 0, introAt = 0, jobs = [], nextJob = 0, seeded = false, sparks = [], celebAt = -1, lastT0 = -1e9;
    var cT = 1, sT = 0, cP = 1, sP = 0, P = [0, 0, 0], Q = [0, 0, 0];
    var userYaw = 0, yawVel = 0, drag = null, hover = null, par = { x: 0, y: 0, tx: 0, ty: 0 };

    // คนเดินชมงาน: เดินไปมาตามทางเดินแนวนอน หรือทางเดินกลางฮอลล์ หยุดดูบูธเป็นพักๆ
    var people = [];
    (function () {
      var n = opts.people == null ? 22 : opts.people, i, seed = 7;
      function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
      for (i = 0; i < n; i++) {
        var vert = i % 6 === 5;
        people.push(vert
          ? { vert: true, x: MIDX + (rnd() - 0.5) * 10, z: AISLES[0] + rnd() * (AISLES[AISLES.length - 1] - AISLES[0]), v: (rnd() < 0.5 ? -1 : 1) * (9 + rnd() * 9), pause: 0 }
          : { vert: false, z: AISLES[(rnd() * AISLES.length) | 0] + (rnd() - 0.5) * 8, x: HALL.x0 + 8 + rnd() * (HALL.x1 - HALL.x0 - 16), v: (rnd() < 0.5 ? -1 : 1) * (10 + rnd() * 12), pause: rnd() * 2 });
      }
    })();

    // จุดบนแปลน (x, สูง y, z) → จุดบนจอ [x, y, ความลึก]
    function pr(x, y, z, out) {
      var X = x - OX, Z = z - OZ;
      var x1 = X * cT - Z * sT, z1 = X * sT + Z * cT;
      var yc = y * cP + z1 * sP, zc = z1 * cP - y * sP + DC, k = F / zc;
      out = out || [0, 0, 0];
      out[0] = cx + x1 * k; out[1] = cy - yc * k; out[2] = zc;
      return out;
    }
    function quad(path, pts) {
      path.moveTo(pts[0][0], pts[0][1]);
      for (var i = 1; i < pts.length; i++) path.lineTo(pts[i][0], pts[i][1]);
      path.closePath();
    }
    function rectPts(x0, z0, x1, z1, y) { return [pr(x0, y, z0), pr(x1, y, z0), pr(x1, y, z1), pr(x0, y, z1)]; }
    function glow(x, y, r, c, a) {
      if (a <= 0.003 || r <= 0) return;
      var g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(' + c + ',' + a + ')'); g.addColorStop(1, 'rgba(' + c + ',0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    }
    function fillQuad(pts, style) { var p = new Path2D(); quad(p, pts); ctx.fillStyle = style; ctx.fill(p); return p; }

    // ---------- ใบงาน ----------
    // kind: full = ส่ง เดินไป ทำ ปิด (สาธิต/แตะบูธ) · new = ใบงานใหม่รอรับ · accept = ช่างรับงานเดินไป · done = ปิดงาน
    function routeTo(b) {
      var pts = [[MIDX, CTR.z0], [MIDX, b.aisle], [b.cx, b.aisle], [b.cx, b.cz]], L = [0];
      for (var i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.abs(pts[i][0] - pts[i - 1][0]) + Math.abs(pts[i][1] - pts[i - 1][1]));
      return { pts: pts, L: L, len: L[L.length - 1] };
    }
    function busy(b) { for (var i = 0; i < jobs.length; i++) if (jobs[i].b === b) return jobs[i]; return null; }
    function addJob(b, kind, label, key, t0) {
      var r = routeTo(b), j = { b: b, kind: kind, label: label || b.label, key: key || '', t0: t0, pts: r.pts, L: r.L, len: r.len, burst: false };
      if (kind === 'full') { j.route = true; j.tech = 0.35; j.arrive = 0.35 + r.len / SPEED; j.done = j.arrive + 1.3; j.end = j.done + 2.1; }
      else if (kind === 'new') { j.route = true; j.tech = -1; j.arrive = 0.85; j.done = 1e9; j.end = 4.4; }
      else if (kind === 'accept') { j.route = true; j.tech = 0.2; j.arrive = 0.2 + r.len / SPEED; j.done = 1e9; j.end = j.arrive + 2.2; }
      else { j.route = false; j.tech = -1; j.arrive = 0; j.done = 0.05; j.end = 2.8; }
      jobs.push(j);
      while (jobs.length > MAX_JOBS) jobs.shift();
      return j;
    }
    function freeBooth() {
      var free = BOOTHS.filter(function (b) { return !busy(b); });
      return free.length ? free[(Math.random() * free.length) | 0] : null;
    }
    function introEnd() { return introAt + (REDUCE ? 0 : INTRO); }
    function along(j, s) {
      var L = j.L, n = L.length - 1;
      if (s >= L[n]) return j.pts[n];
      var i = 1; while (L[i] < s) i++;
      var u = (s - L[i - 1]) / ((L[i] - L[i - 1]) || 1), a = j.pts[i - 1], b = j.pts[i];
      return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
    }
    function burst(j) {
      j.burst = true;
      for (var i = 0; i < 24 && sparks.length < MAX_SPARKS; i++) {
        var a = Math.random() * Math.PI * 2, sp = 18 + Math.random() * 40;
        sparks.push({ x: j.b.cx, y: WALL * 0.9, z: j.b.cz, vx: Math.cos(a) * sp, vy: 34 + Math.random() * 46, vz: Math.sin(a) * sp,
          life: 1.0 + Math.random() * 0.6, age: 0, c: i % 3 === 0 ? '255,255,255' : i % 3 === 1 ? COLOR.green : COLOR.amber });
      }
    }

    function layout() {
      var w = canvas.clientWidth, h = canvas.clientHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (!w || !h) { W = H = 0; return false; }
      if (w !== W || h !== H || canvas.width !== Math.round(w * dpr)) {
        W = w; H = h;
        canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      }
      var p = place(W, H);
      cx = p.cx; cy = p.cy; F = (p.r / RH) * DC;
      return true;
    }

    function frame(dt) {
      if (!W) return;
      clock += dt;
      var t = clock, it = REDUCE ? 99 : clock - introAt, i, j, a, b;

      // ใบงานสาธิต
      if (demo && !seeded) {
        seeded = true;
        if (REDUCE) { // ภาพนิ่ง: บูธหนึ่งกำลังทำ อีกบูธปิดงานแล้ว
          var b1 = BOOTHS[13], b2 = BOOTHS[46];
          var j1 = addJob(b1, 'full', '', '', 0); j1.t0 = t - (j1.arrive + 0.6);
          var j2 = addJob(b2, 'full', '', '', 0); j2.t0 = t - (j2.done + 0.5); j2.burst = true;
        } else nextJob = INTRO + 0.2;
      }
      if (demo && dt > 0 && !REDUCE) {
        nextJob -= dt;
        if (nextJob <= 0) {
          var auto = jobs.filter(function (x) { return !x.user; }).length;
          if (auto < 3) { var fb = freeBooth(); if (fb) addJob(fb, 'full', '', '', t); }
          nextJob = 1.3 + Math.random() * 1.1;
        }
      }

      // กล้อง: หมุนช้าๆ + ที่ผู้ใช้ลาก (มีแรงเฉื่อย) + เอียงตามเมาส์
      if (!drag && dt > 0) { userYaw += yawVel * dt; yawVel *= Math.exp(-2.6 * dt); }
      var kk = 1 - Math.exp(-4 * dt);
      par.x += (par.tx - par.x) * kk; par.y += (par.ty - par.y) * kk;
      var yaw = 3.75 + (REDUCE ? 0 : t * spin) + userYaw + par.x * 0.16;
      var pitch = tilt + (REDUCE ? 0 : 0.05 * Math.sin(t * 0.21)) + par.y * 0.07;
      cT = Math.cos(yaw); sT = Math.sin(yaw); cP = Math.cos(pitch); sP = Math.sin(pitch);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      var R = (F / DC) * RH, ppu = F / DC; // พิกเซลต่อหน่วยแปลน (โดยประมาณ)
      var fa = REDUCE ? 1 : outCubic(it / 0.7);
      glow(cx, cy, R * 1.35, '29,95,224', 0.16 * fa);

      // พื้นฮอลล์: เส้นขอบวาดตัวเองตอนเปิด แล้วพื้นค่อยๆ สว่างขึ้น
      var fp = rectPts(HALL.x0, HALL.z0, HALL.x1, HALL.z1, 0), floor = new Path2D(); quad(floor, fp);
      ctx.fillStyle = 'rgba(12,22,46,' + (0.62 * fa).toFixed(3) + ')'; ctx.fill(floor);
      ctx.lineWidth = 1.3; ctx.strokeStyle = 'rgba(91,140,255,.42)';
      if (it < 0.9) {
        var per = 0; for (i = 0; i < 4; i++) { var n1 = fp[(i + 1) % 4]; per += Math.hypot(n1[0] - fp[i][0], n1[1] - fp[i][1]); }
        ctx.setLineDash([per * outCubic(it / 0.9), per]); ctx.stroke(floor); ctx.setLineDash([]);
      } else ctx.stroke(floor);

      // พื้นบูธ (ขึ้นเป็นคลื่นจาก Counter) + เก็บตำแหน่งบนจอไว้ใช้ตอนแตะ
      var tiles = new Path2D();
      for (i = 0; i < BOOTHS.length; i++) {
        b = BOOTHS[i];
        b.q = rectPts(b.x, b.z, b.x + BW, b.z + BD, 0); b.d = pr(b.cx, 0, b.cz, Q)[2];
        b.ta = REDUCE ? 1 : clamp01((it - 0.15 - (b.dc / MAXD) * 0.9) / 0.3);
        if (b.ta > 0) quad(tiles, b.q);
      }
      ctx.fillStyle = 'rgba(91,140,255,.05)'; ctx.fill(tiles);
      ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(91,140,255,.16)'; ctx.stroke(tiles);

      // แสงสแกนกวาดผ่านฮอลล์ทุก 7 วินาที (จากฝั่ง Counter ไปด้านหลัง)
      // หัวเว็บ (ภาพค้างหลังเล่นจบ): กวาดแค่ช่วงแรก ภาพที่ค้างไว้จะได้ไม่มีเส้นสแกนค้างกลางฮอลล์
      var ss = REDUCE || (opts.runFor && it > 7) ? -1 : (it - INTRO - 0.4) % 7 / 2.4;
      if (it > INTRO + 0.4 && ss >= 0 && ss <= 1) {
        var sz = HALL.z1 - outCubic(ss) * 1.02 * (HALL.z1 - HALL.z0), sa = Math.sin(ss * Math.PI);
        for (i = 0; i < BOOTHS.length; i++) {
          b = BOOTHS[i]; a = 1 - Math.abs(b.cz - sz) / 30;
          if (a > 0) fillQuad(b.q, 'rgba(' + COLOR.sky + ',' + (0.2 * a * sa).toFixed(3) + ')');
        }
        var s0 = pr(HALL.x0, 0.4, sz), s1 = pr(HALL.x1, 0.4, sz, Q);
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = 'rgba(' + COLOR.sky + ',' + (0.12 * sa) + ')'; ctx.lineWidth = 7;
        ctx.beginPath(); ctx.moveTo(s0[0], s0[1]); ctx.lineTo(s1[0], s1[1]); ctx.stroke();
        ctx.strokeStyle = 'rgba(190,215,255,' + (0.6 * sa) + ')'; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.globalCompositeOperation = 'source-over';
      }

      // กดเข้าสู่ระบบ: ไฟบูธติดเป็นคลื่นจาก Counter
      if (celebAt >= 0) {
        var front = (t - celebAt) * 420;
        if (front > MAXD + 80) celebAt = -1;
        else for (i = 0; i < BOOTHS.length; i++) {
          b = BOOTHS[i]; a = 1 - Math.abs(front - b.dc) / 55;
          if (a > 0) fillQuad(b.q, 'rgba(' + COLOR.green + ',' + (0.55 * a).toFixed(3) + ')');
        }
      }

      // บูธที่เมาส์ชี้อยู่
      if (hover && !busy(hover)) {
        var hp = fillQuad(hover.q, 'rgba(' + COLOR.sky + ',.22)');
        ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(160,195,255,.8)'; ctx.stroke(hp);
      }

      // ใบงาน: พื้นบูธเปลี่ยนสี + เส้นทางจาก Counter (วาดก่อนผนัง ผนังด้านหน้าจึงบังได้จริง)
      var techs = [];
      for (j = jobs.length - 1; j >= 0; j--) {
        var job = jobs[j], age = t - job.t0;
        job.age = age;
        if (age < 0) continue;
        if (age >= job.end) { jobs.splice(j, 1); continue; }
        b = job.b;
        var vis = Math.min(1, (job.end - age) / 0.8);
        job.vis = vis;
        if (age >= job.done && !job.burst) burst(job);
        if (age >= job.arrive || job.kind === 'done') {
          var st = age >= job.done ? 'green' : job.kind === 'new' ? 'amber' : 'ember';
          var pulse = st === 'green' ? 0.5 : 0.34 + 0.22 * Math.sin((age - job.arrive) * 8);
          fillQuad(rectPts(b.x, b.z, b.x + BW, b.z + BD, 0.2), 'rgba(' + COLOR[st] + ',' + (pulse * vis).toFixed(3) + ')');
          if (st !== 'green') { // คลื่นวงรอบบูธที่ยังไม่เสร็จ
            var kq = (age - job.arrive) % 1, g = kq * 14, rp = new Path2D();
            quad(rp, rectPts(b.x - g, b.z - g, b.x + BW + g, b.z + BD + g, 0.2));
            ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(' + COLOR[st] + ',' + ((1 - kq) * 0.8 * vis).toFixed(3) + ')'; ctx.stroke(rp);
          } else if (age - job.done < 0.9) { // วงแหวนเขียวขยายออกตอนปิดงาน
            var e = (age - job.done) / 0.9, gg = outCubic(e) * 46, rg = new Path2D();
            quad(rg, rectPts(b.x - gg, b.z - gg, b.x + BW + gg, b.z + BD + gg, 0.3));
            ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(' + COLOR.green + ',' + (0.85 * (1 - e)).toFixed(3) + ')'; ctx.stroke(rg);
          }
        } else if (job.tech >= 0) { // ปลายทาง: กรอบประบอกบูธที่ช่างกำลังไป
          var tp = new Path2D(); quad(tp, rectPts(b.x + 2, b.z + 2, b.x + BW - 2, b.z + BD - 2, 0.2));
          ctx.setLineDash([4, 4]); ctx.lineDashOffset = -t * 16;
          ctx.lineWidth = 1.3; ctx.strokeStyle = 'rgba(' + COLOR.ember + ',' + (0.7 * vis).toFixed(3) + ')'; ctx.stroke(tp);
          ctx.setLineDash([]);
        }
        // เส้นทางจาก Counter: วิ่งไปถึงบูธ แล้วจางหายหลังช่างไปถึง
        if (job.route) {
          var ra = job.kind === 'new' ? vis : age < job.arrive + 0.3 ? 1 : Math.max(0, 1 - (age - job.arrive - 0.3) / 0.6);
          if (ra > 0) {
            var grow = job.tech >= 0 ? 0.35 : job.arrive, prog = Math.min(1, age / grow) * job.len;
            {
              ctx.beginPath();
              var p0 = pr(job.pts[0][0], 0.5, job.pts[0][1]); ctx.moveTo(p0[0], p0[1]);
              for (i = 1; i < job.pts.length && job.L[i] < prog; i++) { pr(job.pts[i][0], 0.5, job.pts[i][1], P); ctx.lineTo(P[0], P[1]); }
              var hd = along(job, prog); pr(hd[0], 0.5, hd[1], P); ctx.lineTo(P[0], P[1]);
              ctx.setLineDash([6, 5]); ctx.lineDashOffset = -t * 24;
              ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(' + (job.kind === 'new' ? COLOR.amber : COLOR.ember) + ',' + (0.9 * ra).toFixed(3) + ')'; ctx.stroke();
              ctx.setLineDash([]);
              if (age < grow) { ctx.globalCompositeOperation = 'lighter'; glow(P[0], P[1], 12, job.kind === 'new' ? COLOR.amber : COLOR.ember, 0.95); ctx.globalCompositeOperation = 'source-over'; }
            }
          }
        }
        // ช่างเดินตามเส้นทาง
        if (job.tech >= 0 && age >= job.tech) {
          var s = Math.min(job.len, (age - job.tech) * SPEED), pos = along(job, s);
          var walking = s < job.len;
          techs.push({ tech: true, x: pos[0], z: pos[1], walk: walking, ph: age, a: age >= job.done ? vis : 1, d: pr(pos[0], 4, pos[1], Q)[2] });
        }
      }

      // คนเดินชมงาน
      if (dt > 0 && !REDUCE) for (i = 0; i < people.length; i++) {
        var pp = people[i];
        if (pp.pause > 0) { pp.pause -= dt; continue; }
        if (pp.vert) {
          pp.z += pp.v * dt;
          if (pp.z < AISLES[0] || pp.z > AISLES[AISLES.length - 1]) { pp.v = -pp.v; pp.z = Math.max(AISLES[0], Math.min(AISLES[AISLES.length - 1], pp.z)); }
        } else {
          pp.x += pp.v * dt;
          if (pp.x < HALL.x0 + 6 || pp.x > HALL.x1 - 6) { pp.v = -pp.v; pp.x = Math.max(HALL.x0 + 6, Math.min(HALL.x1 - 6, pp.x)); }
        }
        if (Math.random() < 0.1 * dt) pp.pause = 0.6 + Math.random() * 2.2; // หยุดดูบูธ
      }

      // ผนังบูธ + โต๊ะ Counter + คน: เรียงจากไกลไปใกล้ (ของใกล้วาดทับของไกล) ผนังผุดขึ้นจากพื้นตอนเปิด
      var items = [];
      for (i = 0; i < WALLS.length; i++) {
        var w = WALLS[i];
        w.hf = REDUCE ? 1 : outBack((it - 0.25 - (w.dc / MAXD) * 0.9) / 0.45);
        if (w.hf <= 0.01) continue;
        var wh = WALL * w.hf;
        w.p = [pr(w.ax, 0, w.az), pr(w.bx, 0, w.bz), pr(w.bx, wh, w.bz), pr(w.ax, wh, w.az)];
        w.d = pr((w.ax + w.bx) / 2, wh / 2, (w.az + w.bz) / 2, Q)[2];
        items.push(w);
      }
      var cf = REDUCE ? 1 : outBack((it - 0.05) / 0.5);
      if (cf > 0.01) items.push({ counter: true, h: CTR.h * cf, d: pr(MIDX, CTR.h / 2, CZ, Q)[2] });
      var pa = REDUCE ? 1 : clamp01((it - INTRO + 0.4) / 0.6);
      if (pa > 0) for (i = 0; i < people.length; i++) { var q = people[i]; q.d = pr(q.x, 3, q.z, Q)[2]; q.a = pa; items.push(q); }
      for (i = 0; i < techs.length; i++) items.push(techs[i]);
      items.sort(function (m, n) { return n.d - m.d; });
      var shadeSpine = Math.abs(cT), shadeCross = Math.abs(sT);
      var sendGlow = 0;
      for (i = 0; i < jobs.length; i++) if (jobs[i].age >= 0 && jobs[i].age < 0.6 && jobs[i].route) sendGlow = Math.max(sendGlow, 1 - jobs[i].age / 0.6);
      for (i = 0; i < items.length; i++) {
        var itm = items[i];
        if (itm.counter) { drawCounter(itm.h, sendGlow); continue; }
        if (itm.tech) { drawTech(itm, ppu); continue; }
        if (itm.vert !== undefined) { drawPerson(itm, ppu); continue; }
        var sh = itm.spine ? shadeSpine : shadeCross, fog = 1 - 0.45 * clamp01((itm.d - (DC - RH)) / (2 * RH));
        var wp = new Path2D(); quad(wp, itm.p);
        ctx.fillStyle = 'rgba(40,82,190,' + ((0.16 + 0.34 * sh) * fog).toFixed(3) + ')'; ctx.fill(wp);
        ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(91,140,255,' + (0.22 * fog).toFixed(3) + ')'; ctx.stroke(wp);
        var edge = (0.45 + 0.4 * sh) * fog;
        if (itm.hf < 1 && itm.hf > 0) edge = Math.min(1, edge + 0.5 * (1 - itm.hf)); // ขอบบนสว่างตอนกำลังผุดขึ้น
        ctx.lineWidth = 1.2; ctx.strokeStyle = 'rgba(160,195,255,' + edge.toFixed(3) + ')';
        ctx.beginPath(); ctx.moveTo(itm.p[3][0], itm.p[3][1]); ctx.lineTo(itm.p[2][0], itm.p[2][1]); ctx.stroke();
      }

      // พลุตอนปิดงาน
      if (sparks.length) {
        ctx.globalCompositeOperation = 'lighter';
        for (i = sparks.length - 1; i >= 0; i--) {
          var sk = sparks[i];
          if (dt > 0) { sk.age += dt; sk.vy -= 95 * dt; sk.x += sk.vx * dt; sk.y += sk.vy * dt; sk.z += sk.vz * dt; if (sk.y < 0.5) { sk.y = 0.5; sk.vy *= -0.35; sk.vx *= 0.6; sk.vz *= 0.6; } }
          if (sk.age >= sk.life) { sparks.splice(i, 1); continue; }
          var la = 1 - sk.age / sk.life, sp2 = pr(sk.x, sk.y, sk.z, Q);
          ctx.fillStyle = 'rgba(' + sk.c + ',' + (0.95 * la).toFixed(3) + ')';
          ctx.beginPath(); ctx.arc(sp2[0], sp2[1], Math.max(1, 1.6 * ppu * (0.6 + 0.4 * la)), 0, 7); ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
      }

      // ลำแสงเหนือบูธที่มีใบงาน + ป้ายเลขบูธ
      ctx.font = '600 11px "IBM Plex Mono", ui-monospace, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      for (j = 0; j < jobs.length; j++) {
        var jb = jobs[j]; a = jb.age;
        if (a === undefined || a < 0 || (a < jb.arrive && jb.kind !== 'done')) continue;
        b = jb.b;
        var green = a >= jb.done, col = green ? COLOR.green : jb.kind === 'new' ? COLOR.amber : COLOR.ember;
        var bv = Math.min(1, (a - (jb.kind === 'done' ? 0 : jb.arrive)) / 0.3) * jb.vis;
        var bot = pr(b.cx, 0, b.cz), top = pr(b.cx, WALL * 2.6 + (REDUCE ? 0 : 2 * Math.sin(t * 3 + b.cx)), b.cz);
        ctx.globalCompositeOperation = 'lighter';
        var lg = ctx.createLinearGradient(bot[0], bot[1], top[0], top[1]);
        lg.addColorStop(0, 'rgba(' + col + ',' + (0.75 * bv) + ')'); lg.addColorStop(1, 'rgba(' + col + ',0.04)');
        ctx.strokeStyle = lg; ctx.lineWidth = 7; ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.moveTo(bot[0], bot[1]); ctx.lineTo(top[0], top[1]); ctx.stroke();
        ctx.globalAlpha = 1; ctx.lineWidth = 1.6; ctx.stroke();
        glow(top[0], top[1], 13, col, 0.85 * bv);
        ctx.globalCompositeOperation = 'source-over';
        var pop = green ? 1 + 0.35 * Math.max(0, 1 - (a - jb.done) / 0.35) : 1;
        ctx.fillStyle = 'rgba(' + col + ',' + bv + ')'; ctx.beginPath(); ctx.arc(top[0], top[1], (green ? 6.5 : 4) * pop, 0, 7); ctx.fill();
        if (green) {
          ctx.strokeStyle = 'rgba(5,7,12,' + bv + ')'; ctx.lineWidth = 1.8; ctx.beginPath();
          ctx.moveTo(top[0] - 3, top[1]); ctx.lineTo(top[0] - 0.8, top[1] + 2.3); ctx.lineTo(top[0] + 3.2, top[1] - 2.4); ctx.stroke();
        }
        ctx.fillStyle = 'rgba(255,255,255,' + (0.92 * bv) + ')'; ctx.fillText(jb.label, top[0], top[1] - 12);
      }
      if (hover && !busy(hover)) {
        var hl = pr(hover.cx, WALL + 8, hover.cz, Q);
        ctx.fillStyle = 'rgba(220,232,255,.95)'; ctx.fillText(hover.label, hl[0], hl[1]);
      }
      ctx.textAlign = 'left';
    }

    function drawCounter(h, hot) {
      var x0 = CTR.x0, x1 = CTR.x1, z0 = CTR.z0, z1 = CTR.z1;
      // ด้านข้างที่หันหากล้อง แล้วด้านบน
      var sides = [[x0, z0, x1, z0, 0, -1], [x1, z0, x1, z1, 1, 0], [x1, z1, x0, z1, 0, 1], [x0, z1, x0, z0, -1, 0]];
      var vx = -sT, vz = -cT; // ทิศจากฮอลล์ไปหากล้อง (มองจากด้านบน)
      for (var i = 0; i < 4; i++) {
        var s = sides[i];
        if (s[4] * vx + s[5] * vz <= 0) continue;
        fillQuad([pr(s[0], 0, s[1]), pr(s[2], 0, s[3]), pr(s[2], h, s[3]), pr(s[0], h, s[1])], 'rgba(22,70,190,.85)');
      }
      var tp = fillQuad(rectPts(x0, z0, x1, z1, h), 'rgba(29,95,224,.95)');
      ctx.lineWidth = 1.2; ctx.strokeStyle = 'rgba(160,195,255,.85)'; ctx.stroke(tp);
      if (hot > 0) { // ส่งใบงานออกไป: Counter สว่างวาบ
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(' + COLOR.ember + ',' + (0.45 * hot).toFixed(3) + ')'; ctx.fill(tp);
        var c0 = pr(MIDX, h, CZ, Q); glow(c0[0], c0[1], 26, COLOR.ember, 0.5 * hot);
        ctx.globalCompositeOperation = 'source-over';
      }
      var lp = pr(MIDX, h + 9, CZ, Q);
      ctx.font = '600 9px "IBM Plex Mono", ui-monospace, monospace'; ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillText('COUNTER', lp[0], lp[1]);
      ctx.textAlign = 'left';
    }
    // คนเดินชมงาน: ตัวเล็กสีฟ้าอ่อน
    function drawPerson(q, ppu) {
      var f = pr(q.x, 0, q.z), hd = pr(q.x, 5.4, q.z, Q), w = Math.max(1.1, 2.1 * ppu);
      ctx.strokeStyle = 'rgba(170,200,255,' + (0.7 * q.a).toFixed(3) + ')'; ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(f[0], f[1]); ctx.lineTo(hd[0], hd[1] + w * 0.6); ctx.stroke();
      ctx.fillStyle = 'rgba(225,236,255,' + (0.85 * q.a).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(hd[0], hd[1], Math.max(0.9, 1.25 * ppu), 0, 7); ctx.fill();
    }
    // ช่าง: ตัวสีส้ม หมวกเหลือง มีแสงที่เท้า
    function drawTech(q, ppu) {
      var bob = q.walk && !REDUCE ? Math.abs(Math.sin(q.ph * 13)) * 0.9 : 0;
      var f = pr(q.x, bob, q.z), hd = pr(q.x, 7.2 + bob, q.z, Q), w = Math.max(1.6, 2.8 * ppu);
      ctx.globalCompositeOperation = 'lighter';
      glow(f[0], f[1], Math.max(8, 9 * ppu), COLOR.ember, 0.6 * q.a);
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = 'rgba(' + COLOR.ember + ',' + q.a.toFixed(3) + ')'; ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(f[0], f[1]); ctx.lineTo(hd[0], hd[1] + w * 0.5); ctx.stroke();
      ctx.fillStyle = 'rgba(255,214,90,' + q.a.toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(hd[0], hd[1], Math.max(1.4, 1.8 * ppu), 0, 7); ctx.fill();
    }

    // หาบูธที่จุด (x, y) บนจอ (เอาบูธที่อยู่ใกล้กล้องที่สุดถ้าซ้อนกัน)
    function hit(x, y) {
      var best = null;
      for (var i = 0; i < BOOTHS.length; i++) {
        var b = BOOTHS[i], q = b.q; if (!q || !(b.ta > 0.5)) continue;
        var sign = 0, inside = true;
        for (var k = 0; k < 4; k++) {
          var p = q[k], n = q[(k + 1) % 4], cr = (n[0] - p[0]) * (y - p[1]) - (n[1] - p[1]) * (x - p[0]);
          if (cr !== 0) { var sg = cr > 0 ? 1 : -1; if (!sign) sign = sg; else if (sg !== sign) { inside = false; break; } }
        }
        if (inside && (!best || b.d < best.d)) best = b;
      }
      return best;
    }

    // ภาพสุดท้ายก่อนค้าง: ฮอลล์ต้องสร้างเสร็จและไม่มีใบงานค้างครึ่งทาง
    // (เช่น เปิดแอปไว้เบื้องหลังหรือเลื่อนหัวเว็บพ้นจอจนหมดเวลา ตอนกลับมาจะไม่เห็นฮอลล์สร้างไม่เสร็จค้างไว้)
    function settle() {
      if (clock < introAt + 7.2) clock = introAt + 7.2;
      jobs = []; sparks = []; celebAt = -1; drag = null; lastT0 = -1e9;
    }
    function loop(ms) {
      raf = 0;
      var last = runUntil && ms > runUntil;
      if (last) { settle(); frame(0); running = false; return; }
      if (!minGap || !lastMs || ms - lastMs >= minGap) {
        var dt = lastMs ? Math.min(0.1, (ms - lastMs) / 1000) : 1 / 60;
        lastMs = ms;
        frame(dt);
      }
      schedule();
    }
    function schedule() { if (!raf && running && !REDUCE && !document.hidden && onScreen) raf = requestAnimationFrame(loop); }
    function redraw() { if (layout()) frame(0); }
    function onResize() { if (listening) { redraw(); schedule(); } }
    function onVisibility() { if (raf) { cancelAnimationFrame(raf); raf = 0; } lastMs = 0; schedule(); }
    function wake(ms) {
      if (REDUCE || !listening) return;
      var until = performance.now() + ms;
      if (!running) { running = true; runUntil = until; lastMs = 0; }
      else if (runUntil) runUntil = Math.max(runUntil, until);
      schedule();
    }
    var listening = false, ro = null, io = null;
    function listen(on) {
      if (on === listening) return; listening = on;
      var f = on ? 'addEventListener' : 'removeEventListener';
      window[f]('resize', onResize); document[f]('visibilitychange', onVisibility);
      // กรอบเปลี่ยนขนาดเอง (เช่น หัวเว็บสูงขึ้นเมื่อมีคนออนไลน์) ก็วาดใหม่ให้พอดี
      if (on && window.ResizeObserver) { ro = new ResizeObserver(onResize); ro.observe(canvas); }
      if (!on && ro) { ro.disconnect(); ro = null; }
      if (on && window.IntersectionObserver) { io = new IntersectionObserver(function (es) { onScreen = es[es.length - 1].isIntersecting; onVisibility(); }); io.observe(canvas); }
      if (!on && io) { io.disconnect(); io = null; onScreen = true; }
    }
    return {
      start: function () {
        listen(true);
        var now = performance.now();
        lastMs = 0; running = true; runUntil = opts.runFor ? now + opts.runFor : 0;
        introAt = clock; jobs = []; sparks = []; seeded = false; celebAt = -1; userYaw = 0; yawVel = 0; lastT0 = -1e9;
        drag = hover = null; par.tx = par.ty = 0;
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        if (layout()) frame(0);
        schedule();
      },
      // หยุดขยับแต่คงภาพไว้ (ยังวาดใหม่เมื่อหมุนจอ/ย่อขยายหน้าต่าง)
      pause: function () { running = false; if (raf) { cancelAnimationFrame(raf); raf = 0; } },
      // หยุดทั้งหมด ไม่ฟังเหตุการณ์ใดๆ
      stop: function () { running = false; if (raf) { cancelAnimationFrame(raf); raf = 0; } listen(false); W = H = 0; drag = hover = null; },
      redraw: redraw,
      // ใบงานจริง (หัวเว็บ): kind = new | accept | done, label = เลขบูธ, key = รหัสใบงาน
      // ตำแหน่งบูธในภาพเลือกจากเลขบูธ (ฮอลล์นี้เป็นภาพประกอบ ไม่ใช่แปลนจริง)
      ping: function (kind, label, key) {
        if (REDUCE || !listening || !W) return;
        key = String(key || label || Math.random());
        var i, old = null;
        for (i = 0; i < jobs.length; i++) if (jobs[i].key === key) { old = jobs[i]; break; }
        if (!old) { // ใบงานเข้ามาพร้อมกันหลายใบ: รอเล่นได้ไม่เกิน 3 ใบ ที่เหลือข้ามไป (ภาพไม่เล่นยาวและไม่แย่งเครื่อง)
          var pending = 0;
          for (i = 0; i < jobs.length; i++) if (jobs[i].user && jobs[i].t0 > clock) pending++;
          if (pending >= 3) return;
        }
        if (old) jobs.splice(jobs.indexOf(old), 1);
        var b = old ? old.b : null;
        if (!b) {
          var h0 = hash(String(label || key));
          for (i = 0; i < BOOTHS.length; i++) { var c = BOOTHS[(h0 + i) % BOOTHS.length]; if (!busy(c)) { b = c; break; } }
        }
        if (!b) return;
        var t0 = Math.max(clock, introEnd(), lastT0 + 0.45); // หลายใบพร้อมกัน: เล่นห่างกันทีละนิด
        lastT0 = t0;
        var j = addJob(b, kind === 'new' || kind === 'accept' || kind === 'done' ? kind : 'new', '', key, t0);
        j.label = String(label || '').slice(0, 8); // ใบงานที่ไม่ได้ใส่เลขบูธ: ไม่ขึ้นป้าย (ไม่เอาชื่อบูธสมมติมาแสดง)
        j.user = true;
        wake((t0 - clock + j.end) * 1000 + 1200);
      },
      // นิ้ว/เมาส์บนหน้าล็อกอิน: type = down | move | up | cancel | leave, (x, y) เทียบกับมุมซ้ายบนของภาพ
      // คืนค่า true เมื่อชี้อยู่บนบูธ (ไว้เปลี่ยนรูปเมาส์เป็นมือ)
      pointer: function (type, x, y, pointerType, onUI) {
        if (REDUCE || !W || !running) return false;
        if (type === 'down') { drag = { x: x, y: y, lx: x, lt: performance.now(), moved: 0 }; yawVel = 0; return !!hit(x, y); }
        if (type === 'move') {
          if (pointerType === 'mouse') { par.tx = Math.max(-1, Math.min(1, (x / W) * 2 - 1)); par.ty = Math.max(-1, Math.min(1, (y / H) * 2 - 1)); }
          if (drag) {
            var now = performance.now(), dx = x - drag.lx;
            drag.moved += Math.abs(dx) + Math.abs(y - drag.y) * 0.2; drag.y = y;
            userYaw += dx * 0.008; // ฝั่งใกล้ตัวเลื่อนตามนิ้ว
            yawVel = dx * 0.008 / Math.max(0.008, (now - drag.lt) / 1000);
            drag.lx = x; drag.lt = now;
            hover = null;
            return false;
          }
          hover = onUI ? null : hit(x, y);
          return !!hover;
        }
        if (type === 'up') {
          if (drag && drag.moved < 8) {
            yawVel = 0;
            var b = hit(x, y);
            if (b) { // แตะบูธ: ใบงานวิ่งไปบูธนั้น
              var old = busy(b);
              if (!old) { var j = addJob(b, 'full', '', '', Math.max(clock, introEnd())); j.user = true; }
              else if (old.kind === 'full' && old.age >= 0 && old.age < old.done) old.t0 = clock - old.done; // แตะบูธที่กำลังทำ: ปิดงานทันที
            }
          } else if (drag && performance.now() - drag.lt > 80) yawVel = 0; // ค้างนิ้วไว้ก่อนปล่อย: ไม่ไถลต่อ
          drag = null;
          return false;
        }
        drag = null; hover = null;
        if (type === 'leave') { par.tx = 0; par.ty = 0; }
        return false;
      },
      // กดเข้าสู่ระบบ: ไฟบูธติดเป็นคลื่นจาก Counter
      celebrate: function () { if (!REDUCE && W) celebAt = clock; }
    };
  }
  window.JTBooth3D = { create: create, reduced: REDUCE };
})();
