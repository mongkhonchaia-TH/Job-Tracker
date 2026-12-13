// แปลนบูธ 3 มิติ วาดเองด้วย canvas (ไม่ใช้ไลบรารีเพิ่ม): หน้าล็อกอิน และหัวเว็บ
// ฮอลล์งานแสดงสินค้า 60 บูธ (ผนังบูธเป็นแบบ 3 มิติ) กล้องค่อยๆ หมุนรอบฮอลล์
// ใบงานวิ่งเป็นเส้นจาก Counter ไปบูธ บูธขึ้นสีส้ม (กำลังทำ) แล้วเป็นสีเขียว (ปิดงาน)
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
  var HALL = { x0: -14, x1: PW + 14, z0: 0, z1: PH + 34 };
  var OX = (HALL.x0 + HALL.x1) / 2, OZ = (HALL.z0 + HALL.z1) / 2;
  var RH = Math.sqrt(Math.pow(HALL.x1 - HALL.x0, 2) + Math.pow(HALL.z1 - HALL.z0, 2)) / 2;
  var DC = RH * 2.6; // ระยะกล้อง: ยิ่งไกล มุมมองยิ่งแบน
  var BOOTHS = [], WALLS = [];
  (function () {
    var r, c, p, h, k, zA;
    for (r = 0; r < ROWS; r++) for (c = 0; c < COLS; c++) {
      zA = pairTop(r >> 1);
      // แถวคู่หันหลังชนกัน: แถวบนเปิดหน้าออกทางเดินด้านบน แถวล่างเปิดออกทางเดินด้านล่าง
      BOOTHS.push({ x: xOf(c), z: zA + (r & 1) * BD, label: 'ABCDEF'.charAt(r) + (c + 1),
        aisle: (r & 1) ? zA + 2 * BD + A / 2 : zA - A / 2, busy: false });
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
  })();
  var COLOR = { ember: '255,138,76', green: '61,220,151' };

  // place(W, H) → { cx, cy, r }: จุดกลางฮอลล์บนจอ และรัศมีที่ฮอลล์กินพื้นที่ (พิกเซล)
  // opts.speed เรเดียน/วินาทีที่กล้องหมุน · opts.runFor ขยับกี่มิลลิวินาทีแล้วค้างภาพ (ประหยัดแบตเตอรี่)
  // opts.fps วาดกี่ภาพต่อวินาที (ไม่ใส่ = ตามจอ) · เลื่อนพ้นจอหรือสลับแอป: หยุดวาดจนกว่าจะกลับมา
  // opts.tilt มุมกล้องก้มลง (เรเดียน, ค่าเดิม 0.86): น้อยลง = มองเฉียงขึ้น ฮอลล์เตี้ยลง เหมาะกับแถบเตี้ยๆ อย่างหัวเว็บ
  function create(canvas, place, opts) {
    opts = opts || {};
    var ctx = canvas.getContext('2d');
    var W = 0, H = 0, dpr = 1, cx = 0, cy = 0, F = 1, raf = 0, running = false, startedAt = 0, lastMs = 0, onScreen = true;
    var minGap = opts.fps ? 1000 / opts.fps - 2 : 0, spin = opts.speed || 0.07, tilt = opts.tilt || 0.86;
    var clock = 0, jobs = [], nextJob = 0, seeded = false;
    var cT = 1, sT = 0, cP = 1, sP = 0, P = [0, 0, 0];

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
      var g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(' + c + ',' + a + ')'); g.addColorStop(1, 'rgba(' + c + ',0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    }

    function spawn(age) {
      var free = BOOTHS.filter(function (b) { return !b.busy; });
      if (!free.length) return;
      var b = free[(Math.random() * free.length) | 0], bx = b.x + BW / 2, bz = b.z + BD / 2;
      var pts = [[MIDX, CTR.z0], [MIDX, b.aisle], [bx, b.aisle], [bx, bz]], L = [0];
      for (var i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.abs(pts[i][0] - pts[i - 1][0]) + Math.abs(pts[i][1] - pts[i - 1][1]));
      b.busy = true;
      jobs.push({ b: b, t0: clock - age, pts: pts, L: L });
    }
    function along(j, s) {
      var L = j.L, n = L.length - 1;
      if (s >= L[n]) return j.pts[n];
      var i = 1; while (L[i] < s) i++;
      var u = (s - L[i - 1]) / ((L[i] - L[i - 1]) || 1), a = j.pts[i - 1], b = j.pts[i];
      return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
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
      var t = clock, i, j, a, b;
      if (!seeded) { seeded = true; spawn(3.9); spawn(1.9); nextJob = 0.7; }
      if (dt > 0 && !REDUCE) {
        nextJob -= dt;
        if (nextJob <= 0) { if (jobs.length < 4) spawn(0); nextJob = 0.9 + Math.random() * 0.8; }
      }
      var yaw = 3.75 + (REDUCE ? 0 : t * spin), pitch = tilt + (REDUCE ? 0 : 0.05 * Math.sin(t * 0.21));
      cT = Math.cos(yaw); sT = Math.sin(yaw); cP = Math.cos(pitch); sP = Math.sin(pitch);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      var R = (F / DC) * RH;
      glow(cx, cy, R * 1.35, '29,95,224', 0.16);

      // พื้นฮอลล์ + พื้นบูธ
      var floor = new Path2D(); quad(floor, rectPts(HALL.x0, HALL.z0, HALL.x1, HALL.z1, 0));
      ctx.fillStyle = 'rgba(12,22,46,.62)'; ctx.fill(floor);
      ctx.lineWidth = 1.3; ctx.strokeStyle = 'rgba(91,140,255,.42)'; ctx.stroke(floor);
      var tiles = new Path2D();
      for (i = 0; i < BOOTHS.length; i++) { b = BOOTHS[i]; quad(tiles, rectPts(b.x, b.z, b.x + BW, b.z + BD, 0)); }
      ctx.fillStyle = 'rgba(91,140,255,.05)'; ctx.fill(tiles);
      ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(91,140,255,.16)'; ctx.stroke(tiles);

      // ใบงาน: พื้นบูธเปลี่ยนสี + เส้นทางจาก Counter (วาดก่อนผนัง ผนังด้านหน้าจึงบังได้จริง)
      for (j = jobs.length - 1; j >= 0; j--) {
        var job = jobs[j], age = t - job.t0;
        b = job.b;
        if (age >= 6) { b.busy = false; jobs.splice(j, 1); continue; }
        job.age = age;
        if (age >= 1.2) {
          var orange = age < 3.4, ca = orange ? 0.34 + 0.22 * Math.sin((age - 1.2) * 8) : 0.5 * Math.min(1, (6 - age) / 1);
          var tp = new Path2D(); quad(tp, rectPts(b.x, b.z, b.x + BW, b.z + BD, 0.2));
          ctx.fillStyle = 'rgba(' + (orange ? COLOR.ember : COLOR.green) + ',' + ca + ')'; ctx.fill(tp);
          if (orange) {
            var kk = (age - 1.2) % 1, g = kk * 14, rp = new Path2D();
            quad(rp, rectPts(b.x - g, b.z - g, b.x + BW + g, b.z + BD + g, 0.2));
            ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(' + COLOR.ember + ',' + ((1 - kk) * 0.8) + ')'; ctx.stroke(rp);
          }
        }
        if (age < 4.2) {
          var ra = age < 3.4 ? 1 : Math.max(0, 1 - (age - 3.4) / 0.8), prog = Math.min(1, age / 1.2) * job.L[job.L.length - 1];
          ctx.beginPath();
          var p0 = pr(job.pts[0][0], 0.5, job.pts[0][1]); ctx.moveTo(p0[0], p0[1]);
          for (i = 1; i < job.pts.length && job.L[i] < prog; i++) { pr(job.pts[i][0], 0.5, job.pts[i][1], P); ctx.lineTo(P[0], P[1]); }
          var hd = along(job, prog); pr(hd[0], 0.5, hd[1], P); ctx.lineTo(P[0], P[1]);
          ctx.setLineDash([6, 5]); ctx.lineDashOffset = -t * 24;
          ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(' + COLOR.ember + ',' + (0.9 * ra) + ')'; ctx.stroke();
          ctx.setLineDash([]);
          if (age < 1.2) { ctx.globalCompositeOperation = 'lighter'; glow(P[0], P[1], 12, COLOR.ember, 0.95); ctx.globalCompositeOperation = 'source-over'; }
        }
      }

      // ผนังบูธ + โต๊ะ Counter: เรียงจากไกลไปใกล้ (ของใกล้วาดทับของไกล)
      var items = [];
      for (i = 0; i < WALLS.length; i++) {
        var w = WALLS[i];
        w.p = [pr(w.ax, 0, w.az), pr(w.bx, 0, w.bz), pr(w.bx, WALL, w.bz), pr(w.ax, WALL, w.az)];
        w.d = pr((w.ax + w.bx) / 2, WALL / 2, (w.az + w.bz) / 2)[2];
        items.push(w);
      }
      var ctr = { counter: true, d: pr(MIDX, CTR.h / 2, (CTR.z0 + CTR.z1) / 2)[2] };
      items.push(ctr);
      items.sort(function (m, n) { return n.d - m.d; });
      var shadeSpine = Math.abs(cT), shadeCross = Math.abs(sT);
      for (i = 0; i < items.length; i++) {
        var it = items[i];
        if (it.counter) { drawCounter(); continue; }
        var sh = it.spine ? shadeSpine : shadeCross, fog = 1 - 0.45 * Math.max(0, Math.min(1, (it.d - (DC - RH)) / (2 * RH)));
        var wp = new Path2D(); quad(wp, it.p);
        ctx.fillStyle = 'rgba(40,82,190,' + ((0.16 + 0.34 * sh) * fog).toFixed(3) + ')'; ctx.fill(wp);
        ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(91,140,255,' + (0.22 * fog).toFixed(3) + ')'; ctx.stroke(wp);
        ctx.lineWidth = 1.2; ctx.strokeStyle = 'rgba(160,195,255,' + ((0.45 + 0.4 * sh) * fog).toFixed(3) + ')';
        ctx.beginPath(); ctx.moveTo(it.p[3][0], it.p[3][1]); ctx.lineTo(it.p[2][0], it.p[2][1]); ctx.stroke();
      }

      // ลำแสงเหนือบูธที่มีใบงาน + ป้ายเลขบูธ
      ctx.font = '600 11px "IBM Plex Mono", ui-monospace, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      for (j = 0; j < jobs.length; j++) {
        var jb = jobs[j]; a = jb.age;
        if (a === undefined || a < 1.2) continue;
        b = jb.b;
        var green = a >= 3.4, col = green ? COLOR.green : COLOR.ember;
        var vis = Math.min(1, (a - 1.2) / 0.3) * (a > 5 ? Math.max(0, 6 - a) : 1);
        var bxc = b.x + BW / 2, bzc = b.z + BD / 2;
        var bot = pr(bxc, 0, bzc), top = pr(bxc, WALL * 2.6 + (REDUCE ? 0 : 2 * Math.sin(t * 3 + bxc)), bzc);
        ctx.globalCompositeOperation = 'lighter';
        var lg = ctx.createLinearGradient(bot[0], bot[1], top[0], top[1]);
        lg.addColorStop(0, 'rgba(' + col + ',' + (0.75 * vis) + ')'); lg.addColorStop(1, 'rgba(' + col + ',0.04)');
        ctx.strokeStyle = lg; ctx.lineWidth = 7; ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.moveTo(bot[0], bot[1]); ctx.lineTo(top[0], top[1]); ctx.stroke();
        ctx.globalAlpha = 1; ctx.lineWidth = 1.6; ctx.stroke();
        glow(top[0], top[1], 13, col, 0.85 * vis);
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = 'rgba(' + col + ',' + vis + ')'; ctx.beginPath(); ctx.arc(top[0], top[1], green ? 6.5 : 4, 0, 7); ctx.fill();
        if (green) {
          ctx.strokeStyle = 'rgba(5,7,12,' + vis + ')'; ctx.lineWidth = 1.8; ctx.beginPath();
          ctx.moveTo(top[0] - 3, top[1]); ctx.lineTo(top[0] - 0.8, top[1] + 2.3); ctx.lineTo(top[0] + 3.2, top[1] - 2.4); ctx.stroke();
        }
        ctx.fillStyle = 'rgba(255,255,255,' + (0.92 * vis) + ')'; ctx.fillText(b.label, top[0], top[1] - 12);
      }
      ctx.textAlign = 'left';
    }

    function drawCounter() {
      var x0 = CTR.x0, x1 = CTR.x1, z0 = CTR.z0, z1 = CTR.z1, h = CTR.h;
      // ด้านข้างที่หันหากล้อง แล้วด้านบน
      var sides = [[x0, z0, x1, z0, 0, -1], [x1, z0, x1, z1, 1, 0], [x1, z1, x0, z1, 0, 1], [x0, z1, x0, z0, -1, 0]];
      var vx = -sT, vz = -cT; // ทิศจากฮอลล์ไปหากล้อง (มองจากด้านบน)
      for (var i = 0; i < 4; i++) {
        var s = sides[i];
        if (s[4] * vx + s[5] * vz <= 0) continue;
        var sp = new Path2D(); quad(sp, [pr(s[0], 0, s[1]), pr(s[2], 0, s[3]), pr(s[2], h, s[3]), pr(s[0], h, s[1])]);
        ctx.fillStyle = 'rgba(22,70,190,.85)'; ctx.fill(sp);
      }
      var tp = new Path2D(); quad(tp, rectPts(x0, z0, x1, z1, h));
      ctx.fillStyle = 'rgba(29,95,224,.95)'; ctx.fill(tp);
      ctx.lineWidth = 1.2; ctx.strokeStyle = 'rgba(160,195,255,.85)'; ctx.stroke(tp);
      var lp = pr(MIDX, h + 9, (z0 + z1) / 2);
      ctx.font = '600 9px "IBM Plex Mono", ui-monospace, monospace'; ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillText('COUNTER', lp[0], lp[1]);
      ctx.textAlign = 'left';
    }

    function loop(ms) {
      raf = 0;
      var last = opts.runFor && ms - startedAt > opts.runFor;
      if (last || !minGap || !lastMs || ms - lastMs >= minGap) {
        var dt = lastMs ? Math.min(0.1, (ms - lastMs) / 1000) : 1 / 60;
        lastMs = ms;
        frame(dt);
      }
      if (last) { running = false; return; }
      schedule();
    }
    function schedule() { if (!raf && running && !REDUCE && !document.hidden && onScreen) raf = requestAnimationFrame(loop); }
    function redraw() { if (layout()) frame(0); }
    function onResize() { if (listening) { redraw(); schedule(); } }
    function onVisibility() { if (raf) { cancelAnimationFrame(raf); raf = 0; } lastMs = 0; schedule(); }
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
        startedAt = performance.now(); lastMs = 0; running = true;
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        if (layout()) frame(0);
        schedule();
      },
      // หยุดขยับแต่คงภาพไว้ (ยังวาดใหม่เมื่อหมุนจอ/ย่อขยายหน้าต่าง)
      pause: function () { running = false; if (raf) { cancelAnimationFrame(raf); raf = 0; } },
      // หยุดทั้งหมด ไม่ฟังเหตุการณ์ใดๆ
      stop: function () { running = false; if (raf) { cancelAnimationFrame(raf); raf = 0; } listen(false); W = H = 0; },
      redraw: redraw
    };
  }
  window.JTBooth3D = { create: create, reduced: REDUCE };
})();
