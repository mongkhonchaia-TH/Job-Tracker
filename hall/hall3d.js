// ฮอลล์ 3 มิติ: ตู้เมนกับผังบูธอยู่ในฉากเดียวกัน เปิดครั้งแรกเริ่มที่ตู้เมน สับคันโยกแล้วกล้องบินเข้าฮอลล์ ไม่ตัดภาพ
// วาดเฉพาะตอนมีอะไรขยับ: ไม่มีใครแตะสักพัก ฉากหยุดนิ่ง ไม่กินแบตเตอรี่
(function () {
'use strict';
const T = window.THREE;
const KM = .42, BH = .26, FRONT = 16.8; // 1 เมตรจริง = .42 ในฉาก ขอบหน้าฮอลล์อยู่ที่เดิมเสมอ ตู้เมนจึงไม่ต้องขยับ
let EV = null, GX = v => v, GZ = v => v;
const PIT = {}, PIT2 = {}, BOOTHS = [], byName = {}, HALL = { x0: -21, x1: 21, z0: -25, z1: FRONT };
// รับข้อมูลงาน (หน่วยเมตร มุมซ้ายล่างของแปลนเป็น 0,0) แล้วคำนวณฮอลล์ หลุม และบูธทั้งหมดใหม่
function use(ev) {
  EV = ev || { w: 100, h: 98, booths: [], dots: [], grid: null }; const cx = EV.w / 2; GX = v => (v - cx) * KM; GZ = v => FRONT + .1 - v * KM;
  Object.assign(HALL, { x0: GX(0) - .5, x1: GX(EV.w) + .5, z0: GZ(EV.h) - .9 }); [PIT, PIT2, byName].forEach(o => Object.keys(o).forEach(k => delete o[k])); BOOTHS.length = 0; const pits = pitMap(EV);
  EV.booths.forEach((b, i) => { const near = b.near || [], p = pits[near[0]], area = !!b.area; PIT[b.n] = area ? b.area.join(', ') : near[0] || ''; PIT2[b.n] = near[1] || '';
    const o = { name: b.n, i, x: GX(b.x), z: GZ(b.y), w: b.w * KM - .05, d: b.d * KM - .05, pit: PIT[b.n], ptx: p && !area ? GX(p.x) : null, ptz: p && !area ? GZ(p.y) : null, com: b.k || 0, area, zone: b.k ? (b.k === 2 ? 'ร้านอื่น' : 'ส่วนกลาง') : /^[A-Z]+/.exec(b.n)[0] }; BOOTHS.push(o); byName[b.n] = o; });
}
const pitPos = b => new T.Vector3(b.ptx, 0, b.ptz);

const CAB = { x: -6, z: 18.2 };
const COL = { wait: '#F59E0B', work: '#4C8DFF', late: '#FF5A1F', done: '#FBBF24' };
const REDUCE = matchMedia('(prefers-reduced-motion: reduce)');
const lerp = (a, b, k) => a + (b - a) * k;
const E = {
  out: k => 1 - Math.pow(1 - k, 3), inOut: k => k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2,
  // โค้งเดียวกับฉากเปิดเว็บ: ออกตัวแรง ค่อย ๆ จอด
  expo: k => k >= 1 ? 1 : 1 - Math.pow(2, -9 * k), spark: k => 1 + 1.45 * Math.pow(k - 1, 3) + .45 * Math.pow(k - 1, 2), dive: k => k * k * (2.2 * k - 1.2) * .3 + k * k * .7,
  cine: k => { k = Math.pow(k, .74); return k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; },
  back: k => 1 + 2.2 * Math.pow(k - 1, 3) + 1.2 * Math.pow(k - 1, 2), lin: k => k
};

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}
const FONT = '"IBM Plex Sans Thai", sans-serif', MONO = '"IBM Plex Mono", monospace';

function create(canvas, on) {
  const quit = new AbortController(), sig = { signal: quit.signal }; let dead = false;
  const coarse = matchMedia('(pointer: coarse)').matches;
  let gl;
  try { gl = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' }); } catch (e) { return null; }
  gl.setPixelRatio(Math.min(devicePixelRatio || 1, coarse ? 1.75 : 2));
  gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFShadowMap; gl.shadowMap.autoUpdate = false;
  gl.toneMapping = T.NoToneMapping;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(32, 1, .1, 260);
  const NIGHT = new T.Color('#050912');
  scene.fog = new T.Fog(NIGHT.clone(), 5, 30);
  // พื้นหลังเดียวกับฉากเปิด: กรมท่าเกือบดำ แสงฟ้าฟุ้งมุมซ้ายบน ม่วงจางมุมขวาล่าง
  const bgU = { a: { value: 1 }, t: { value: 0 }, k: { value: 1 } };
  const bg = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: bgU,
    vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 1., 1.); }',
    fragmentShader: 'varying vec2 u; uniform float a, t, k; float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); } void main(){ float s = max(a, 1.); vec2 p = vec2(u.x * a, u.y) / s; vec2 c = vec2((.1 + .05 * sin(t)) * a, 1.02 + .03 * cos(t * .8)) / s; float g = 1. - smoothstep(0., .74, distance(p, c)); vec2 d = vec2(1.04 * a, -.1) / s; float v = 1. - smoothstep(0., .6, distance(p, d)); vec3 col = vec3(.016, .024, .045) + vec3(.045, .19, .60) * g * g * k + vec3(.13, .09, .34) * v * v * .55; gl_FragColor = vec4(col + (h(gl_FragCoord.xy) - .5) / 160., 1.); }' }));
  bg.frustumCulled = false; bg.renderOrder = -20; scene.add(bg);
  // คลื่นยกบูธ + แสงอุ่นในบูธ + ขอบฟ้า คำนวณบนการ์ดจอทั้งหมด ไม่ต้องขยับทีละชิ้น
  const U = { uWave: { value: 0 }, uOrg: { value: new T.Vector2(CAB.x, 15) }, uRim: { value: 1 } };
  function hook(m, kind) {
    m.defines = Object.assign(m.defines || {}, kind); m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = 'attribute vec3 aB; attribute float aLit; varying float vLit; varying float vY; uniform float uWave; uniform vec2 uOrg;\n' + sh.vertexShader.replace('#include <project_vertex>', `vec4 wp = vec4(transformed, 1.);
#ifdef USE_INSTANCING
wp = instanceMatrix * wp;
#endif
float rs = aB.z > .5 ? clamp((uWave - distance(aB.xy, uOrg)) / 9., 0., 1.) : 1.; rs = 1. - pow(1. - rs, 3.); wp.y *= mix(.012, 1., rs); vY = wp.y; vLit = aLit * step(.5, rs);
vec4 mvPosition = modelViewMatrix * wp; gl_Position = projectionMatrix * mvPosition;`);
      sh.fragmentShader = 'varying float vLit; varying float vY; uniform float uRim;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
#ifdef BODY
diffuseColor.rgb *= mix(.42, 1., smoothstep(0., 1.4, vY));
#endif`).replace('#include <emissivemap_fragment>', `#ifdef BODY
{ float rim = pow(1. - abs(dot(normal, normalize(vViewPosition))), 3.); totalEmissiveRadiance += vec3(.05, .17, .5) * rim * uRim * smoothstep(0., .9, vY);
totalEmissiveRadiance += (vec3(.62, .35, .09) + diffuseColor.rgb * vec3(1., .62, .22)) * vLit * mix(.34, 1., smoothstep(0., 1.5, vY)); }
#endif`).replace('#include <opaque_fragment>', `#ifdef MIR
outgoingLight *= 1. - .8 * smoothstep(0., 1.7, vY);
#endif
#include <opaque_fragment>`);
    }; m.customProgramCacheKey = () => JSON.stringify(kind); return m;
  }
  const sz1 = Math.max(.7, (HALL.x1 - HALL.x0) / 45.2, (HALL.z1 - HALL.z0) / 45);
  const hemi = new T.HemisphereLight('#7FA8E8', '#0B1428', .3), sun = new T.DirectionalLight('#A9C6FF', 0);
  sun.position.set(-24, 30, -14); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -29 * sz1, right: 29 * sz1, top: 26 * sz1, bottom: -26 * sz1, near: 5, far: 90 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .04;
  const work = new T.SpotLight('#EAF0FF', 0, 16, .5, 1, 1.5); work.position.set(CAB.x + 2.6, 4.9, CAB.z + 4.6); work.target.position.set(CAB.x, 1.3, CAB.z); work.castShadow = true; work.shadow.mapSize.set(1024, 1024); work.shadow.bias = -.002; work.shadow.camera.near = 1;
  const glow = new T.PointLight('#5B9BFF', 0, 9, 1.6); scene.add(hemi, sun, sun.target, work, work.target, glow);

  // ---------- กล่องทั้งหมดรวมเป็นชิ้นเดียว (วาดครั้งเดียว) ----------
  const std = hook(new T.MeshPhongMaterial({ color: '#fff', specular: '#27406F', shininess: 34 }), { BODY: 1 }), list = [];
  let cur = -1, day = false; // บูธที่กำลังสร้าง / ชิ้นที่ไม่ต้องย้อมสีกลางคืน
  const NAVY = new T.Color('#1B2A48'), night = c => { C.set(c); const l = C.r * .3 + C.g * .55 + C.b * .15; return '#' + C.lerp(NAVY, .5).multiplyScalar(.5 + l * .75).getHexString(); };
  const M = new T.Matrix4(), Q = new T.Quaternion(), Eu = new T.Euler(), P = new T.Vector3(), S = new T.Vector3(), C = new T.Color();
  const box = (x, y, z, w, h, d, color, ry) => { list.push([x, y, z, w, h, d, day ? color : night(color), ry || 0, cur]); return list.length - 1; };
  const G = EV.grid, px = i => GX(G.x + i * G.dx), pz = j => GZ(G.y + j * G.dy), midX = (HALL.x0 + HALL.x1) / 2, midZ = (HALL.z0 + HALL.z1) / 2, sx = (HALL.x1 - HALL.x0) / 45.2, sz = (HALL.z1 - HALL.z0) / 45, reach = Math.hypot(HALL.x1 - HALL.x0, HALL.z1 - HALL.z0) + 9;
  const floorTex = canvasTex(2048, 2048, (g, w, h) => {
    g.fillStyle = 'rgba(70,110,190,.05)'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(150,185,255,${Math.random() * .035})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 26, 1 + Math.random() * 2); }
    const X = v => (v - HALL.x0) / (HALL.x1 - HALL.x0) * w, Z = v => (v - HALL.z0) / (HALL.z1 - HALL.z0) * h;
    g.strokeStyle = 'rgba(96,150,255,.2)'; g.lineWidth = 1.5;
    if (G) { for (let i = 0; i < G.nx; i++) { g.beginPath(); g.moveTo(X(px(i)), 0); g.lineTo(X(px(i)), h); g.stroke(); } for (let j = 0; j < G.ny; j++) { g.beginPath(); g.moveTo(0, Z(pz(j))); g.lineTo(w, Z(pz(j))); g.stroke(); }
    g.fillStyle = '#6F8FCB'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `600 38px ${MONO}`;
    for (let i = 0; i < G.nx; i++) { const t = pitName(G, i, 0).slice(-1); g.fillText(t, X(px(i)), Z(HALL.z0 + .9)); g.fillText(t, X(px(i)), Z(HALL.z1 - .35)); }
    for (let j = 0; j < G.ny; j++) g.fillText(parseInt(pitName(G, 0, j)), X(HALL.x0 + .7), Z(pz(j))); }
  });
  const floor = new T.Mesh(new T.PlaneGeometry(HALL.x1 - HALL.x0, HALL.z1 - HALL.z0), new T.MeshBasicMaterial({ map: floorTex, transparent: true, depthWrite: false }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(midX, .002, midZ); floor.renderOrder = 1; scene.add(floor);
  // พื้นขัดมัน: แผ่นใสสีเข้มทับเงาสะท้อนของฉากจริง (วาดเพิ่มครั้งเดียว ไม่ใช้กระจกจำลองหนัก ๆ)
  const film = new T.Mesh(new T.PlaneGeometry(260, 260), new T.MeshPhongMaterial({ color: '#0C1630', specular: '#2D55A8', shininess: 26, transparent: true, opacity: .74, depthWrite: false }));
  const fd = { value: new T.Vector2(14, 45) }; film.material.onBeforeCompile = sh => { sh.uniforms.uFd = fd; sh.fragmentShader = 'uniform vec2 uFd;\n' + sh.fragmentShader.replace('#include <fog_fragment>', '#include <fog_fragment>\ngl_FragColor.a *= 1. - smoothstep(uFd.x, uFd.y, vFogDepth);'); };
  film.rotation.x = -Math.PI / 2; film.receiveShadow = true; scene.add(film);
  // ผนังหลังกับผนังขวา (ตู้ 30/T อยู่ผนังขวา)
  box(midX, 1.5, HALL.z0 - .12, HALL.x1 - HALL.x0 + .4, 3.2, .24, '#EEF0F2'); box(HALL.x1 + .12, 1.5, midZ, .24, 3.2, HALL.z1 - HALL.z0, '#E6E9EC');
  box(midX, .55, HALL.z0 + .02, HALL.x1 - HALL.x0, .12, .06, '#1D5FE0'); box(HALL.x1 - .02, .55, midZ, .06, .12, HALL.z1 - HALL.z0, '#1D5FE0');
  [-3.3, 4.7, 12.7].map(v => midZ + v * sz).forEach(z => { box(HALL.x1 - .28, 1.05, z, .4, 1.7, 1.1, '#5B626A'); box(HALL.x1 - .5, 1.35, z, .04, .5, .7, '#D5D8DA'); });
  [-12, 0, 12].map(v => midX + v * sx).forEach(x => { box(x, 1.1, HALL.z0 + .06, 2.6, 2.2, .08, '#C3C9CF'); box(x, 1.1, HALL.z0 + .12, .05, 2.2, .04, '#8D939B'); });

  // หลุมไฟ: ฝาย่อย 4 ช่องต่อหลุม
  if (G) for (let j = 0; j < G.ny; j++) for (let i = 0; i < G.nx; i++) box(px(i), .005, pz(j), .62, .02, .74, '#8D939B');
  EV.dots.forEach(([x, y]) => box(GX(x), .02, GZ(y), .2, .03, .22, '#C9743F'));
  // บูธ
  const CARPET = { A: '#7FA6D8', B: '#86BE98', C: '#D9AE7A', D: '#CF9ABF', E: '#A99AD8', F: '#CDBD6A', G: '#7FC0C8', H: '#D9957F', ST: '#A9B2BC', FZ: '#D2C15C', TV: '#A9B2BC' };
  { const c = Object.values(CARPET), z = [...new Set(BOOTHS.filter(b => !b.com).map(b => b.zone))]; z.forEach((k, i) => CARPET[k] = CARPET[k] || c[i % 8]); }
  BOOTHS.forEach((b, i) => {
    const { x, z, w, d } = b; cur = i; b.i0 = list.length;
    if (b.com) { box(x, .012, z, w, .02, d, '#4E8FA8'); box(x, .04, z - d / 2 + .03, w, .07, .06, '#8FD3E8'); box(x - w / 2 + .03, .04, z, .06, .07, d, '#8FD3E8'); box(x + w / 2 - .03, .04, z, .06, .07, d, '#8FD3E8'); b.fascia = box(x, .07, z + d / 2 - .04, w, .12, .08, '#fff'); b.i1 = list.length; cur = -1; return; }
    box(x, .04, z, w, .06, d, CARPET[b.zone] || '#A9B2BC');
    box(x, BH / 2, z - d / 2 + .025, w, BH, .05, '#fff'); box(x - w / 2 + .02, BH / 2, z - d * .2, .04, BH, d * .58, '#fff'); box(x + w / 2 - .02, BH / 2, z - d * .2, .04, BH, d * .58, '#fff');
    b.fascia = box(x, .09, z + d / 2 - .04, w, .1, .08, '#fff'); b.db = box(x + w / 2 - .14, .18, z - d / 2 + .08, .14, .18, .06, '#5B626A'); b.i1 = list.length; cur = -1;
  });

  // ---------- ตู้เมน ----------
  const cx = CAB.x, cz = CAB.z, cab0 = list.length; day = true;
  box(cx, 1.62, cz - .36, 2.7, 3.1, .7, '#5B626A'); box(cx, .04, cz - .3, 2.9, .1, 1, '#3E444B');
  box(cx, 1.62, cz + .005, 2.46, 2.86, .04, '#93A0B4'); // แผงใน
  box(cx - 1.95, 1.62, cz + .52, .06, 3, 1.3, '#666E77'); box(cx - 1.92, 1.7, cz + .55, .03, 1.1, .8, '#E9ECEE');
  box(cx, 1.95, cz + .07, 1.02, 1.0, .12, '#2A2F35'); box(cx, 1.95, cz + .15, .3, .74, .05, '#15181C');
  [-.33, 0, .33].forEach((d, k) => { box(cx + d, 2.62, cz + .05, .1, .32, .05, '#B87B4B'); box(cx + d, 1.33, cz + .05, .1, .22, .05, '#B87B4B'); });
  [-.74, 0, .74].forEach(d => { box(cx + d, .86, cz + .07, .58, .72, .12, '#2A2F35'); box(cx + d, .93, cz + .145, .16, .3, .03, '#0F1114'); });
  box(cx, 3.32, cz + .1, 1.4, .1, .34, '#3E444B'); // โคมส่องตู้
  [[-1.12, .3], [1.12, .3], [-1.12, 2.94], [1.12, 2.94]].forEach(q => box(cx + q[0], q[1], cz + .04, .07, .07, .03, '#7C858E'));
  [-.74, 0, .74].forEach((d, k) => [-.14, 0, .14].forEach((e, j) => box(cx + d + e, .36, cz + .05, .045, .28, .045, ['#7A4A2B', '#20242A', '#8B939C'][j])));
  box(cx + 1.42, 1.7, cz - .1, .1, .5, .12, '#20242A'); box(cx + .86, 1.85, cz + .05, .5, .82, .06, '#E9ECEE');

  day = false;
  const bgeo = new T.BoxGeometry(1, 1, 1), aB = new Float32Array(list.length * 3), aLit = new Float32Array(list.length);
  list.forEach((a, i) => { if (a[8] >= 0) { const b = BOOTHS[a[8]]; aB.set([b.x, b.z, 1], i * 3); } });
  bgeo.setAttribute('aB', new T.InstancedBufferAttribute(aB, 3)); const litAt = new T.InstancedBufferAttribute(aLit, 1); bgeo.setAttribute('aLit', litAt);
  const im = new T.InstancedMesh(bgeo, std, list.length); im.castShadow = im.receiveShadow = true;
  list.forEach((a, i) => { Eu.set(0, a[7], 0); M.compose(P.set(a[0], a[1], a[2]), Q.setFromEuler(Eu), S.set(a[3], a[4], a[5])); im.setMatrixAt(i, M); im.setColorAt(i, C.set(a[6])); });
  im.frustumCulled = false; scene.add(im);
  const mir = new T.InstancedMesh(bgeo, hook(new T.MeshPhongMaterial({ color: '#fff', specular: '#000' }), { BODY: 1, MIR: 1 }), list.length); mir.instanceMatrix = im.instanceMatrix; mir.instanceColor = im.instanceColor; mir.scale.y = -1; mir.position.y = -.01; mir.frustumCulled = false; scene.add(mir);
  // เส้นขอบเรืองแสงบาง ๆ ของบูธและตู้
  const lines = (segs, at, color, opacity) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(segs), 3)); g.setAttribute('aB', new T.BufferAttribute(new Float32Array(at), 3)); g.setAttribute('aLit', new T.BufferAttribute(new Float32Array(segs.length / 3), 1)); const m = new T.LineSegments(g, hook(new T.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: T.AdditiveBlending }), { LN: 1 })); m.frustumCulled = false; scene.add(m); return m; };
  const eg = [], ea = []; BOOTHS.forEach(b => {
    const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2, zm = b.com ? z1 : b.z + b.d * .09, y = b.com ? .09 : BH + .005;
    [[x0, y, z0, x1, y, z0], [x0, y, z0, x0, y, zm], [x1, y, z0, x1, y, zm], [x0, y, zm, x0, .02, zm], [x1, y, zm, x1, .02, zm], [x0, .075, z1, x1, .075, z1], [x0, .075, z0, x0, .075, z1], [x1, .075, z0, x1, .075, z1]].forEach(q => { eg.push(...q); ea.push(b.x, b.z, 1, b.x, b.z, 1); });
  });
  const boothLines = lines(eg, ea, '#4F8BFF', .3);
  const cg = []; { const bx = (x, y, z, w, h, d) => { const X = [x - w / 2, x + w / 2], Y = [y - h / 2, y + h / 2], Z = z + d / 2; // วาดเป็นเส้นต่อเนื่อง ประกายไฟลากตามได้
      cg.push(X[0], Y[0], Z, X[0], Y[1], Z, X[0], Y[1], Z, X[1], Y[1], Z, X[1], Y[1], Z, X[1], Y[0], Z, X[1], Y[0], Z, X[0], Y[0], Z); };
    bx(cx, 1.62, cz - .36, 2.72, 3.12, .72); cg.push(cx - 1.36, 3.18, cz, cx - 1.36, 3.18, cz - .72, cx - 1.36, 3.18, cz - .72, cx + 1.36, 3.18, cz - .72, cx + 1.36, 3.18, cz - .72, cx + 1.36, 3.18, cz, cx + 1.36, .06, cz, cx + 1.36, .06, cz - .72);
    bx(cx, 1.62, cz, 2.46, 2.86, .06); bx(cx, 1.95, cz + .07, 1.02, 1, .14); [-.74, 0, .74].forEach(d => bx(cx + d, .86, cz + .07, .58, .72, .14)); }
  const cabLines = lines(cg, new Array(cg.length).fill(0), '#7FB2FF', .9), cabN = cg.length / 3;
  const paint = (i, c) => { im.setColorAt(i, C.set(c)); im.instanceColor.needsUpdate = true; };

  // ป้ายชื่อบูธ (ภาพเดียวรวมทุกชื่อ)
  const AC = 16, AR = Math.max(1, Math.ceil(BOOTHS.length / AC));
  const atlas = canvasTex(2048, AR * 64, g => {
    g.font = `700 44px ${MONO}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
    BOOTHS.forEach((b, i) => b.com || g.fillText(b.name, (i % AC + .5) * 128, ((i / AC | 0) + .54) * 64));
  });
  const pos = [], uv = [], idx = [];
  BOOTHS.forEach((b, i) => {
    const w = b.com ? 0 : Math.min(b.w * .5, b.name.length > 4 ? 1 : .8), h = w / 2, y = .085, z = b.z + b.d * .1, o = i * 4, u0 = (i % AC) / AC, u1 = u0 + 1 / AC, v1 = 1 - (i / AC | 0) / AR, v0 = v1 - 1 / AR;
    pos.push(b.x - w, y, z + h, b.x + w, y, z + h, b.x + w, y, z - h, b.x - w, y, z - h); uv.push(u0, v0, u1, v0, u1, v1, u0, v1); idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  });
  const lg = new T.BufferGeometry(); lg.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3)); lg.setAttribute('uv', new T.BufferAttribute(new Float32Array(uv), 2)); lg.setIndex(idx);
  { const q = [], l = []; BOOTHS.forEach(b => { for (let i = 0; i < 4; i++) { q.push(b.x, b.z, 1); l.push(0); } }); lg.setAttribute('aB', new T.BufferAttribute(new Float32Array(q), 3)); lg.setAttribute('aLit', new T.BufferAttribute(new Float32Array(l), 1)); }
  const names = new T.Mesh(lg, hook(new T.MeshBasicMaterial({ map: atlas, color: '#FFFFFF', transparent: true, depthWrite: false }), { NM: 1 })); names.renderOrder = 3; names.frustumCulled = false; scene.add(names);
  if (BOOTHS.some(b => b.com)) { const cs = BOOTHS.filter(b => b.com), tex = canvasTex(1024, cs.length * 128, g => { g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; cs.forEach((b, i) => { let f = 92; do g.font = `600 ${f -= 2}px ${FONT}`; while (g.measureText(b.name).width > 1000); g.fillText(b.name, 512, (i + .52) * 128); }); });
    const ps = [], us = [], ix = [], ab = []; cs.forEach((b, i) => { const w = Math.min(b.w * .46, b.d * 2, b.d > b.w * 2 ? .92 : 9), h = w / 8, o = i * 4, v1 = 1 - i / cs.length, v0 = v1 - 1 / cs.length; ps.push(b.x - w, .06, b.z + h, b.x + w, .06, b.z + h, b.x + w, .06, b.z - h, b.x - w, .06, b.z - h); us.push(0, v0, 1, v0, 1, v1, 0, v1); ix.push(o, o + 1, o + 2, o, o + 2, o + 3); for (let k = 0; k < 4; k++) ab.push(b.x, b.z, 1); });
    const q = new T.BufferGeometry(); q.setAttribute('position', new T.BufferAttribute(new Float32Array(ps), 3)); q.setAttribute('uv', new T.BufferAttribute(new Float32Array(us), 2)); q.setAttribute('aB', new T.BufferAttribute(new Float32Array(ab), 3)); q.setAttribute('aLit', new T.BufferAttribute(new Float32Array(cs.length * 4), 1)); q.setIndex(ix);
    const m = new T.Mesh(q, hook(new T.MeshBasicMaterial({ map: tex, color: '#CFF3FF', transparent: true, depthWrite: false }), { NM: 1 })); m.renderOrder = 3; m.frustumCulled = false; scene.add(m); }

  // ไฟบูธ: หลอดใต้ป้าย + แสงอุ่นบนพื้น
  const glowTex = canvasTex(128, 128, g => { const r = g.createRadialGradient(64, 64, 4, 64, 64, 63); r.addColorStop(0, 'rgba(255,196,60,1)'); r.addColorStop(.5, 'rgba(255,203,84,.72)'); r.addColorStop(1, 'rgba(255,214,130,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); });
  const pools = new T.InstancedMesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: T.AdditiveBlending, opacity: .3 }), Math.max(1, BOOTHS.length));
  const lgeo = new T.BoxGeometry(1, 1, 1); { const q = new Float32Array(BOOTHS.length * 9); BOOTHS.forEach((b, i) => { for (let j = 0; j < 3; j++) q.set([b.x, b.z, 1], (i * 3 + j) * 3); }); lgeo.setAttribute('aB', new T.InstancedBufferAttribute(q, 3)); lgeo.setAttribute('aLit', new T.InstancedBufferAttribute(new Float32Array(BOOTHS.length * 3), 1)); }
  const lamps = new T.InstancedMesh(lgeo, hook(new T.MeshBasicMaterial({ color: '#fff' }), { LM: 1 }), Math.max(1, BOOTHS.length * 3)); if (!BOOTHS.length) pools.count = lamps.count = 0;
  // แสงฟุ้งสองชั้นรอบบูธที่ติดไฟ (แทนการเบลอทั้งจอ)
  const haloTex = canvasTex(128, 128, g => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.22, 'rgba(255,255,255,.42)'); r.addColorStop(.55, 'rgba(255,255,255,.1)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); });
  const sprite = (color, size, op) => { const m = new T.Sprite(new T.SpriteMaterial({ map: haloTex, color, transparent: true, opacity: op, depthWrite: false, blending: T.AdditiveBlending, fog: false })); m.scale.setScalar(size); m.renderOrder = 6; scene.add(m); return m; };
  const halos = {};
  pools.frustumCulled = lamps.frustumCulled = false; scene.add(pools, lamps); pools.renderOrder = 2;
  function lit(b, k) { // k 0..1 ความสว่างของบูธ
    b.lit = k; Q.identity();
    pools.setMatrixAt(b.i, M.compose(P.set(b.x, .08, b.z + .1), Q, S.set(Math.max(.001, (b.w + .9) * k), 1, Math.max(.001, (b.d + 1) * k)))); pools.instanceMatrix.needsUpdate = true;
    for (let j = 0; j < 3; j++) { lamps.setMatrixAt(b.i * 3 + j, M.compose(P.set(b.x + (j - 1) * b.w * .3, b.com ? .09 : BH - .06, b.z - b.d / 2 + .07), Q, S.set(.1, .05, .05))); lamps.setColorAt(b.i * 3 + j, C.set('#3A4B6E').lerp(new T.Color('#FFF1C4'), k)); }
    lamps.instanceMatrix.needsUpdate = true; lamps.instanceColor.needsUpdate = true;
    for (let i = b.i0; i < b.i1; i++) aLit[i] = i === b.fascia ? k * .16 : k; litAt.needsUpdate = true;
    const f = new T.Color(b.status && b.status !== 'done' ? COL[b.status] : '#24385F').multiplyScalar(b.status && b.status !== 'done' ? .55 : 1).lerp(new T.Color('#7A4708'), k); im.setColorAt(b.fascia, f); im.instanceColor.needsUpdate = true;
    if (k > .01 && !halos[b.name]) halos[b.name] = sprite('#FFB43A', Math.min(4.5, 1.6 + b.w), 0); if (halos[b.name]) { halos[b.name].position.set(b.x, .4, b.z); halos[b.name].material.opacity = b.halo = .14 * k; }
  }
  BOOTHS.forEach(b => { b.status = null; lit(b, 0); });

  // ---------- สายไฟ ----------
  const flowTex = canvasTex(64, 8, g => { g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 8); const r = g.createLinearGradient(0, 0, 64, 0); r.addColorStop(0, 'rgba(4,8,20,.72)'); r.addColorStop(.5, 'rgba(4,8,20,.55)'); r.addColorStop(.82, 'rgba(255,255,255,0)'); r.addColorStop(1, 'rgba(4,8,20,.72)'); g.fillStyle = r; g.fillRect(0, 0, 64, 8); });
  flowTex.wrapS = T.RepeatWrapping;
  function route(pts, r = .3) { // เดินสายเลียบทางเดิน เข้ามุมโค้ง
    const c = new T.CurvePath(); let a = pts[0];
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i], n = pts[i + 1]; if (!n) { c.add(new T.LineCurve3(a, p)); break; }
      const k = Math.min(r, p.distanceTo(a) / 2, p.distanceTo(n) / 2), u = p.clone().lerp(a, k / (p.distanceTo(a) || 1)), v = p.clone().lerp(n, k / (p.distanceTo(n) || 1));
      if (u.distanceTo(a) > .01) c.add(new T.LineCurve3(a, u)); c.add(new T.QuadraticBezierCurve3(u, p, v)); a = v;
    } return c;
  }
  const cables = {};
  function cable(b, status) {
    const old = cables[b.name]; if (old) { scene.remove(old.mesh); old.mesh.geometry.dispose(); old.mesh.material.dispose(); if (old.mesh.material.map) old.mesh.material.map.dispose(); }
    delete cables[b.name]; if (!status || b.ptx === null) return;
    const p = pitPos(b), front = p.z > b.z, bx = b.x + b.w / 2 - .14, y = .1, th = .035;
    const pts = [new T.Vector3(p.x, -.05, p.z), new T.Vector3(p.x, y, p.z)];
    if (Math.abs(p.x - bx) > .1) pts.push(new T.Vector3(bx, y, p.z));
    if (front) pts.push(new T.Vector3(bx, y, b.z - b.d / 2 + .1), new T.Vector3(bx, .18, b.z - b.d / 2 + .1)); else pts.push(new T.Vector3(bx, y, b.z - b.d / 2 - .04), new T.Vector3(bx, .18, b.z - b.d / 2 - .04));
    const cv = route(pts), len = cv.getLength(), hot = status !== 'done' && status !== 'wait';
    const map = flowTex.clone(); map.repeat.set(Math.max(1, Math.round(len / 1.1)), 1); map.needsUpdate = true;
    const m = new T.Mesh(new T.TubeGeometry(cv, Math.max(24, Math.round(len * 9)), th, 7), hot || status === 'sel' ? new T.MeshBasicMaterial({ color: COL[status] || '#5B9BFF', map }) : status === 'done' ? new T.MeshBasicMaterial({ color: '#8A5A12' }) : new T.MeshLambertMaterial({ color: '#3D5688' }));
    m.castShadow = true; scene.add(m); cables[b.name] = { mesh: m, hot, cv };
  }
  // สายเมนจากตู้เข้าฮอลล์
  const lane = t => { let best = null; for (let x = Math.max(HALL.x0 + .6, t - 5); x <= Math.min(HALL.x1 - .6, t + 5); x += .1) { let z = HALL.z0 + 1; BOOTHS.forEach(b => { if (Math.abs(b.x - x) < b.w / 2 + .12) z = Math.max(z, b.z + b.d / 2 + .25); }); const s = -z - Math.abs(x - t) * .9; if (!best || s > best.s) best = { s, x, z: Math.min(z, 15.6) }; } return best; };
  const trunks = [-16.7, -3.28, 11.9].map((d, k) => {
    const q = lane(midX + d * sx), cv = route([new T.Vector3(cx + (k - 1) * .4, .3, cz - .7), new T.Vector3(cx + (k - 1) * .4, .09, cz - 1.0), new T.Vector3(cx + (k - 1) * .4, .09, 16.5 - k * .1), new T.Vector3(q.x, .09, 16.5 - k * .1), new T.Vector3(q.x, .09, q.z)], .4);
    const map = flowTex.clone(); map.repeat.set(9, 1); map.needsUpdate = true;
    const m = new T.Mesh(new T.TubeGeometry(cv, 160, .06, 6), new T.MeshLambertMaterial({ color: '#2C4170' })); scene.add(m);
    const g = new T.TubeGeometry(cv, 160, .075, 6), hot = new T.Mesh(g, new T.MeshBasicMaterial({ color: '#8FC2FF', transparent: true, fog: false, blending: T.AdditiveBlending })); hot.visible = false; g.setDrawRange(0, 0); scene.add(hot);
    return { hot, n: g.index.count, cv };
  });

  // ---------- ชิ้นที่ขยับบนตู้ ----------
  const lever = new T.Group(); lever.position.set(cx, 1.95, cz + .17);
  const arm = new T.Mesh(new T.BoxGeometry(.13, .5, .1), new T.MeshLambertMaterial({ color: '#8E979F' })); arm.position.set(0, .25, .1);
  const grip = new T.Mesh(new T.BoxGeometry(.5, .17, .2), new T.MeshLambertMaterial({ color: '#D8431A' })); grip.position.set(0, .5, .12); arm.castShadow = grip.castShadow = true;
  lever.add(arm, grip); lever.rotation.x = Math.PI - .55; scene.add(lever);
  const toggles = [-.74, 0, .74].map(d => { const g = new T.Group(); g.position.set(cx + d, .93, cz + .16); const m = new T.Mesh(new T.BoxGeometry(.14, .16, .12), new T.MeshLambertMaterial({ color: '#E9ECEF' })); m.position.set(0, .08, .03); g.add(m); g.rotation.x = Math.PI - .5; scene.add(g); return g; });
  const leds = [-.74, 0, .74].map(d => { const m = new T.Mesh(new T.CircleGeometry(.035, 16), new T.MeshBasicMaterial({ color: '#4A515A' })); m.position.set(cx + d, 1.16, cz + .14); scene.add(m); return m; });
  const PHASE = ['#E5484D', '#F2B705', '#3B82F6'], pilots = [-.36, 0, .36].map((d, k) => { // หลอดไฟโชว์เฟส แดง เหลือง น้ำเงิน
    const m = new T.Mesh(new T.SphereGeometry(.075, 18, 12), new T.MeshBasicMaterial({ color: new T.Color(PHASE[k]).multiplyScalar(.28) })); m.position.set(cx + d * .72 - .82, 2.86, cz + .07); scene.add(m); return m;
  });
  const plate = (w, h, x, y, z, draw) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshLambertMaterial({ map: canvasTex(Math.round(w * 260), Math.round(h * 260), draw), transparent: true })); m.position.set(x, y, z); scene.add(m); return m; };
  plate(.62, .62, cx + .78, 2.72, cz + .035, (g, w) => { g.fillStyle = '#22272C'; g.fillRect(0, 0, w, w); g.fillStyle = '#F7F8F8'; g.fillRect(8, 8, w - 16, w - 16); g.strokeStyle = '#1C1F23'; g.lineWidth = 3; for (let i = 0; i <= 10; i++) { const a = Math.PI * (1.25 - i * .15 + .0); g.beginPath(); g.moveTo(w / 2 + Math.cos(a) * 60, w * .62 - Math.sin(a) * 60); g.lineTo(w / 2 + Math.cos(a) * (i % 5 ? 52 : 46), w * .62 - Math.sin(a) * (i % 5 ? 52 : 46)); g.stroke(); } g.fillStyle = '#1C1F23'; g.font = `600 24px ${MONO}`; g.textAlign = 'center'; g.fillText('A', w / 2, w * .9); });
  const needle = new T.Group(); needle.position.set(cx + .78, 2.65, cz + .05); const nm = new T.Mesh(new T.BoxGeometry(.012, .2, .01), new T.MeshBasicMaterial({ color: '#D8431A' })); nm.position.y = .1; needle.add(nm); needle.rotation.z = 1.05; scene.add(needle);
  plate(.8, .2, cx - .82, 2.66, cz + .035, (g, w, h) => { g.fillStyle = '#1C1F23'; g.font = `600 24px ${MONO}`; g.textAlign = 'center'; g.textBaseline = 'middle';['R', 'S', 'T'].forEach((s, i) => g.fillText(s, w / 2 + (i - 1) * .26 * 260, h / 2)); });
  plate(1.02, .15, cx, 2.38, cz + .14, (g, w, h) => { g.fillStyle = '#F2C230'; g.fillRect(0, 0, w, h); g.fillStyle = '#1C1F23'; g.font = `700 25px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('เมนฮอลล์ 380V', w / 2, h / 2 + 2); });
  [['Counter'], ['Electrical'], ['ผู้เยี่ยมชม']].forEach(([s], i) => plate(.6, .15, cx + (i - 1) * .74, .58, cz + .14, (g, w, h) => { g.fillStyle = '#F7F8F8'; g.fillRect(0, 0, w, h); g.fillStyle = '#1C1F23'; g.font = `600 24px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, w / 2, h / 2 + 2); }));
  plate(.46, .76, cx + .86, 1.85, cz + .085, (g, w, h) => { // ป้ายเตือน + ช่องวงจร
    g.fillStyle = '#F2C230'; g.beginPath(); g.moveTo(w / 2, 8); g.lineTo(w - 14, 84); g.lineTo(14, 84); g.closePath(); g.fill(); g.fillStyle = '#1C1F23'; g.beginPath(); g.moveTo(w / 2 + 5, 28); g.lineTo(w / 2 - 12, 56); g.lineTo(w / 2, 56); g.lineTo(w / 2 - 5, 76); g.lineTo(w / 2 + 13, 48); g.lineTo(w / 2 + 1, 48); g.closePath(); g.fill();
    g.font = `600 17px ${FONT}`; g.textAlign = 'center'; g.fillText('อันตราย', w / 2, 108); g.textAlign = 'left'; g.font = `600 15px ${MONO}`;['60/T', '30/T', '30/s', '15/s'].forEach((t, i) => { g.fillText(t, 12, 136 + i * 18); g.fillRect(64, 131 + i * 18, 42 - i * 6, 2); }); });
  plate(.2, .13, cx - .38, 2.2, cz + .14, (g, w, h) => { g.fillStyle = '#E9ECEF'; g.font = `700 24px ${MONO}`; g.textAlign = 'center'; g.fillText('ON', w / 2, h * .8); });
  plate(.2, .13, cx - .38, 1.62, cz + .14, (g, w, h) => { g.fillStyle = '#AEB5BC'; g.font = `700 24px ${MONO}`; g.textAlign = 'center'; g.fillText('OFF', w / 2, h * .8); });
  const exit = new T.Mesh(new T.PlaneGeometry(2.2, .75), new T.MeshBasicMaterial({ fog: false, transparent: true, map: canvasTex(352, 120, (g, w, h) => { g.fillStyle = '#0E9F6E'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = `600 54px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ทางออก', w / 2, h / 2 + 4); }) })); exit.position.set(midX, 2.55, HALL.z0 + .2); scene.add(exit);

  // โคมฮอลล์: ติดทีละแถวตอนสับเมน แล้วจางหายเมื่อกล้องลอยพ้น
  const rowsOn = [0, 0, 0, 0, 0, 0], high = rowsOn.map((_, r) => { const m = new T.InstancedMesh(new T.BoxGeometry(2.6, .12, .5), new T.MeshBasicMaterial({ color: '#131C30', transparent: true, fog: false }), 7); for (let i = 0; i < 7; i++) m.setMatrixAt(i, M.makeTranslation(midX + (i - 3) * 5.4 * sx, 7.4, FRONT - 3.8 - r * 7.6 * sz)); scene.add(m); return m; });

  // ช่าง: หมวก เสื้อสะท้อนแสง ยืนที่บูธที่กำลังทำ
  const men = [];
  function man(color) {
    const g = new T.Group(), L = c => new T.MeshLambertMaterial({ color: c });
    const body = new T.Mesh(new T.CapsuleGeometry(.13, .3, 3, 10), L(color)), head = new T.Mesh(new T.SphereGeometry(.105, 14, 10), L('#E3B08C')), hat = new T.Mesh(new T.SphereGeometry(.13, 14, 8, 0, 7, 0, 1.6), L('#F2C230')), legs = new T.Mesh(new T.BoxGeometry(.2, .32, .13), L('#2F3B4C'));
    legs.position.y = .16; body.position.y = .5; head.position.y = .82; hat.position.y = .85; g.add(legs, body, head, hat); g.children.forEach(m => m.castShadow = true); g.scale.setScalar(.72); scene.add(g); return g;
  }

  // หมุดเหนือบูธที่มีงานค้าง + วงที่พื้น + ฝาหลุมที่เปิด
  const edgeTex = canvasTex(128, 128, g => { g.strokeStyle = '#fff'; g.lineWidth = 15; g.lineJoin = 'round'; g.strokeRect(9, 9, 110, 110); });
  const thinTex = canvasTex(512, 512, g => { g.strokeStyle = '#fff'; g.lineWidth = 9; g.lineJoin = 'round'; g.strokeRect(12, 12, 488, 488); }), pins = {};
  function pin(b, status) {
    let p = pins[b.name]; if (!status || status === 'done') { if (p) { scene.remove(p); delete pins[b.name]; } return; }
    if (!p) {
      p = new T.Group(); const pole = new T.Mesh(new T.CylinderGeometry(.02, .02, 1, 8), new T.MeshBasicMaterial()), ring = new T.Mesh(new T.PlaneGeometry(b.w + .3, b.d + .3).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ transparent: true, depthWrite: false, map: b.com ? thinTex : edgeTex, blending: T.AdditiveBlending }));
      ring.renderOrder = 4; pole.position.y = BH + .5; ring.position.y = .1; p.add(pole, ring); p.position.set(b.x, 0, b.z); scene.add(p); pins[b.name] = p;
    }
    p.children.forEach(m => m.material.color.set(COL[status])); p.status = status;
  }
  // กระดาษแบบบนบูธที่มีแบบติดตั้งหรือแบบหลุมไฟ: แผ่นเล็กเอียงรับกล้อง อยู่หลังป้ายชื่อ ไม่บังหมุดงาน
  const PAPER = { w: 128, h: 164 }, paperTex = canvasTex(PAPER.w, PAPER.h, g => {
    g.fillStyle = '#F4F8FF'; g.beginPath(); g.moveTo(8, 6); g.lineTo(88, 6); g.lineTo(120, 38); g.lineTo(120, 158); g.lineTo(8, 158); g.closePath(); g.fill(); g.fillStyle = '#9DBDF6'; g.beginPath(); g.moveTo(88, 6); g.lineTo(88, 38); g.lineTo(120, 38); g.closePath(); g.fill();
    g.strokeStyle = '#1D5FE0'; g.lineWidth = 9; g.lineJoin = 'round'; g.strokeRect(28, 62, 72, 74); g.beginPath(); g.moveTo(64, 62); g.lineTo(64, 100); g.moveTo(28, 100); g.lineTo(100, 100); g.stroke();
  });
  const pageo = new T.PlaneGeometry(1, PAPER.h / PAPER.w), paperAt = new T.InstancedBufferAttribute(new Float32Array(Math.max(1, BOOTHS.length) * 3), 3); pageo.setAttribute('aB', paperAt); pageo.setAttribute('aLit', new T.InstancedBufferAttribute(new Float32Array(Math.max(1, BOOTHS.length)), 1));
  const papers = new T.InstancedMesh(pageo, hook(new T.MeshBasicMaterial({ map: paperTex, transparent: true, alphaTest: .4 }), { NM: 1 }), Math.max(1, BOOTHS.length)); papers.count = 0; papers.frustumCulled = false; papers.renderOrder = 4; scene.add(papers);
  function marks(names) {
    let k = 0; Eu.set(-.95, 0, 0); Q.setFromEuler(Eu);
    names.forEach(n => { const b = byName[n]; if (!b || k >= BOOTHS.length) return; const w = Math.min(.86, b.w * .34, b.d * .34), h = w * PAPER.h / PAPER.w; paperAt.setXYZ(k, b.x, b.z, 1);
      papers.setMatrixAt(k++, M.compose(P.set(b.x + b.w / 2 - w * .75, (b.com ? .1 : BH) + h * .42, b.z - b.d / 2 + h * .62), Q, S.set(w, w, w))); });
    papers.count = k; papers.instanceMatrix.needsUpdate = paperAt.needsUpdate = true; dirty = true; wake(600);
  }
  const lid = new T.Group(); { const m = new T.Mesh(new T.BoxGeometry(.54, .03, .64), new T.MeshLambertMaterial({ color: '#2F6BFF', emissive: '#1D4ED8', emissiveIntensity: .8 })); m.position.set(0, .02, .32); lid.add(m); const h = new T.Mesh(new T.PlaneGeometry(.5, .6).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#14181D' })); h.material.color.set('#02040A'); lid.hole = h; scene.add(h); h.visible = false; } lid.visible = false; scene.add(lid);
  const selRing = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#7FB2FF', transparent: true, opacity: .95, depthWrite: false, map: canvasTex(128, 128, g => { g.strokeStyle = '#fff'; g.lineWidth = 9; g.strokeRect(6, 6, 116, 116); }) })); selRing.position.y = .075; selRing.visible = false; scene.add(selRing);

  // แท่งสรุป
  let barU = 1.7; const bars = {}, barG = new T.Group(); barG.visible = false; scene.add(barG);
  [...new Set(BOOTHS.map(b => b.zone))].forEach(z => { const l = BOOTHS.filter(b => b.zone === z), x = l.reduce((s, b) => s + b.x, 0) / l.length, zz = l.reduce((s, b) => s + b.z, 0) / l.length;
    const mk = (c, o, e) => { const m = new T.Mesh(new T.BoxGeometry(1.9, 1, 1.9), new T.MeshPhongMaterial({ color: c, emissive: c, emissiveIntensity: e, specular: '#fff', shininess: 80, transparent: true, opacity: o, depthWrite: false })); m.renderOrder = 5; const l = new T.LineSegments(new T.EdgesGeometry(m.geometry), new T.LineBasicMaterial({ color: c, transparent: true, opacity: .9, blending: T.AdditiveBlending, fog: false })); l.renderOrder = 6; m.add(l); barG.add(m); return m; };
    bars[z] = { done: mk('#FBBF24', .8, .62), open: mk('#5B8DEF', .2, .5), x, z: zz, d: 0, o: 0 };
  });

  // ---------- กล้อง ----------
  const view = { yaw: -.24, pitch: .1, dist: 6.2, x: cx, y: 1.5, z: cz, fov: 34, ox: 0, oy: 0 };
  let W = 1, H = 1, inset = { l: 0, r: 0, t: 0, b: 0 }, mode = 'login', sel = null, tweens = [], dirty = true, awake = 0, raf = 0, last = 0, tick = 0, paused = false;
  function place(v, c = cam) {
    const cp = Math.cos(v.pitch); c.fov = v.fov; c.aspect = W / H;
    c.position.set(v.x + Math.sin(v.yaw) * cp * v.dist, v.y + Math.sin(v.pitch) * v.dist, v.z + Math.cos(v.yaw) * cp * v.dist); c.lookAt(v.x, v.y, v.z);
    if (v.ox || v.oy) c.setViewOffset(W, H, v.ox, v.oy, W, H); else c.clearViewOffset(); c.updateProjectionMatrix(); c.updateMatrixWorld();
  }
  const rect = () => ({ w: Math.max(80, W - inset.l - inset.r), h: Math.max(80, H - inset.t - inset.b), x: inset.l + (W - inset.l - inset.r) / 2, y: inset.t + (H - inset.t - inset.b) / 2 });
  const tmpCam = new T.PerspectiveCamera();
  function frame(pts, yaw, pitch, fov, pad) { // หาระยะกล้องที่เห็นครบในช่องว่างระหว่างแผง
    const r = rect(), c = new T.Vector3(); pts.forEach(p => c.add(p)); c.multiplyScalar(1 / pts.length);
    const v = { yaw, pitch, fov, x: c.x, y: c.y, z: c.z, ox: 0, oy: 0, dist: 40 }; let lo = 2, hi = 200, mx = 0, my = 0;
    for (let k = 0; k < 22; k++) {
      v.dist = (lo + hi) / 2; place(v, tmpCam); let a = 9, b = -9, d = 9, e = -9, bad = false;
      pts.forEach(p => { const q = p.clone().project(tmpCam); if (q.z > 1) bad = true; a = Math.min(a, q.x); b = Math.max(b, q.x); d = Math.min(d, q.y); e = Math.max(e, q.y); });
      mx = (a + b) / 2 * W / 2; my = -(d + e) / 2 * H / 2; if (bad || (b - a) / 2 * W > r.w * pad || (e - d) / 2 * H > r.h * pad) lo = v.dist; else hi = v.dist;
    }
    v.ox = W / 2 - r.x + mx; v.oy = H / 2 - r.y + my; return v;
  }
  const boxPts = (x0, x1, y0, y1, z0, z1) => { const o = []; for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) o.push(new T.Vector3(x, y, z)); return o; };
  let near = null, selTex = null;
  function home() {
    const tall = rect().w < 520;
    if (mode === 'login') return frame(boxPts(cx - (tall ? 1.5 : 2), cx + 1.5, .1, 3.45, cz, cz + .3), -.3, .07, 32, tall ? .94 : .82);
    if (sel) { const b = byName[sel], p = b.ptx === null ? null : pitPos(b); return frame([...boxPts(b.x - b.w / 2 - 1.1, b.x + b.w / 2 + 1.1, 0, 1.7, b.z - b.d / 2 - .8, b.z + b.d / 2 + .9), ...(p ? [p, p.clone().setY(.6)] : [])], -.3, 1.0, 30, .84); }
    if (near && mode === 'hall') return frame(boxPts(near.x - 2.6, near.x + 2.6, 0, .4, near.z - 2.4, near.z + 2.4), -.2, 1.1, 30, .96);
    if (mode === 'sum') return frame(boxPts(HALL.x0 + 1.4, HALL.x1 - 1.8, 0, 5, HALL.z0 + 2.2, HALL.z1 - 2.8), -.42, .74, 30, tall ? 1.02 : 1.02);
    return frame(boxPts(HALL.x0 + 1.9, HALL.x1 - 1.8, 0, 1, HALL.z0 + 1.2, HALL.z1 - 1.3), tall ? -.1 : -.2, tall ? 1.12 : 1.02, 30, tall ? 1.08 : 1.06);
  }
  function tween(ms, fn, ease = E.out, delay = 0) { return new Promise(res => { if (REDUCE.matches || ms === 0) { fn(1); dirty = true; wake(); return res(); } tweens.push({ t0: performance.now() + delay, ms, fn, ease, res }); wake(); }); }
  let flyId = 0;
  function fly(ms = 620, ease = E.out, delay = 0, to = home()) {
    const id = ++flyId, a = { ...view }, l0 = Math.log(a.dist), l1 = Math.log(to.dist);
    return tween(ms, k => { if (id !== flyId) return; for (const p of ['yaw', 'pitch', 'x', 'y', 'z', 'fov', 'ox', 'oy']) view[p] = lerp(a[p], to[p], k); view.dist = Math.exp(lerp(l0, l1, k)); }, ease, delay);
  }
  // ---------- แสง ----------
  let power = 0, cabOn = 0;
  function setPower(k) {
    power = k; hemi.intensity = lerp(.2, 1.15, k); sun.intensity = lerp(0, 1.5, k); work.intensity = lerp(25 * cabOn, 0, k); bgU.k.value = lerp(.72, .8, k); fd.value.set(lerp(14, 55, k), lerp(45, 120, k)); scene.fog.color.set('#071130').lerp(NIGHT, k); exit.material.opacity = Math.max(0, k * 2 - 1); for (const n in halos) halos[n].material.opacity = (byName[n].halo || 0) * Math.max(0, k * 2 - 1); boothLines.material.opacity = lerp(.13, .3, k);
  }
  setPower(0);

  // ---------- ประกายไฟ: ดวงเดียวกับฉากเปิด พาสายตาไปทุกที่ ----------
  const SP = { pos: new T.Vector3(cx + 3, 4, cz + 3), vis: 0, id: 0, off: [0, 0], offT: [0, 0], px: coarse ? 17 : 20, pop: 1, trail: [], sub: [], tl: 0 };
  const star = (() => {
    const p = [], c = [], A = new T.Color('#7FB2FF'), B = new T.Color('#1F5BFF'), D = new T.Color('#22D3EE'), W0 = new T.Color('#CFE4FF'), o = [];
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, r = .16 + .84 * Math.pow(Math.abs(Math.cos(2 * a)), 3.2); o.push([Math.cos(a) * r, Math.sin(a) * r]); }
    for (let i = 0; i < 16; i++) { const u = o[i], v = o[(i + 1) % 16]; [1, -1].forEach(z => { p.push(0, 0, .3 * z, u[0], u[1], 0, v[0], v[1], 0); const f = (i % 2 ? .72 : 1.12) * (z > 0 ? 1 : .8), t = i / 16; const e = A.clone().lerp(t < .5 ? B : D, .3 + .55 * Math.abs(Math.sin(t * Math.PI * 2))).multiplyScalar(f); c.push(W0.r, W0.g, W0.b, e.r, e.g, e.b, e.r, e.g, e.b); }); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(p), 3)); g.setAttribute('color', new T.BufferAttribute(new Float32Array(c), 3));
    const m = new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, fog: false, transparent: true, depthTest: false })); m.renderOrder = 12; m.frustumCulled = false; scene.add(m); return m;
  })();
  const hCore = sprite('#5B9BFF', 1, 0), hWide = sprite('#2F6BFF', 1, 0); [hCore, hWide].forEach(m => { m.material.depthTest = false; m.renderOrder = 11; });
  const ring = new T.Mesh(new T.RingGeometry(.9, 1, 48), new T.MeshBasicMaterial({ color: '#9CC4FF', transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false, blending: T.AdditiveBlending, side: T.DoubleSide })); ring.renderOrder = 11; ring.visible = false; scene.add(ring);
  const TN = 26, tg = new T.BufferGeometry(), tp = new Float32Array(TN * 6), tc = new Float32Array(TN * 6); tg.setAttribute('position', new T.BufferAttribute(tp, 3)); tg.setAttribute('color', new T.BufferAttribute(tc, 3)); { const ix = []; for (let i = 0; i < TN - 1; i++) { const o = i * 2; ix.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); } tg.setIndex(ix); }
  const tail = new T.Mesh(tg, new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, fog: false, blending: T.AdditiveBlending, side: T.DoubleSide })); tail.renderOrder = 10; tail.frustumCulled = false; scene.add(tail);
  const bits = Array.from({ length: 6 }, () => { const m = sprite('#FFD98A', .1, 0); m.renderOrder = 9; return m; });
  const v1 = new T.Vector3(), v2 = new T.Vector3(), v3 = new T.Vector3(), qz = new T.Quaternion(), perPx = p => 2 * Math.tan(cam.fov * Math.PI / 360) * Math.max(.5, v1.copy(p).sub(cam.position).dot(cam.getWorldDirection(v2))) / H;
  function drawSpark(now) {
    const calm = Math.max(0, Math.min(1, (awake - now) / 900)), u = perPx(SP.pos), k = SP.px * u * SP.vis * SP.pop; for (const i of [0, 1]) SP.off[i] += (SP.offT[i] - SP.off[i]) * .16;
    v3.copy(SP.pos).addScaledVector(v1.set(1, 0, 0).applyQuaternion(cam.quaternion), SP.off[0] * u).addScaledVector(v1.set(0, 1, 0).applyQuaternion(cam.quaternion), (SP.off[1] + Math.sin(now * .00224) * 4 * calm) * u);
    star.visible = SP.vis > .01; star.position.copy(v3); star.scale.setScalar(Math.max(.0001, k)); star.quaternion.copy(cam.quaternion).multiply(qz.setFromEuler(Eu.set(Math.sin(now * .0011) * .35, Math.sin(now * .0017) * .7, now * .0003)));
    const br = .29 + .07 * Math.sin(now * .00224); hCore.position.copy(v3); hWide.position.copy(v3); hCore.scale.setScalar(Math.max(.0001, k * 3.4)); hWide.scale.setScalar(Math.max(.0001, k * 11)); hCore.material.opacity = .5 * SP.vis; hWide.material.opacity = br * 1.5 * SP.vis;
    glow.position.copy(v3); glow.position.z += mode === 'login' ? .35 : 0; glow.intensity = SP.vis * (mode === 'login' ? 4.2 : lerp(5.5, sel && byName[sel].lit > .5 ? 9 : 26, power)); glow.distance = lerp(6, 13, power);
    { const m = SP.sub.length, t0 = SP.tl || now; SP.sub.forEach((p, i) => SP.trail.unshift({ p: p.addScaledVector(v1.copy(v3).sub(SP.pos), 1), t: t0 + (now - t0) * (i + 1) / (m + 1) })); SP.sub = []; SP.tl = now; }
    SP.trail.unshift({ p: v3.clone(), t: now }); { let L = 0; const cap = (coarse ? 105 : 150) * u; for (let i = 1; i < SP.trail.length; i++) { L += SP.trail[i].p.distanceTo(SP.trail[i - 1].p); if (L > cap) { SP.trail.length = i + 1; break; } } } while (SP.trail.length > 90 || (SP.trail.length > 2 && now - SP.trail[SP.trail.length - 1].t > 210)) SP.trail.pop();
    const n = SP.trail.length; for (let i = 0; i < TN; i++) { const f = i / (TN - 1) * (n - 1), a = SP.trail[Math.floor(f)], b = SP.trail[Math.min(n - 1, Math.floor(f) + 1)]; v1.lerpVectors(a.p, b.p, f % 1);
      const d = SP.trail[Math.min(n - 1, Math.floor(f) + 1)].p; v2.copy(SP.trail[Math.max(0, Math.floor(f) - 1)].p).sub(d).cross(v3.copy(cam.position).sub(v1)); const L = v2.length(); if (L > 1e-7) v2.multiplyScalar(1 / L); else v2.set(0, 0, 0);
      const e = Math.pow(1 - i / (TN - 1), 1.6), w = k * .34 * e, o = i * 6; tp.set([v1.x + v2.x * w, v1.y + v2.y * w, v1.z + v2.z * w, v1.x - v2.x * w, v1.y - v2.y * w, v1.z - v2.z * w], o); const q = e * SP.vis; tc.set([.35 * q, .66 * q, q, .35 * q, .66 * q, q], o); }
    tg.attributes.position.needsUpdate = tg.attributes.color.needsUpdate = true; if (ring.visible) ring.quaternion.copy(cam.quaternion);
  }
  function sparkTo(dst, ms = 380, o = {}) { // บินโค้ง ออกเร็ว จอดนุ่ม
    const id = ++SP.id; let a, c1, c2, d, kp = 0; SP.vis = Math.max(SP.vis, .001);
    return tween(ms, k => { if (id !== SP.id) return; if (!a) { a = SP.pos.clone(); d = typeof dst === 'function' ? dst() : dst; const h = a.distanceTo(d) * (o.arc == null ? .2 : o.arc); c1 = a.clone().lerp(d, .3); c1.y += h; c2 = a.clone().lerp(d, .8); c2.y += h; }
      const at = (k, o) => { const q = 1 - k; return o.set(0, 0, 0).addScaledVector(a, q * q * q).addScaledVector(c1, 3 * q * q * k).addScaledVector(c2, 3 * q * k * k).addScaledVector(d, k * k * k); }; for (let i = 1; i < 6; i++) SP.sub.push(at(lerp(kp, k, i / 6), new T.Vector3())); kp = k; at(k, SP.pos); if (SP.vis < 1) SP.vis = Math.min(1, SP.vis + .12); if (k === 1) SP.vis = 1; }, o.ease || E.spark, o.delay || 0).then(() => id === SP.id);
  }
  function sparkAlong(cv, ms, delay, ease = E.inOut) { const id = ++SP.id; let kp = 0; const at = k => cv.getPointAt(Math.max(0, Math.min(1, k))); return tween(ms, k => { if (id !== SP.id) return; for (let i = 1; i < 6; i++) SP.sub.push(at(lerp(kp, k, i / 6)).clone()); kp = k; SP.pos.copy(at(k)); }, ease, delay).then(() => id === SP.id); }
  function ping(p = SP.pos, r = 30, color = '#9CC4FF') { if (REDUCE.matches) return; const c = p.clone(); ring.material.color.set(color); ring.visible = true; tween(420, k => { ring.position.copy(c); ring.scale.setScalar(perPx(c) * r * lerp(.4, 1.8, k)); ring.material.opacity = .75 * (1 - k); if (k === 1) ring.visible = false; }, E.out); tween(320, k => SP.pop = 1 + .35 * (1 - k), E.out); }
  function burst(p) { if (REDUCE.matches) return; bits.forEach((m, i) => { const a = i / 6 * 6.283 + .4, r = .9 + (i % 3) * .3; tween(300, k => { m.position.set(p.x + Math.cos(a) * r * k, p.y + (.6 + (i % 2) * .4) * k - k * k * .5, p.z + Math.sin(a) * r * k); m.scale.setScalar(.34 * (1 - k * .6)); m.material.opacity = k === 1 ? 0 : 1 - k; }, E.out); }); }
  const lamp = i => new T.Vector3(cx + (i - 1) * .74 + .2, 1.17, cz + .36);
  function perch() { // จุดที่ประกายไฟพัก: ข้างเบรกเกอร์กลุ่มงาน / เหนือบูธที่เลือก / เหนืองานที่ด่วนที่สุด
    if (mode === 'login') { SP.offT = [0, 0]; return lamp(group); }
    if (mode === 'sum') { const b = Object.values(bars).sort((p, q) => q.d - p.d)[0] || { x: 0, z: 0, d: 0, o: 0 }; SP.offT = [0, 62]; return new T.Vector3(b.x, (b.d + b.o) * 1.7 + .6, b.z); }
    const n = sel || (on.urgent && on.urgent()), b = byName[n]; SP.offT = b ? [0, 44] : [0, 0]; return b ? new T.Vector3(b.x, b.status && b.status !== 'done' ? 1.6 : .8, b.z) : new T.Vector3(cx, 1.2, 15);
  }
  const unproject = (x, y, dist) => { v1.set(x / W * 2 - 1, 1 - y / H * 2, .5).unproject(cam).sub(cam.position).normalize(); return cam.position.clone().addScaledVector(v1, dist); };

  let group = 0;
  function setGroup(i, quiet) {
    group = i; const led = () => leds.forEach((m, k) => m.material.color.set(k === i ? '#8FC2FF' : '#2A3550'));
    toggles.forEach((g, k) => { const a = g.rotation.x, b = k === i ? .5 : Math.PI - .5; tween(180, q => g.rotation.x = lerp(a, b, q), E.back, quiet ? 0 : 140); });
    if (quiet || mode !== 'login' || !cabOn) return led(); wake(6000); setTimeout(led, 200); sparkTo(perch(), 280, { arc: .35 }).then(ok => ok && ping(SP.pos, 24));
  }
  function powerOn(fast) { // ประกายไฟพุ่งเข้าคันโยก → ไฟวิ่งตามสาย → บูธยกตัวเป็นคลื่น → กล้องบินขึ้น ไม่ตัดภาพ
    mode = 'hall'; flyId++; cabOn = 1;
    if (fast || REDUCE.matches) { lever.rotation.x = .55; tw_final(); SP.vis = 1; if (REDUCE.matches) SP.pos.copy(perch()); else sparkTo(perch, 420); return fly(fast && !REDUCE.matches ? 350 : 0, E.expo); }
    const grip3 = new T.Vector3(cx + .1, 1.5, cz + .55); wake(9000); SP.offT = [0, 0];
    sparkTo(grip3, 220, { ease: E.inOut, arc: .1 }).then(() => { ping(SP.pos, 60); sparkAlong(trunks[1].cv, 700, 90).then(ok => { if (ok) sparkTo(perch, 760, { arc: .28, ease: E.cine }).then(o => o && ping()); }); });
    tween(230, k => { lever.rotation.x = lerp(Math.PI - .55, .55, k); }, E.back, 200);
    pilots.forEach((m, k) => tween(90, q => m.material.color.set(PHASE[k]).multiplyScalar(lerp(.28, 1.15, q)), E.lin, 330 + k * 50));
    tween(620, k => needle.rotation.z = lerp(1.05, -.45, k), E.back, 360);
    trunks.forEach((t, i) => { t.hot.visible = true; t.hot.material.opacity = 1; tween(700, k => t.hot.geometry.setDrawRange(0, Math.round(t.n * k / 18) * 18), E.inOut, 310 + i * 40); tween(700, k => t.hot.material.opacity = 1 - .72 * k, E.lin, 1300); });
    high.forEach((m, r) => tween(80, k => m.material.color.set('#131C30').lerp(new T.Color('#D6E6FF'), k), E.lin, 440 + r * 95));
    tween(1150, k => U.uWave.value = k * reach, E.lin, 470); tween(1000, setPower, E.inOut, 460);
    return fly(1560, E.cine, 430).then(tw_final);
  }
  function tw_final() { if (mode === 'login') return; U.uWave.value = 999; setPower(1); cabLines.geometry.setDrawRange(0, cabN); cabLines.material.opacity = .2; pilots.forEach((m, k) => m.material.color.set(PHASE[k])); needle.rotation.z = -.45; trunks.forEach(t => { t.hot.visible = true; t.hot.geometry.setDrawRange(0, t.n); t.hot.material.opacity = .28; }); high.forEach(m => m.visible = false); gl.shadowMap.needsUpdate = true; dirty = true; wake(); }

  function focusMarks() {
    Object.keys(cables).filter(n => cables[n].tmp).forEach(n => { cable(byName[n], null); const b = byName[n]; if (b.status) cable(b, b.status); });
    selRing.visible = !!sel && !(byName[sel].status && byName[sel].status !== 'done'); lid.visible = lid.hole.visible = !!sel; if (!sel) return;
    const b = byName[sel], p = pitPos(b); selRing.position.x = b.x; selRing.position.z = b.z; selRing.scale.set(b.w + .26, 1, b.d + .26); selTex = selTex || selRing.material.map; selRing.material.map = b.com ? thinTex : selTex; lid.position.set(p.x, .03, p.z - .32); lid.hole.position.set(p.x, .045, p.z);
    tween(260, k => lid.rotation.x = -1.9 * k, E.back, 140);
    if (b.ptx === null) lid.visible = lid.hole.visible = false; else if (!cables[sel] || !cables[sel].hot) { cable(b, 'sel'); cables[sel].tmp = cables[sel].hot = true; }
    gl.shadowMap.needsUpdate = true;
  }

  // ---------- วงวาด ----------
  let par = [0, 0], parT = [0, 0], vel = [0, 0], slow = 0, fast0 = 0;
  function wake(ms) { awake = Math.max(awake, performance.now() + (ms || 0)); if (!raf && !paused && !dead) { raf = requestAnimationFrame(loop); } }
  function loop(now) {
    raf = 0; if (paused || dead) return; const dt = Math.min(60, now - last); last = now;
    const run = tweens; tweens = []; let moving = false;
    run.forEach(t => { const k = (now - t.t0) / t.ms; if (k < 0) { tweens.push(t); return; } moving = true; if (k >= 1) { t.fn(1); t.res(); } else { t.fn(t.ease(k)); tweens.push(t); } });
    const live = now < awake && !REDUCE.matches; tick += dt;
    if (!ptr.size && Math.abs(vel[0]) + Math.abs(vel[1]) > .0004) { view.yaw += vel[0]; view.pitch += vel[1]; vel = [vel[0] * .92, vel[1] * .9]; clampView(); moving = true; } // ปล่อยนิ้วแล้วไหลต่อนิดหนึ่ง
    if (Math.abs(parT[0] - par[0]) + Math.abs(parT[1] - par[1]) > .0006) { par[0] += (parT[0] - par[0]) * .07; par[1] += (parT[1] - par[1]) * .07; moving = true; }
    if (moving || live) { if (dt > 30) slow++; else fast0++; if (slow + fast0 > 50) { if (slow > 34 && gl.getPixelRatio() > 1) { gl.setPixelRatio(Math.max(1, gl.getPixelRatio() - .5)); gl.setSize(W, H, false); } slow = fast0 = 0; } } // เครื่องช้า ลดความละเอียดเอง
    if (live) bgU.t.value += dt * .00022;
    if (live || moving) { // กระแสไฟวิ่งในสาย วงที่บูธล่าช้าเต้น ช่างขยับ
      Object.values(cables).forEach(c => { if (c.hot) c.mesh.material.map.offset.x -= dt * .0011; });
      Object.values(pins).forEach(p => { const s = p.status === 'late' ? 1 + .07 * Math.sin(tick * .006) : 1; p.children[1].scale.set(s, 1, s); });
      men.forEach((m, i) => { if (m.visible) { m.rotation.y = m.base + Math.sin(tick * .0016 + i) * .5; m.position.y = .07 + Math.abs(Math.sin(tick * .004 + i)) * .03; } });
    }
    if (dirty || moving || live) {
      dirty = false; place(par[0] || par[1] ? { ...view, yaw: view.yaw + par[0], pitch: view.pitch + par[1] } : view); scene.fog.near = lerp(5, view.dist * .9, power); scene.fog.far = lerp(30, view.dist * 2 + 12, power); bgU.a.value = W / H; drawSpark(now); const hy = cam.position.y, o = Math.max(0, Math.min(1, 1 - (hy - 3) / 3)); high.forEach(m => { m.material.opacity = o; m.visible = o > .01 && mode !== 'sum'; }); 
      gl.render(scene, cam); on.frame && on.frame(project);
    }
    if (tweens.length || now < awake || dirty) raf = requestAnimationFrame(loop);
  }
  const V = new T.Vector3();
  function project(x, y, z) { V.set(x, y, z).project(cam); return { x: (V.x + 1) / 2 * W, y: (1 - V.y) / 2 * H, on: V.z < 1 }; }
  function resize() { const r = canvas.getBoundingClientRect(); if (!r.width) return; W = r.width; H = r.height; gl.setSize(W, H, false); Object.assign(view, home()); flyId++; dirty = true; wake(); }

  // ---------- นิ้ว/เมาส์: ลากหมุน จีบซูม แตะเลือก ----------
  const ptr = new Map(); let moved = 0, pinch = 0; const ray = new T.Raycaster(), nd = new T.Vector2();
  const boxes = BOOTHS.map(b => new T.Box3(new T.Vector3(b.x - b.w / 2, 0, b.z - b.d / 2), new T.Vector3(b.x + b.w / 2, .1, b.z + b.d / 2)));
  function pick(e) {
    const r = canvas.getBoundingClientRect(); nd.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); ray.setFromCamera(nd, cam);
    if (mode === 'login') return;
    let best = null, bd = 1e9; boxes.forEach((b, i) => { const q = ray.ray.intersectBox(b, V); if (q) { const d = q.distanceTo(ray.ray.origin); const a = b.max.x - b.min.x, s = a * (b.max.z - b.min.z); if (s < bd) { bd = s; best = BOOTHS[i]; } } });
    if (mode === 'hall' && !sel) { const g = best ? new T.Vector3(best.x, 0, best.z) : ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), new T.Vector3()); if (g && g.x > HALL.x0 && g.x < HALL.x1 && g.z > HALL.z0 && g.z < HALL.z1) { const e = best ? Math.min(best.w, best.d) / 2 : .4, a = project(g.x - e, 0, g.z), c = project(g.x + e, 0, g.z); if (Math.hypot(a.x - c.x, a.y - c.y) < 20) { near = best && best.com ? ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), new T.Vector3()) : g; wake(3000); fly(520, E.expo); on.near && on.near(); return; } } }
    on.pick && on.pick(best ? best.name : null);
  }
  const clampView = () => { view.pitch = Math.max(mode === 'login' ? -.02 : .3, Math.min(mode === 'login' ? .4 : 1.45, view.pitch)); if (mode === 'login') view.yaw = Math.max(-.75, Math.min(.45, view.yaw)); view.dist = Math.max(mode === 'login' ? 3.5 : 6, Math.min(150, view.dist)); };
  canvas.addEventListener('pointerdown', e => { ptr.set(e.pointerId, [e.clientX, e.clientY]); try { canvas.setPointerCapture(e.pointerId); } catch (x) {} if (ptr.size === 1) moved = 0; pinch = 0; vel = [0, 0]; });
  canvas.addEventListener('pointermove', e => {
    const p = ptr.get(e.pointerId); if (!p) { if (e.pointerType === 'mouse' && !REDUCE.matches) { parT = [(.5 - e.clientX / W) * .07, (e.clientY / H - .5) * .035]; wake(2200); } return; } const dx = e.clientX - p[0], dy = e.clientY - p[1]; ptr.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.abs(dx) + Math.abs(dy); if (moved < 7) return; flyId++;
    if (ptr.size === 2) { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) view.dist *= pinch / d; pinch = d; pan(dx / 2, dy / 2); }
    else if (e.shiftKey || (e.buttons & 6)) pan(dx, dy); else { view.yaw -= dx * .0055; view.pitch += dy * .004; vel = [-dx * .0045, dy * .003]; }
    clampView(); dirty = true; wake(3000); on.drag && on.drag();
  });
  function pan(dx, dy) { if (mode === 'login') return; const k = view.dist * Math.tan(view.fov * Math.PI / 360) * 2 / H, c = Math.cos(view.yaw), s = Math.sin(view.yaw), v = dy / Math.sin(Math.max(.4, view.pitch)); view.x -= (dx * c + v * s) * k; view.z -= (-dx * s + v * c) * k; }
  const up = e => { const had = ptr.delete(e.pointerId); pinch = 0; if (had && moved < 7 && e.type === 'pointerup' && !ptr.size) pick(e); };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('wheel', e => { e.preventDefault(); flyId++; view.dist *= Math.exp(e.deltaY * .001); clampView(); dirty = true; wake(1500); on.drag && on.drag(); }, { passive: false });
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); if (!dead) on.lost && on.lost(); });
  document.addEventListener('visibilitychange', () => { paused = document.hidden; if (!paused) { last = performance.now(); dirty = true; wake(1500); } }, sig);
  gl.shadowMap.needsUpdate = true;

  return {
    BOOTHS, byName, resize, powerOn, setGroup, wake, project, marks,
    get papers() { return papers.count; },
    get stats() { return { calls: gl.info.render.calls, tris: gl.info.render.triangles, idle: !raf, frame: gl.info.render.frame }; },
    get view() { return { ...view }; },
    setInsetOnly(i) { inset = i; },
    get spark() { const q = project(star.position.x, star.position.y, star.position.z); return { ...q, vis: SP.vis }; },
    pit(n) { return pitPos(byName[n]); },
    // เลขหลุมที่ช่างยืนยันแล้ว: สายในฮอลล์ลากไปลงช่องจริง
    confirm(n, p) { const b = byName[n]; if (!b) return; if (p) { b.ptx = GX(p.x); b.ptz = GZ(p.y); } if (b.status) cable(b, b.status); if (sel === n) { focusMarks(); fly(520, E.expo); if (p) sparkTo(pitPos(b).setY(.3), 420, { arc: .3 }).then(ok => { if (ok) { ping(); setTimeout(() => sel === n && sparkTo(perch(), 420), 500); } }); } gl.shadowMap.needsUpdate = true; dirty = true; wake(3000); },
    // บูธยกตัวขึ้นเป็นคลื่นจากหน้าฮอลล์
    rise() { mode = 'hall'; cabOn = 1; lever.rotation.x = .55; tw_final(); Object.assign(view, home()); dirty = true; if (REDUCE.matches || !BOOTHS.length) return Promise.resolve(); U.uWave.value = 0; wake(5000); SP.vis = 1; SP.pos.set(cx, 1, 15); sparkTo(perch, 1300, { arc: .3, ease: E.cine }); view.dist *= 1.12; fly(1500, E.cine); return tween(1250, k => U.uWave.value = k * reach, E.lin, 120).then(() => { U.uWave.value = 999; gl.shadowMap.needsUpdate = true; }); },
    dispose() { dead = true; tweens = []; quit.abort(); cancelAnimationFrame(raf); gl.dispose(); gl.forceContextLoss(); },
    setInset(i, ms) { inset = i; return fly(ms == null ? 420 : ms); },
    setMode(m, ms = 700) { near = null; mode = m; if (m !== 'sum') { if (barG.visible) tween(260, k => { Object.values(bars).forEach(b => b.k = Math.min(b.k, 1 - k)); drawBars(); if (k === 1) { barG.visible = false; gl.shadowMap.needsUpdate = true; } }); } wake(6000); if (m !== 'sum') sparkTo(perch(), Math.min(ms, 520)); return fly(ms, E.cine); },
    // from: จุดบนจอที่กด (แถวในรายการ) ประกายไฟจะพุ่งออกจากใต้แผงไปหาบูธ
    select(n, ms, from) {
      near = null; sel = n && byName[n] ? n : null; focusMarks(); wake(7000); if (from) { SP.trail = []; const b = byName[sel] || { x: 0, z: 0 }; SP.pos.copy(unproject(from[0], from[1], cam.position.distanceTo(v3.set(b.x, 1, b.z)) * .82)); SP.off = [0, 0]; }
      if (ms !== 0) sparkTo(perch(), sel ? 440 : 520, { arc: from ? .12 : .2 }).then(ok => ok && sel && ping()); return fly(ms == null ? (sel ? 620 : 680) : ms, E.expo);
    },
    home() { near = null; wake(6000); sparkTo(perch(), 480); return fly(640, E.expo); },
    status(n, s, who, ani) { // who: มีช่างรับแล้ว จึงมีคนยืนที่บูธ
      const b = byName[n]; if (!b) return; const was = b.status; b.status = s; pin(b, s); cable(b, s); if (sel === n) focusMarks();
      let m = men.find(x => x.booth === n); if (who && (s === 'work' || s === 'late')) { if (!m) { m = man(['#E2541E', '#1D5FE0', '#3FA36B'][men.length % 3]); m.booth = n; men.push(m); } m.visible = true; m.base = .4; m.position.set(b.x + b.w * .28, .07, b.z + b.d * .3); } else if (m) m.visible = false;
      const to = s === 'done' ? 1 : 0, from = b.lit; if (!ani) { lit(b, to); if (mode === 'login' && !gl.info.render.frame) SP.vis = 0; dirty = true; return was; }
      wake(7000); lit(b, from);
      if (to && !from) { // ปิดงาน: ลงหลุม → วิ่งตามสาย → กระพริบสองที → ติดค้าง
        const cv = cables[n] && cables[n].cv, p = pitPos(b); SP.offT = [0, 0]; SP.off = [0, 0]; sparkTo(p.clone().setY(.15), 170, { arc: .3, ease: E.inOut }).then(ok => ok && cv && sparkAlong(cv, 280, 0).then(o => { if (!o) return; const q = SP.pos.clone(); ping(q, 46, '#FFD98A'); burst(new T.Vector3(b.x, 1.1, b.z + .7)); sparkTo(perch(), 420, { arc: .5 }); }));
        tween(420, k => lit(b, k < .14 ? .7 : k < .3 ? .08 : k < .46 ? .9 : k < .6 ? .22 : 1.25 - .25 * k), E.lin, REDUCE.matches ? 0 : 440).then(() => { lit(b, 1); gl.shadowMap.needsUpdate = true; });
      } else { tween(260, k => lit(b, lerp(from, to, k))); if (pins[n] && !was) tween(420, k => pins[n] && pins[n].scale.set(1, Math.max(.01, k), 1), E.back); ping(new T.Vector3(b.x, 1.4, b.z), 60, COL[s] || '#9CC4FF'); }
      dirty = true; return was;
    },
    summary(data) { barG.visible = true; barU = Math.min(1.7, 11 / Math.max(1, ...Object.values(data).map(v => v[0] + v[1]))); // งานเยอะ: แท่งสูงสุดไม่เกินเพดาน
      Object.values(bars).forEach(b => { b.d = b.o = b.k = 0; b.done.visible = b.open.visible = false; }); Object.keys(data).forEach(z => { if (!bars[z]) return delete data[z]; bars[z].done.visible = data[z][0] > 0; bars[z].open.visible = data[z][1] > 0; }); Object.entries(data).forEach(([z, [d, o]]) => { bars[z].d = d; bars[z].o = o; bars[z].k = 0; }); drawBars(); tween(760, k => { Object.values(bars).filter(b => b.d + b.o).forEach((b, i, l) => b.k = Math.max(0, Math.min(1, k * 1.3 - i * .3 / l.length))); drawBars(); if (k === 1) gl.shadowMap.needsUpdate = true; }, E.expo, 160); wake(6000); sparkTo(perch(), 700, { arc: .3 }).then(ok => ok && ping()); },
    barTops() { return Object.entries(bars).filter(([, b]) => b.d + b.o).map(([n, b]) => ({ n, x: b.x, z: b.z, y: (b.d + b.o) * barU * (b.k || 0) + .6, d: b.d, o: b.o })); }
  };
  function drawBars() { Object.values(bars).forEach(b => { const u = barU * Math.max(.002, b.k || 0), d = Math.max(.001, b.d * u), o = Math.max(.001, b.o * u); b.done.scale.y = d; b.done.position.set(b.x, .1 + d / 2, b.z); b.open.scale.y = o; b.open.position.set(b.x, .1 + d + o / 2, b.z); }); dirty = true; }
}
window.Hall = { create, use, PIT, PIT2, BOOTHS, COL, get size() { return HALL; } };
})();
