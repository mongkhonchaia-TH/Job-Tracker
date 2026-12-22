// ตรวจ booth-files.py ด้วยรูปที่แต่งขึ้นเอง: ปิดข้อมูลได้จริง ตัด/หมุนถูก และรายการที่ได้ตรงกับที่หน้าเว็บอ่าน (ไม่มีข้อมูลลูกค้าจริง)
const { execFileSync, spawnSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'booth-files-')), at = n => path.join(dir, n), tool = path.join(__dirname, 'booth-files.py');
let ok = 0, all = 0; const t = (n, c, x) => { all++; if (c) ok++; console.log(`${c ? '✓' : '✗'} ${n}${c ? '' : ' → ' + JSON.stringify(x)}`); };
const py = code => execFileSync('python3', ['-I', '-c', code], { cwd: dir, encoding: 'utf8' });
const run = (cfg, out) => { fs.writeFileSync(at('c.json'), JSON.stringify(cfg)); return spawnSync('python3', ['-I', tool, 'prepare', at('c.json'), at(out)], { encoding: 'utf8' }); };
try {
  try { py('import PIL'); } catch (e) { console.log('ข้าม: เครื่องนี้ไม่มี Pillow'); process.exit(0); }
  // กระดาษ 1000x1400 ขอบขาวกว้าง: กรอบดำ (100,100)-(900,1000), ข้อมูลติดต่อสีแดง (150,1050)-(850,1150), จุดเขียวมุมซ้ายบนของกรอบ
  py(`from PIL import Image,ImageDraw
im=Image.new('RGB',(1000,1400),'#fff'); d=ImageDraw.Draw(im)
d.rectangle((100,100,900,1000),outline='#000',width=6); d.rectangle((150,1050,850,1150),fill='#f00'); d.rectangle((120,120,200,200),fill='#0a0')
im.save(r'${at('a.png')}')`);
  py(`from PIL import Image
im=Image.open(r'${at('a.png')}').rotate(90,expand=True); e=Image.Exif(); e[274]=6; im.save(r'${at('photo.jpg')}',exif=e,quality=95)`); // รูปจากมือถือที่เก็บมาตะแคงพร้อมป้ายบอกให้หมุน
  const src = at('a.png'), hide = [[.14, .74, .86, .83]], base = { id: 'files_t', day: '2026-01-02', names: ['M01', 'M02', 'STAGE'] };
  const r = run({ ...base, items: [
    { src, booths: ['M01', 'M02'], k: 'install', t: 'แบบติดตั้ง', hide },
    { src, booths: ['M01'], k: 'pit', t: 'แบบหลุมไฟ', note: { M01: 'หลุม B2' }, crop: [.1, .07, .9, .72], turn: 90, size: 600 },
    { src: at('photo.jpg'), booths: ['M02'], k: 'pit', t: 'แบบหลุมไฟ', hide },
    { src, booths: ['STAGE'], k: 'install', t: 'แบบติดตั้ง', join: 'x', hide }, { src, booths: ['STAGE'], k: 'install', t: 'แบบติดตั้ง', join: 'x', hide },
  ] }, 'out');
  t('ทำงานจบ', r.status === 0, r.stderr); if (r.status) throw new Error('หยุด');
  const f = JSON.parse(fs.readFileSync(at('out/files.json'), 'utf8')), p = JSON.stringify(Object.keys(f.files).flatMap(b => f.files[b].flatMap(d => d.p.map(x => x[0]))));
  t('รายการมีบูธครบ เรียงแบบติดตั้งก่อนหลุมไฟ', f.id === 'files_t' && f.names.length === 3 && f.files.M01.map(d => d.k).join() === 'install,pit' && f.files.M02.length === 2, f.files);
  t('ที่อยู่ไฟล์เป็นแบบที่หน้าเว็บรับ ชื่อไฟล์สุ่ม', JSON.parse(p).every(x => /^media\/2026-01-02\/[0-9a-f]{18}\.jpg$/.test(x)), p);
  t('หลายแผ่นของแบบเดียวกันอยู่ด้วยกัน', f.files.STAGE.length === 1 && f.files.STAGE[0].p.length === 2 && !('j' in f.files.STAGE[0]), f.files.STAGE);
  t('หมายเหตุเฉพาะบูธ', f.files.M01[1].note === 'หลุม B2' && !('note' in f.files.M01[0]), f.files.M01);
  const look = JSON.parse(py(`import json
from PIL import Image
def see(p):
  im=Image.open(r'${at('out')}/'+p[0].split('/')[-1]); w,h=im.size; px=im.convert('RGB').load(); n=[0,0]; g=[0,0,0]
  for y in range(0,h,3):
    for x in range(0,w,3):
      r,G,b=px[x,y]
      if r>180 and G<90 and b<90: n[0]+=1
      if G>120 and r<70 and b<70: g[0]+=1; g[1]+=x/w; g[2]+=y/h
  return dict(w=w,h=h,said=p[1:],red=n[0],gx=g[1]/max(g[0],1),gy=g[2]/max(g[0],1),exif=len(im.getexif()))
f=json.load(open(r'${at('out')}/files.json')); print(json.dumps([see(f['files']['M01'][0]['p'][0]),see(f['files']['M01'][1]['p'][0]),see(f['files']['M02'][1]['p'][0])]))`));
  t('ข้อมูลติดต่อถูกปิดหมด', look[0].red === 0, look[0]);
  t('รูปจากมือถือที่ต้องหมุน: หมุนก่อนแล้วปิดถูกที่', look[2].red === 0 && look[2].h > look[2].w && look[2].gx < .15 && look[2].gy < .15, look[2]);
  t('ตัดขอบขาวออก แต่แบบยังครบ', look[0].w < 900 * 1.9 && look[0].gx < .15 && look[0].gy < .15, look[0]);
  t('ขนาดในรายการตรงกับรูปจริง ไม่มีข้อมูลแฝงในรูป', look.every(x => x.said[0] === x.w && x.said[1] === x.h && !x.exif), look);
  t('หมุนตามเข็ม: มุมซ้ายบนไปอยู่ขวาบน และย่อตามขนาดที่ขอ', look[1].gx > .8 && look[1].gy < .2 && Math.max(look[1].w, look[1].h) <= 600 && look[1].w > look[1].h, look[1]);
  t('ไม่เขียนทับโฟลเดอร์ที่มีของอยู่', run({ ...base, items: [] }, 'out').status !== 0);
  t('บูธที่ไม่มีในแปลน: หยุดและบอกชื่อ', (x => x.status !== 0 && /ZZ9/.test(x.stderr))(run({ ...base, items: [{ src, booths: ['ZZ9'], k: 'pit', t: 'x' }] }, 'out2')));
} catch (e) { console.log(String(e.message || e)); }
fs.rmSync(dir, { recursive: true, force: true });
console.log(`${ok}/${all} passed`); process.exit(ok === all && all > 1 ? 0 : 1);
