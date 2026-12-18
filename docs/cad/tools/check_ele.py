"""Check a drawn plan against the ELE Summary, independently of draw_ele.py.

    check_ele.py drawn.dxf booths.json ele.json out.json

Reads only what is in the drawn DXF (texts, circles and lines on ELE-POWER / ELE-LIGHTING) and compares it
booth by booth with what the ELE sheet asks for:

  * one label per main, never "x2"
  * breaker text (30/s, 30/T, 15/s[24]) and colour (Power blue 5, Lighting red 1)
  * "+Set dd" when the booth has its own breaker, else "Set15/s dd" once per Set
  * every main has a circle on a real sub-pit dot and a line from that circle to its label
  * no sub-pit is used twice
"""
import json
import math
import re
import sys
from collections import Counter

import ezdxf

sys.path.insert(0, __import__('os').path.dirname(__file__))
import pits as PITS  # noqa: E402

src, booths_p, ele_p, out_p = sys.argv[1:5]
doc = ezdxf.readfile(src)
msp = doc.modelspace()
B = json.load(open(booths_p, encoding='utf-8'))
E = json.load(open(ele_p, encoding='utf-8'))

# same name map as draw_ele.py (plan name differs from the sheet)
ALIAS = {
    'Coffee X Rice Stage': 'COFFEE X RICE  | SATGE', 'SCATH': 'BY SCATH', 'New Rice For All': 'NEW RICE FOR ALL',
    'LAB น้ำพริกลองเผ็ด DIY': 'LAB น้ำพริก ลองเผ็ดDIY', 'Sauce ซิ่ง Bar': 'Sauceซิ่ง Bar',
    'Khaopraneat Platfrm': 'Khaopraneat | Platform', 'CUP Taster / Latte Art/ Coffee Roasting': 'LATTE ART',
    'ห้องซักล้าง 1': 'ห้องซักล้าง', 'ห้องซักล้าง 2': 'ห้องซักล้าง #2',
}


def day_list(s):
    """Own date reader: every day number of December in the cell."""
    if s is None:
        return ''
    s = str(s)
    m = re.match(r'\d{4}-12-(\d{2})', s)
    if m:
        return str(int(m.group(1)))
    s = s.replace('2712/', '27/12/')                      # known typo in the sheet
    days = set()
    s = re.sub(r'/\s*12\s*/\s*(2026|2569|26)\b', '/12/', s)       # drop the year so it is not read as a day
    for grp in re.findall(r'([\d,\-\s]+)/12/', s):
        for part in grp.split(','):
            nums = [int(n) for n in re.findall(r'\d+', part)]
            if len(nums) == 2 and '-' in part:
                days.update(range(nums[0], nums[1] + 1))
            else:
                days.update(nums)
    return ','.join(str(d) for d in sorted(days))


def brk(h):
    amps = re.match(r'(\d+)A', h).group(1)
    return amps + ('/T' if '380' in h else '/s') + ('[24]' if '24' in h else '')


# ---- expected, per plan booth ----
expect = {}
for e in E:
    pname = ALIAS.get(e['booth'], e['booth'])
    if pname not in B or not B[pname].get('box'):
        continue
    it = e['items']
    mains, toks = [], []
    own = [(g, h, q) for g, h, q in it if g in ('PWR', 'LIG')]
    for g, h, q in own:
        for _ in range(int(q or 1)):
            mains.append((brk(h), 5 if g == 'PWR' else 1))
            toks.append(brk(h))
    sets = [(h, q) for g, h, q in it if g == 'SET']
    d = day_list(e['date'])
    if sets and own:
        toks += ['+Set', d]
    elif sets:
        for h, q in sets:
            for _ in range(int(q or 1)):
                mains.append(('Set' + brk(h), 1))
                toks += ['Set' + brk(h), d]
    if mains:
        x = expect.setdefault(pname, {'mains': [], 'toks': [], 'box': B[pname]['box']})
        x['mains'] += mains
        x['toks'] += toks


def plain(t):
    s = re.sub(r'\\[A-Za-z][^;\\]*;', '', t.text)
    return s.replace('{', '').replace('}', '')


def first_colour(t):
    m = re.match(r'\\C(\d+);', t.text)
    return int(m.group(1)) if m else None


LAY = ('ELE-POWER', 'ELE-LIGHTING')
texts = [t for t in msp.query('MTEXT TEXT') if t.dxf.layer in LAY]
circles = [c for c in msp.query('CIRCLE') if c.dxf.layer in LAY]
lines = [ln for ln in msp.query('LINE') if ln.dxf.layer in LAY]


from ezdxf.fonts import fonts as _fonts  # noqa: E402

_FONT = _fonts.make_font('LiberationSans-Regular.ttf', 1.0)     # same widths as Arial


def tbox(t):
    """Box of a one-line label.  ezdxf's bbox wraps an MTEXT with no width at its spaces, which AutoCAD does
    not do, so measure the line here (a space measures 0 in ezdxf's font, so add one per space)."""
    s = plain(t)
    h = t.dxf.char_height if t.dxftype() == 'MTEXT' else t.dxf.height
    w = (_FONT.text_width(s) + 0.28 * s.count(' ')) * h
    x, y = t.dxf.insert.x, t.dxf.insert.y
    ap = t.dxf.get('attachment_point', 7) if t.dxftype() == 'MTEXT' else 7
    x0 = x if ap % 3 == 1 else (x - w / 2 if ap % 3 == 2 else x - w)
    y0 = y - h if ap <= 3 else (y - h / 2 if ap <= 6 else y)
    return (x0, y0 - 0.1 * h, x0 + w, y0 + 1.1 * h)


TB = [(t, tbox(t)) for t in texts]


def dist_box(px, py, b):
    dx = max(b[0] - px, 0, px - b[2])
    dy = max(b[1] - py, 0, py - b[3])
    return math.hypot(dx, dy)


def owner(px, py):
    inside = [n for n, x in expect.items() if dist_box(px, py, x['box']) == 0]
    if inside:
        return min(inside, key=lambda n: (expect[n]['box'][2] - expect[n]['box'][0]) * (expect[n]['box'][3] - expect[n]['box'][1])), True
    n = min(expect, key=lambda n: dist_box(px, py, expect[n]['box']))
    return n, False


SUB = {(round(x, 2), round(y, 2)): name for name, x, y, _ in PITS.read_pits(msp)[0]}
problems = []
got = {n: {'toks': [], 'mains': [], 'outside': []} for n in expect}

for t, b in TB:
    cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
    n, inside = owner(cx, cy)
    s = plain(t)
    if re.search(r'[x×\*]\s*\d', s):
        problems.append([n, 'label with a multiplier', s])
    got[n]['toks'] += s.split()
    if not inside:
        got[n]['outside'].append(s)

used = Counter()
for c in circles:
    key = (round(c.dxf.center.x, 2), round(c.dxf.center.y, 2))
    pit = SUB.get(key)
    if not pit:
        problems.append(['?', 'circle not on a sub-pit dot', key])
        continue
    used[pit] += 1
    ln = [ln for ln in lines if math.hypot(ln.dxf.start.x - c.dxf.center.x, ln.dxf.start.y - c.dxf.center.y) < 0.3]
    if len(ln) != 1:
        problems.append([pit, 'circle has %d lines' % len(ln), key])
        continue
    ln = ln[0]
    ex, ey = ln.dxf.end.x, ln.dxf.end.y
    t, b = min(TB, key=lambda tb: dist_box(ex, ey, tb[1]))
    if dist_box(ex, ey, b) > 0.15:
        problems.append([pit, 'line does not reach a label', (round(ex, 2), round(ey, 2)), round(dist_box(ex, ey, b), 2), plain(t)])
        continue
    n, _ = owner((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)
    head = plain(t).split()[0]
    col = first_colour(t)
    if c.dxf.layer != ln.dxf.layer or c.dxf.layer != t.dxf.layer:
        problems.append([n, 'pit circle/line colour differs from label', head])
    got[n]['mains'].append((head, col, pit, round(dist_box(c.dxf.center.x, c.dxf.center.y, expect[n]['box']), 2)))

for pit, k in used.items():
    if k > 1:
        problems.append([pit, 'sub-pit used %d times' % k, ''])

rows = []
for n, x in sorted(expect.items()):
    g = got[n]
    em = Counter(x['mains'])
    gm = Counter((h, c) for h, c, _, _ in g['mains'])
    et, gt = Counter(x['toks']), Counter(g['toks'])
    ok = em == gm and et == gt
    if not ok:
        problems.append([n, 'mismatch', {'want_mains': sorted(em.elements()), 'got_mains': sorted(gm.elements()),
                                         'want_text': sorted(et.elements()), 'got_text': sorted(gt.elements())}])
    rows.append({'booth': n, 'ok': ok, 'mains': [h for h, _ in x['mains']],
                 'pits': [[h, p, d] for h, _, p, d in g['mains']], 'outside_booth': g['outside']})

json.dump({'problems': problems, 'booths': rows}, open(out_p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('booths with mains', len(rows), 'ok', sum(r['ok'] for r in rows), 'mains', sum(len(r['mains']) for r in rows),
      'circles', len(circles), 'lines', len(lines), 'problems', len(problems))
for p in problems:
    print(p)
