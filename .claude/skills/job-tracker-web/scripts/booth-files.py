#!/usr/bin/env python3
"""Turn an event's installation / pit drawings into the pictures and the list the site shows per booth.

  python3 -I booth-files.py prepare <config.json> <out-dir>     pictures + files.json, nothing leaves this computer
  python3 -I booth-files.py upload  <out-dir> <project-url> <publishable-key>     only with the owner's go-ahead

The config, the drawings and the output are client data: keep them outside the repository.

config.json
  { "id": "files_<event>", "day": "2026-01-02", "names": ["A01", ...every booth on the plan...],
    "items": [ { "src": "/path/a.pdf", "page": 1, "booths": ["A01"], "k": "install" | "pit", "t": "แบบติดตั้ง", "note": "",
                 "hide": [[x0, y0, x1, y1], ...],     cover contact details (label drawn on the box)
                 "paint": [[x0, y0, x1, y1, "#ffffff"], ...],     cover with a plain colour
                 "crop": [x0, y0, x1, y1], "turn": 90,     turn is clockwise, applied last
                 "size": 1900 } ] }     longest side of the picture
  All boxes are fractions (0-1) of the page as it is before cropping and turning.
Look at every picture in <out-dir> before uploading: phone numbers, e-mail, addresses and tax numbers must be covered.
Needs pdftoppm (poppler) and Pillow. Afterwards store files.json as public.event_plans, id 'files'.
"""
import json, os, re, secrets, subprocess, sys, tempfile, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageDraw, ImageFont, ImageOps

Image.MAX_IMAGE_PIXELS = 400_000_000
FONTS = ['/usr/share/fonts/opentype/tlwg/Loma.otf', '/usr/share/fonts/truetype/tlwg/Loma.ttf']


def load(item, tmp):
    """The page at about twice the final size, so covering and shrinking stay sharp."""
    src, page = item['src'], int(item.get('page', 1))
    crop = item.get('crop') or [0, 0, 1, 1]
    want = item.get('size', 1900) / max(crop[2] - crop[0], crop[3] - crop[1])
    if not src.lower().endswith('.pdf'):
        im = ImageOps.exif_transpose(Image.open(src))  # a phone photo: turn it the way people see it before covering
        if im.mode in ('RGBA', 'LA', 'P'):
            im = im.convert('RGBA'); im = Image.alpha_composite(Image.new('RGBA', im.size, '#fff'), im)
        return im.convert('RGB')
    out = os.path.join(tmp, secrets.token_hex(6))
    subprocess.run(['pdftoppm', '-png', '-scale-to', str(int(min(want * 1.5, 9000))), '-f', str(page), '-l', str(page), '-singlefile', src, out],
                   check=True, capture_output=True)
    return Image.open(out + '.png').convert('RGB')


def cover(im, box, text):
    w, h = im.size
    b = [round(box[0] * w), round(box[1] * h), round(box[2] * w), round(box[3] * h)]
    d = ImageDraw.Draw(im); d.rectangle(b, fill='#E9ECEF')
    font = next((f for f in FONTS if os.path.exists(f)), None)
    if not font: return
    size = int(min((b[3] - b[1]) * .5, w * .018))
    f = ImageFont.truetype(font, max(size, 10)); l, t, r, q = d.textbbox((0, 0), text, font=f)
    d.text(((b[0] + b[2] - (r - l)) / 2 - l, (b[1] + b[3] - (q - t)) / 2 - t), text, fill='#7A828A', font=f)


def trim(im, pad=.02):
    """Cut empty white margins (specks of scanner dust don't count)."""
    small = im.convert('L'); small.thumbnail((500, 500))
    ink = small.point(lambda v: 255 if v < 225 else 0)
    px, (w, h) = ink.load(), ink.size
    rows = [y for y in range(h) if sum(px[x, y] > 0 for x in range(w)) >= 3]
    cols = [x for x in range(w) if sum(px[x, y] > 0 for y in range(h)) >= 3]
    if not rows or not cols: return im
    k, p = im.width / w, pad * max(im.size)
    box = [max(0, cols[0] * k - p), max(0, rows[0] * k - p), min(im.width, (cols[-1] + 1) * k + p), min(im.height, (rows[-1] + 1) * k + p)]
    return im.crop([round(v) for v in box])


def picture(item, tmp):
    im = load(item, tmp); w, h = im.size
    for b in item.get('hide', []): cover(im, b, 'ปิดข้อมูลติดต่อไว้')
    for b in item.get('paint', []): ImageDraw.Draw(im).rectangle([round(b[0] * w), round(b[1] * h), round(b[2] * w), round(b[3] * h)], fill=b[4])
    c = item.get('crop')
    im = im.crop([round(c[0] * w), round(c[1] * h), round(c[2] * w), round(c[3] * h)]) if c else trim(im)
    if item.get('turn'): im = im.rotate(-item['turn'], expand=True)
    side = item.get('size', 1900)
    if max(im.size) > side: im.thumbnail((side, side), Image.LANCZOS)
    return im


def prepare(cfg_path, out):
    cfg = json.load(open(cfg_path, encoding='utf-8')); os.makedirs(out, exist_ok=True)
    if os.listdir(out): sys.exit(f'{out} is not empty')
    known = set(cfg['names']); bad = [b for i in cfg['items'] for b in i['booths'] if b not in known]
    if bad: sys.exit(f'booths that are not on the plan: {bad}')
    with tempfile.TemporaryDirectory() as tmp, ThreadPoolExecutor(4) as ex:
        def one(item):
            im = picture(item, tmp); name = secrets.token_hex(9) + '.jpg'  # a random name tells nothing about the client
            im.save(os.path.join(out, name), 'JPEG', quality=item.get('q', 82), optimize=True, progressive=True)
            return name, im.width, im.height
        done = list(ex.map(one, cfg['items']))
    files, index = {}, []
    for item, (name, w, h) in zip(cfg['items'], done):
        page = [f"media/{cfg['day']}/{name}", w, h]; index.append([name, os.path.basename(item['src']), item.get('page', 1), item['booths']])
        for b in item['booths']:
            docs = files.setdefault(b, []); note = item.get('note', '')
            if isinstance(note, dict): note = note.get(b, '')
            last = next((d for d in docs if d['k'] == item['k'] and d['t'] == item['t'] and item.get('join') and d.get('j') == item['join']), None)
            if last: last['p'].append(page); continue
            docs.append({k: v for k, v in dict(k=item['k'], t=item['t'], note=note, j=item.get('join'), p=[page]).items() if v})
    for docs in files.values():
        docs.sort(key=lambda d: d['k'] != 'install')
        for d in docs: d.pop('j', None)
    json.dump({'id': cfg['id'], 'names': cfg['names'], 'files': files}, open(os.path.join(out, 'files.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    json.dump(index, open(os.path.join(out, 'index.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    size = sum(os.path.getsize(os.path.join(out, n)) for n, _, _ in done)
    print(f'{len(done)} pictures, {size / 1e6:.1f} MB, {len(files)} booths')


def upload(out, base, key):
    data = json.load(open(os.path.join(out, 'files.json'), encoding='utf-8'))
    paths = sorted({p[0] for docs in data['files'].values() for d in docs for p in d['p']})

    def send(path):
        if not re.fullmatch(r'media/\d{4}-\d\d-\d\d/[0-9a-f]+\.jpg', path): raise ValueError(path)
        body = open(os.path.join(out, os.path.basename(path)), 'rb').read()
        req = urllib.request.Request(f'{base}/storage/v1/object/job-media/{path}', data=body, method='POST', headers={
            'apikey': key, 'Authorization': f'Bearer {key}', 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=31536000'})
        try: urllib.request.urlopen(req, timeout=60).read(); return 'new'
        except urllib.error.HTTPError as e:
            text = e.read().decode('utf-8', 'replace')
            if 'Duplicate' in text or 'already exists' in text: return 'there already'
            return f'{path}: {e.code} {text[:200]}'
    with ThreadPoolExecutor(4) as ex: res = list(ex.map(send, paths))
    print({r: res.count(r) for r in set(res)})
    if set(res) - {'new', 'there already'}: sys.exit(1)


if __name__ == '__main__':
    if len(sys.argv) == 4 and sys.argv[1] == 'prepare': prepare(sys.argv[2], sys.argv[3])
    elif len(sys.argv) == 5 and sys.argv[1] == 'upload': upload(*sys.argv[2:])
    else: sys.exit(__doc__)
