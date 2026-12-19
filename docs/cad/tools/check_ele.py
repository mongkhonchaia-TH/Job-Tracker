"""Check a drawn plan against the ELE Summary, independently of draw_ele.py.

    check_ele.py drawn.dxf booths.json ele.json out.json

Reads only what is in the drawn DXF (texts, circles and lines on ELE-POWER / ELE-LIGHTING) and compares it
booth by booth with what the ELE sheet asks for:

  * one label per main, never "x2"
  * breaker text (30/s, 30/T, 15/s[24]) and colour (Power blue 5, Lighting red 1)
  * "+Set dd" right under a blue Power main of the same size (breaker or blue 15/s socket main), never a red Lighting
    main; else "Set15/s dd" once per Set
  * every main has a circle on a real sub-pit dot and a line from that circle to its label
  * Socket 15Amp is a main too: "15/s" + its symbol, with a line from a pit
  * Socket 24 Hrs. is one green 15/s[24] main per island of STD booths for up to 3 sockets (one per 3 above); Socket15A 24 Hrs. 2รู is a blue "15/s" + its symbol each
  * a sub-pit feeds at most 5 mains and 200 A
  * a main goes up a pit inside its own booth; only a booth with no pit inside uses one outside (owner 2026-12-19)
  * no main line crosses a hall partition; a booth whose nearest pit is behind one is fed from a main distribution
    cabinet (MAIN_CABINET, "30/T") against the partition, at most 5 mains and 90 A each
  * a raw-space booth (R) with our equipment has a green 15/s, or a green 30/s with more than 3 plugs
  * no main line lies on a booth grid line for more than 0.5 m
  * a green 15/s[24] has its "[24]" in red; no bright green left in the symbols
  * a booth with an installation drawing (Utility Service ✓) has a red frame and a red name
  * our own green mains (NCC, dark green ACI 94) per group of touching STD booths: up to 3 booths one 30/s, more a 30/s and a 15/s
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
WANT24 = {}         # plan booth -> green 24-hour sockets (Socket 24 Hrs.)
SET_ON = {}         # plan booth -> the size of the blue Power main its "+Set" must sit under
for e in E:
    pname = ALIAS.get(e['booth'], e['booth'])
    if pname not in B or not B[pname].get('box'):
        continue
    it = e['items']
    mains, toks = [], []
    brk_items = [(g, h, q) for g, h, q in it if g in ('PWR', 'LIG')]
    # the Set joins only a blue Power main of the same size (a breaker, or a blue 15/s socket main), never a red
    # Lighting main (owner 2026-12-18)
    blue = [brk(h) for g, h, q in it if g == 'PWR'] + \
           ['15/s' for g, h, q in it if g == 'SOC' and h in ('Socket 15A 2 ช่อง', 'Socket 15A 24 Hr')]
    for g, h, q in brk_items:
        for _ in range(int(q or 1)):
            mains.append((brk(h), 5 if g == 'PWR' else 1))
            toks.append(brk(h))
    sets = [(h, q) for g, h, q in it if g == 'SET']
    d = day_list(e['date'])
    n24 = sum(int(q or 1) for g, h, q in it if g == 'SOC' and h == '24Hr. SOC KET')
    if n24:                           # Socket 24 Hrs. (green): counted per island, checked below
        WANT24[pname] = WANT24.get(pname, 0) + n24
    for g, h, q in it:
        if g == 'SOC' and h in ('Socket 15A 2 ช่อง', 'Socket 15A 24 Hr'):
            for _ in range(int(q or 1)):
                mains.append(('15/s', 5))
                toks.append('15/s')
    join = bool(sets) and len(sets) == 1 and int(sets[0][1] or 1) == 1 and brk(sets[0][0]) in blue
    if join:
        toks += ['+Set', d]
        SET_ON[pname] = brk(sets[0][0])
    elif sets:
        for h, q in sets:
            for _ in range(int(q or 1)):
                mains.append(('Set' + brk(h), 1))
                toks += ['Set' + brk(h), d]
    if mains:
        x = expect.setdefault(pname, {'mains': [], 'toks': [], 'box': B[pname]['box']})
        x['mains'] += mains
        x['toks'] += toks


def _plain_name(t):
    return t.plain_text() if t.dxftype() == 'MTEXT' else t.dxf.text


def plain(t):
    s = re.sub(r'\\[A-Za-z][^;\\]*;', '', t.text)
    return s.replace('{', '').replace('}', '')


def first_colour(t):
    m = re.match(r'\\C(\d+);', t.text)
    return int(m.group(1)) if m else None


from ezdxf import bbox as _bbox0  # noqa: E402
CABS = {}           # main distribution cabinets: name -> box
for _i in msp.query('INSERT'):
    if _i.dxf.name == 'MAIN_CABINET':
        _bb = _bbox0.extents([_i], fast=True)
        CABS['ตู้(%.1f,%.1f)' % (_i.dxf.insert.x, _i.dxf.insert.y)] = (_bb.extmin.x, _bb.extmin.y, _bb.extmax.x,
                                                                       _bb.extmax.y)


def _in_cab(x, y, pad=0.02):
    for name_, b in CABS.items():
        if b[0] - pad <= x <= b[2] + pad and b[1] - pad <= y <= b[3] + pad:
            return name_
    return None


LAY = ('ELE-POWER', 'ELE-LIGHTING', 'ELE-NCC')
texts = [t for t in msp.query('MTEXT TEXT') if t.dxf.layer in LAY and not _in_cab(t.dxf.insert.x, t.dxf.insert.y)]
circles = [c for c in msp.query('CIRCLE') if c.dxf.layer == 'ELE-MAIN']
lines = [((ln.dxf.start.x, ln.dxf.start.y), (ln.dxf.end.x, ln.dxf.end.y)) for ln in msp.query('LINE')
         if ln.dxf.layer == 'ELE-MAIN']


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


from ezdxf import bbox as _bbox  # noqa: E402

SOCK, SOCK_KIND = [], []    # sockets drawn after a "15/s" main: Socket 15Amp and Socket15A 24 Hrs. 2รู
for ins in msp.query('INSERT'):
    if ins.dxf.layer == 'ELE-SYMBOL' and ins.dxf.name in ('SOCKET_15A', 'SOCKET_15A_24H_2P'):
        bb = _bbox.extents([ins], fast=True)
        SOCK.append((bb.extmin.x, bb.extmin.y, bb.extmax.x, bb.extmax.y))
        SOCK_KIND.append(ins.dxf.name)


def group_green(t):
    """A green label that is an STD group's own main (not a green 15/s[24] of a 24 h socket)."""
    return (t.dxf.layer == 'ELE-NCC' or first_colour(t) in (3, 94)) and '[24]' not in plain(t)


def with_socket(b):
    """A "15/s" label and the Socket 15Amp symbol right after it are one main."""
    cy = (b[1] + b[3]) / 2
    for s_ in SOCK:
        if 0 <= s_[0] - b[2] < 0.2 and abs((s_[1] + s_[3]) / 2 - cy) < 0.12:
            return (b[0], b[1], s_[2], b[3]), s_
    return b, None


TB = [(t, tbox(t)) for t in texts]


def _contains_pt(b, x, y):
    return b[0] <= x <= b[2] and b[1] <= y <= b[3]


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


def owner_any(px, py):
    """Any booth on the plan: the smallest that contains the point, else the nearest."""
    boxes = {n: v['box'] for n, v in B.items() if v.get('box')}
    inside = [n for n, b in boxes.items() if dist_box(px, py, b) == 0]
    if inside:
        return min(inside, key=lambda n: (boxes[n][2] - boxes[n][0]) * (boxes[n][3] - boxes[n][1]))
    return min(boxes, key=lambda n: dist_box(px, py, boxes[n]))


SUB = {(round(x, 2), round(y, 2)): name for name, x, y, _ in PITS.read_pits(msp)[0]}
problems = []
got = {n: {'toks': [], 'mains': [], 'outside': []} for n in expect}

GREEN = []          # (text, box) of our own green mains: checked per STD group below
for t, b in TB:
    cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
    s = plain(t)
    if (t.dxf.layer == 'ELE-NCC' or first_colour(t) in (3, 94)) and first_colour(t) != 94:
        problems.append(['?', 'green main not in the dark green (ACI 94)', s, first_colour(t)])
    if s == '15/s[24]' and first_colour(t) == 94 and '\\C1;[24]' not in t.text:
        problems.append(['?', 'green 15/s[24] without a red [24]', t.text])
    if group_green(t):
        GREEN.append((t, b))
        continue
    n, inside = owner(cx, cy)
    if s == '15/s[24]' and first_colour(t) == 94:
        continue                      # green 24-hour main: checked per island below
    if re.search(r'[x×\*]\s*\d', s):
        problems.append([n, 'label with a multiplier', s])
    got[n]['toks'] += s.split()
    if not inside:
        got[n]['outside'].append(s)

# ---- the main lines: a comb tick at each main label, joined to one circle on a sub-pit dot ----
def on_seg(p, seg, tol=0.01):
    (ax, ay), (bx, by) = seg
    L2 = (bx - ax) ** 2 + (by - ay) ** 2
    t = 0 if L2 == 0 else max(0, min(1, ((p[0] - ax) * (bx - ax) + (p[1] - ay) * (by - ay)) / L2))
    return math.hypot(ax + t * (bx - ax) - p[0], ay + t * (by - ay) - p[1]) < tol


parent = list(range(len(lines)))


def find(i):
    while parent[i] != i:
        parent[i] = parent[parent[i]]
        i = parent[i]
    return i


for i, si in enumerate(lines):
    for j, sj in enumerate(lines):
        if i < j and (on_seg(si[0], sj) or on_seg(si[1], sj) or on_seg(sj[0], si) or on_seg(sj[1], si)):
            parent[find(i)] = find(j)

comp_pit = {}
for c in circles:
    key = (round(c.dxf.center.x, 2), round(c.dxf.center.y, 2))
    pit = SUB.get(key)
    if not pit:
        problems.append(['?', 'circle not on a sub-pit dot', key])
        continue
    r = c.dxf.radius
    for i, (a_, b_) in enumerate(lines):
        if any(abs(math.hypot(q[0] - c.dxf.center.x, q[1] - c.dxf.center.y) - r) < 0.02 for q in (a_, b_)):
            comp_pit.setdefault(find(i), set()).add(pit)

for i, (a_, b_) in enumerate(lines):      # a line ending on a cabinet
    for q in (a_, b_):
        cab = _in_cab(*q)
        if cab:
            comp_pit.setdefault(find(i), set()).add(cab)
for cab in CABS:
    if not any(cab in v for v in comp_pit.values()):
        problems.append([cab, 'cabinet with no main'])

pit_booths = {}
green_got = []
PIT_MAINS = {}      # sub-pit -> every main label joined to it
MAIN_BOXES = []     # (box, booth) of every main label (not a green STD group main)
GOT24 = []          # booth of every green 15/s[24] main
for t, b in TB:
    b, _ = with_socket(b)
    cy = (b[1] + b[3]) / 2
    ticks = [i for i, (a_, b_) in enumerate(lines) if abs(a_[1] - b_[1]) < 1e-6 and abs(a_[1] - cy) < 0.08
             and any(abs(q[0] - b[0]) < 0.12 or abs(q[0] - b[2]) < 0.12 for q in (a_, b_))]
    if not ticks:
        continue                      # "+Set 22,23" or a dates row: not a main
    n, _ = owner((b[0] + b[2]) / 2, cy)
    pits_ = comp_pit.get(find(ticks[0]), set())
    if group_green(t):
        if len(pits_) == 1:
            green_got.append((plain(t), (b[0] + b[2]) / 2, cy, next(iter(pits_))))
            PIT_MAINS.setdefault(next(iter(pits_)), []).append(plain(t))
        else:
            problems.append(['?', 'green main not joined to exactly one pit', plain(t), sorted(pits_)])
        continue
    if len(pits_) != 1:
        problems.append([n, 'main label not joined to exactly one pit', plain(t), sorted(pits_)])
        continue
    pit = next(iter(pits_))
    PIT_MAINS.setdefault(pit, []).append(plain(t))
    MAIN_BOXES.append((b, n, plain(t), first_colour(t)))
    if plain(t) == '15/s[24]' and first_colour(t) == 94:
        GOT24.append(owner_any((b[0] + b[2]) / 2, cy))
        continue
    pit_booths.setdefault(pit, set()).add(n)
    head = plain(t).split()[0]
    got[n]['mains'].append((head, first_colour(t), pit, 0))

# ---- nothing may cover a pit dot or a booth name (owner, 2026-12-18) ----
DOTS = {(round(c.dxf.center.x, 3), round(c.dxf.center.y, 3)) for c in msp.query('CIRCLE')
        if c.dxf.layer == PITS.PIT_LAYER and c.dxf.radius < 0.2}
ele_boxes = [(plain(t), b) for t, b in TB]
for e in msp.query('INSERT MTEXT'):
    if e.dxf.layer == 'ELE-SYMBOL':
        bb = _bbox.extents([e], fast=True) if e.dxftype() == 'INSERT' else None
        if e.dxftype() == 'MTEXT':
            ele_boxes.append((plain(e), tbox(e)))
        elif bb.has_data:
            ele_boxes.append((e.dxf.name, (bb.extmin.x, bb.extmin.y, bb.extmax.x, bb.extmax.y)))
names = []
for t in msp.query('TEXT MTEXT'):
    if t.dxf.layer != 'เลขบูธ':
        continue
    bb = _bbox.extents([t], fast=False)
    if not bb.has_data:
        continue
    x0, x1 = bb.extmin.x, bb.extmax.x
    if t.dxftype() == 'MTEXT' and (t.dxf.get('width', 0) or 0) > 0 and re.search(r'\\pxqc;|\\pqc;', t.text):
        w, ap = t.dxf.width, t.dxf.get('attachment_point', 1)
        cx = t.dxf.insert.x + (w / 2 if ap % 3 == 1 else (0 if ap % 3 == 2 else -w / 2))
        mw = min(x1 - x0, w)
        x0, x1 = cx - mw / 2, cx + mw / 2
    names.append((t.plain_text() if t.dxftype() == 'MTEXT' else t.dxf.text, (x0, bb.extmin.y, x1, bb.extmax.y)))
for what, b in ele_boxes:
    for x, y in DOTS:
        if dist_box(x, y, b) < 0.1:
            problems.append(['?', 'equipment on a pit dot', what, (round(x, 2), round(y, 2))])
    for nm, nb in names:
        if b[0] < nb[2] - 0.02 and nb[0] + 0.02 < b[2] and b[1] < nb[3] - 0.02 and nb[1] + 0.02 < b[3]:
            problems.append(['?', 'equipment on a booth name', what, nm])
# ---- Socket 15Amp is a main: blue "15/s" + its symbol, ticked and joined to a pit (owner, 2026-12-18) ----
want_soc = Counter()
for e in E:
    pname = ALIAS.get(e['booth'], e['booth'])
    if pname in B and B[pname].get('box'):
        for g, h, q in e['items']:
            if g == 'SOC' and h in ('Socket 15A 2 ช่อง', 'Socket 15A 24 Hr'):
                want_soc[(pname, 'SOCKET_15A' if h == 'Socket 15A 2 ช่อง' else 'SOCKET_15A_24H_2P')] += int(q or 1)
soc_txt = [b for t, b in TB if t.dxf.layer == 'ELE-POWER' and plain(t) == '15/s']
got_soc = Counter()
soc_booths = {n for n, _ in want_soc}
for (x0, y0, x1, y1), kind in zip(SOCK, SOCK_KIND):
    cy, cx_ = (y0 + y1) / 2, (x0 + x1) / 2
    hit = [b for b in soc_txt if 0 <= x0 - b[2] < 0.2 and abs((b[1] + b[3]) / 2 - cy) < 0.12]
    bn = [n for n, v in B.items() if v.get('box') and _contains_pt(v['box'], cx_, cy)]
    if bn:
        bn = min(bn, key=lambda n: (B[n]['box'][2] - B[n]['box'][0]) * (B[n]['box'][3] - B[n]['box'][1]))
    else:                             # put just outside its booth (no room inside): the nearest booth with sockets
        bn = min(soc_booths, key=lambda n: dist_box(cx_, cy, B[n]['box']))
        if dist_box(cx_, cy, B[bn]['box']) > 1.5:
            bn = '?'
    got_soc[(bn, kind)] += 1
    if not hit:
        problems.append([bn, kind + ' without a blue "15/s" main before it', (round(x0, 2), round(cy, 2))])
# ---- Socket 24 Hrs. (5A, green): its symbol in each booth that has it (owner 2026-12-18) ----
got24sym = Counter()
for ins in msp.query('INSERT'):
    if ins.dxf.name == 'SOCKET_24H':
        bb = _bbox.extents([ins])
        got24sym[owner_any((bb.extmin.x + bb.extmax.x) / 2, (bb.extmin.y + bb.extmax.y) / 2)] += 1
want24sym = Counter({n: 1 for n in WANT24})
if got24sym != want24sym:
    problems.append(['?', 'Socket 24 Hrs. symbols per booth', dict(want24sym - got24sym), 'extra', dict(got24sym - want24sym)])
for n in set(want_soc) | set(got_soc):
    if want_soc[n] != got_soc[n]:
        problems.append([n, 'socket count', want_soc[n], got_soc[n]])

# ---- our own green mains: one group = STD booths with STD items that touch (own grouping, not draw_ele's) ----
std = {}
for e in E:
    pname = ALIAS.get(e['booth'], e['booth'])
    # a blank status with STD items counts as STD (owner 2026-12-19)
    if e['status'] in ('STD', None) and pname in B and B[pname].get('box') and any(g == 'STD' and q for g, _, q in e['items']):
        std[pname] = B[pname]['box']


def touch(a, b):
    ox, oy = min(a[2], b[2]) - max(a[0], b[0]), min(a[3], b[3]) - max(a[1], b[1])
    return ((abs(a[2] - b[0]) < 0.05 or abs(b[2] - a[0]) < 0.05) and oy > 0.1) or \
           ((abs(a[3] - b[1]) < 0.05 or abs(b[3] - a[1]) < 0.05) and ox > 0.1)


grp_of = {n: {n} for n in std}
for a in std:
    for b_ in std:
        if a < b_ and touch(std[a], std[b_]) and grp_of[a] is not grp_of[b_]:
            merged = grp_of[a] | grp_of[b_]
            for n in merged:
                grp_of[n] = merged
groups = {frozenset(g) for g in grp_of.values()}
# raw-space booths (R) with our equipment: their own green 15/s, or 30/s with more than 3 plugs (owner 2026-12-19)
RAW = {}
for e in E:
    pname = ALIAS.get(e['booth'], e['booth'])
    blank = e['status'] is None and not any(g == 'STD' and q for g, _, q in e['items'])   # treated like R (owner)
    if not (e['status'] == 'R' or blank) or pname not in B or not B[pname].get('box'):
        continue
    plugs = sum(int(q or 1) for g, h, q in e['items'] if (g, h) == ('SOC', '5A SOC KET') or
                (g == 'LIGHT' and h.startswith('Socket No Fuse')))
    ours = sum(int(q or 1) for g, h, q in e['items'] if g in ('LIGHT', 'CN')) + \
        sum(int(q or 1) for g, h, q in e['items'] if (g, h) == ('SOC', '5A SOC KET'))
    if ours:
        RAW[pname] = '30/s' if plugs > 3 else '15/s'
raw_got = {n: [] for n in RAW}
green_by_group = {g: [] for g in groups}
for txt, x, y, pit in green_got:
    raw = [n for n in RAW if _contains_pt(B[n]['box'], x, y)]
    if raw:
        raw_got[raw[0]].append(txt)
        continue
    inside = [g for g in groups if any(_contains_pt(std[n], x, y) for n in g)]
    if len(inside) != 1:
        problems.append(['?', 'green main not inside an STD group booth', txt, (round(x, 2), round(y, 2))])
        continue
    green_by_group[inside[0]].append(txt)
for g in groups:
    want = ['15/s', '30/s'] if len(g) > 3 else ['30/s']
    if sorted(green_by_group[g]) != want:
        problems.append([sorted(g)[0], 'green mains of STD group (%d booths)' % len(g), want, sorted(green_by_group[g])])
for n, want in RAW.items():
    if raw_got[n] != [want]:
        problems.append([n, 'green main of a raw-space booth with our equipment', [want], raw_got[n]])
# ---- green 24-hour sockets: one green 15/s[24] per island of touching STD booths for up to 3 sockets, one per 3
# above that (owner 2026-12-18), drawn in a booth of the island that has them ----
unit = {}
for n in WANT24:
    unit[n] = frozenset(grp_of[n]) if n in grp_of else frozenset([n])
want_u, got_u = Counter(), Counter()
for n, c in WANT24.items():
    want_u[unit[n]] += c
for n in GOT24:
    u = unit.get(n)
    if u is None:
        problems.append([n, 'green 15/s[24] in a booth without green 24-hour sockets'])
        continue
    got_u[u] += 1
for u, c in want_u.items():
    if got_u[u] != -(-c // 3):
        problems.append([sorted(u)[0], 'green 15/s[24] mains for %d sockets in the island' % c, -(-c // 3), got_u[u]])

# ---- "+Set dd" sits right under one of the booth's mains (owner 2026-12-18) ----
n_set = 0
for t, b in TB:
    if not plain(t).startswith('+Set'):
        continue
    n_set += 1
    # under the main: left-aligned (comb on the left, row indented) or right-aligned (comb on the right)
    above = sorted((mb[1] - b[3], mn, txt, col) for mb, mn, txt, col in MAIN_BOXES if -0.02 <= mb[1] - b[3] < 0.35
                   and (mb[0] - 0.02 <= b[0] < mb[0] + 0.4 or abs(mb[2] - b[2]) < 0.6))
    if above and (above[0][3] != 5 or above[0][2] != SET_ON.get(above[0][1])):
        problems.append([above[0][1], '+Set under a main that is not a blue Power main of its size', above[0][2],
                         above[0][3], SET_ON.get(above[0][1])])
    if not above:
        problems.append([owner((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)[0], '+Set not right under a main', plain(t)])

# ---- a sub-pit feeds at most 5 mains, and (big mains, owner confirmed) at most 200 A; a cabinet 5 mains, 90 A ----
for pit, labels in PIT_MAINS.items():
    amps = sum(int(re.search(r'(\d+)/', x).group(1)) for x in labels if re.search(r'(\d+)/', x))
    if len(labels) > 5 or amps > (90 if pit in CABS else 200):
        problems.append([pit, 'sub-pit or cabinet over its mains / amps', len(labels), amps, labels])

# ---- hall partitions (owner 2026-12-19): no main line crosses one; a pit behind one is never used ----
PART = []


def _walk(e, depth):
    for v in e.virtual_entities():
        if v.dxftype() == 'INSERT' and depth < 3:
            _walk(v, depth + 1)
        elif v.dxftype() == 'LINE':
            a, b = v.dxf.start, v.dxf.end
            if math.hypot(a.x - b.x, a.y - b.y) > 10:
                PART.append(((a.x, a.y), (b.x, b.y)))


for _i in msp.query('INSERT'):
    if 'partition' in _i.dxf.layer.lower():
        _walk(_i, 0)


def _x(p, q, a, b):
    o = lambda u, v, w: (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0])
    return o(p, q, a) * o(p, q, b) < 0 and o(a, b, p) * o(a, b, q) < 0


for a_, b_ in lines:
    if any(_x(a_, b_, pa, pb) for pa, pb in PART):
        problems.append(['?', 'main line crosses a hall partition', a_, b_])

# ---- a main goes up a pit inside its own booth; a pit outside only when the booth has none inside (owner
# 2026-12-19) ----
SUBXY = {name: (x, y) for (x, y), name in [((k[0], k[1]), v) for k, v in SUB.items()]}
n_cab = 0
for t, b in TB:
    b, _ = with_socket(b)
    cy = (b[1] + b[3]) / 2
    ticks = [i for i, (a_, b_) in enumerate(lines) if abs(a_[1] - b_[1]) < 1e-6 and abs(a_[1] - cy) < 0.08
             and any(abs(q[0] - b[0]) < 0.12 or abs(q[0] - b[2]) < 0.12 for q in (a_, b_))]
    pits_ = comp_pit.get(find(ticks[0]), set()) if ticks else set()
    if len(pits_) != 1:
        continue
    pit = next(iter(pits_))
    n = owner_any((b[0] + b[2]) / 2, cy)
    box = B[n]['box']
    inside = [p for p, (x, y) in SUBXY.items() if _contains_pt(box, x, y)]
    if pit in CABS:
        n_cab += 1
        if inside:
            problems.append([n, 'main from a cabinet although the booth has a pit inside', plain(t), inside[:3]])
        continue
    if inside and pit not in inside:
        problems.append([n, 'main up a pit outside the booth although it has a pit inside', plain(t), pit,
                         inside[:3]])

if len(green_got) != len(GREEN):
    problems.append(['?', 'green labels that are not mains', len(GREEN) - len(green_got)])
# ---- symbols: the bright green of the legend is drawn dark green (owner, 2026-12-18) ----
from ezdxf import colors as _colors  # noqa: E402
_bright = _colors.rgb2int((55, 221, 0))
used = {i.dxf.name for i in msp.query('INSERT') if i.dxf.layer == 'ELE-SYMBOL'}
bright_left = sorted(n for n in used if any(e.dxf.get('true_color') == _bright for e in doc.blocks[n]))
if bright_left:
    problems.append(['?', 'symbols still bright green', bright_left])

# ---- booths with an installation drawing: red frame and red name (owner, 2026-12-18) ----
design = sorted({ALIAS.get(e['booth'], e['booth']) for e in E if e.get('util') == 'ü'
                 and ALIAS.get(e['booth'], e['booth']) in B and B[ALIAS.get(e['booth'], e['booth'])].get('box')})
frames = [p_ for p_ in msp.query('LWPOLYLINE') if p_.dxf.layer == 'ELE-DESIGN']
fboxes = []
for p_ in frames:
    pts = [(v[0], v[1]) for v in p_.get_points()]
    fboxes.append((min(x for x, _ in pts), min(y for _, y in pts), max(x for x, _ in pts), max(y for _, y in pts)))
if frames and any(doc.layers.get('ELE-DESIGN').dxf.color != 1 or p_.dxf.get('color', 256) not in (1, 256) for p_ in frames):
    problems.append(['?', 'design frame not red'])
for n in design:
    bx = B[n]['box']
    if not any(all(abs(f[i] - bx[i]) < 0.01 for i in range(4)) for f in fboxes):
        problems.append([n, 'installation drawing but no red frame'])
for f in fboxes:
    if not any(all(abs(f[i] - B[n]['box'][i]) < 0.01 for i in range(4)) for n in design):
        problems.append(['?', 'red frame on a booth without an installation drawing', [round(v, 2) for v in f]])
red_names = 0
for t in msp.query('TEXT MTEXT'):
    if t.dxf.layer != 'เลขบูธ':
        continue
    bb = _bbox.extents([t], fast=True)
    if not bb.has_data:
        continue
    cx, cy = (bb.extmin.x + bb.extmax.x) / 2, (bb.extmin.y + bb.extmax.y) / 2
    if t.dxftype() == 'MTEXT' and (t.dxf.get('width', 0) or 0) > 0 and re.search(r'\\pxqc;|\\pqc;', t.text):
        w, ap = t.dxf.width, t.dxf.get('attachment_point', 1)    # centred in its column: the column's middle
        cx = t.dxf.insert.x + (w / 2 if ap % 3 == 1 else (0 if ap % 3 == 2 else -w / 2))
    inside = [n for n, v in B.items() if v.get('box') and _contains_pt(v['box'], cx, cy)]
    own = min(inside, key=lambda n: (B[n]['box'][2] - B[n]['box'][0]) * (B[n]['box'][3] - B[n]['box'][1])) if inside else None
    is_red = t.dxf.get('color', 256) == 1
    red_names += is_red
    if own in design and not is_red:
        problems.append([own, 'installation drawing but the name is not red', _plain_name(t)])
    if is_red and own not in design:
        problems.append([own, 'red name on a booth without an installation drawing', _plain_name(t)])

# ---- STD fills by the Status column and the STD columns (owner 2026-12-18/19) ----
# yellow: ฟลู 2 ปลั๊ก 1 (3x3), ฟลู 4 ปลั๊ก 2 (3x6), ฟลู 6 ปลั๊ก 3 (3x9); light blue: ฟลู 1 ปลั๊ก 1 (2x2); R: none
FILL_RGB = {(247, 245, 176): 'yellow', (189, 228, 250): 'blue'}
fill_got = {}
for h in msp.query('HATCH'):
    if h.dxf.layer != 'ELE-STD-FILL':
        continue
    pts = [(v[0], v[1]) for p_ in h.paths for v in getattr(p_, 'vertices', [])]
    if not pts:
        continue
    fb = (min(x for x, _ in pts), min(y for _, y in pts), max(x for x, _ in pts), max(y for _, y in pts))
    hit = [n for n, v in B.items() if v.get('box') and all(abs(fb[i] - v['box'][i]) < 0.01 for i in range(4))]
    rgb = h.rgb if h.has_dxf_attrib('true_color') else None
    if len(hit) > 1:    # boxes that are the same (a booth and an area label box): the one with an ELE row
        hit = [n for n in hit if any(ALIAS.get(e['booth'], e['booth']) == n for e in E)] or hit
    if len(hit) != 1:
        problems.append(['?', 'fill not on exactly one booth', [round(v, 2) for v in fb], hit])
    fill_got.setdefault(hit[0] if hit else '?', []).append(FILL_RGB.get(tuple(rgb) if rgb else None, str(rgb)))
fill_want = {}
for e in E:
    pname = ALIAS.get(e['booth'], e['booth'])
    if pname not in B or not B[pname].get('box'):
        continue
    std = {h: (q or 0) for g, h, q in e['items'] if g == 'STD'}
    flu, soc = std.get('FLU 14W', 0), std.get('5A SOC KET', 0) + std.get('15A SOC KET', 0)
    if e['status'] == 'R' or not any(std.values()):
        want = None
    elif (flu, soc) in ((2, 1), (4, 2), (6, 3)):
        want = 'yellow'
    elif (flu, soc) == (1, 1):
        want = 'blue'
    else:
        want = 'ask'
    fill_want[pname] = want
for n in sorted(set(fill_want) | set(fill_got)):
    w, g = fill_want.get(n), fill_got.get(n, [])
    if w == 'ask':
        if g:
            problems.append([n, 'fill drawn for an STD mix the owner has not decided', g])
    elif (w is None and g) or (w and g != [w]):
        problems.append([n, 'booth fill', w, g])

# ---- main lines must not lie on the booth grid lines (owner 2026-12-19: "เมนยังทับเส้นกริด") ----
WALLS = []
for e in msp:
    if e.dxf.layer not in ('2x2', '3x3'):
        continue
    if e.dxftype() == 'LINE':
        WALLS.append(((e.dxf.start.x, e.dxf.start.y), (e.dxf.end.x, e.dxf.end.y)))
    elif e.dxftype() == 'LWPOLYLINE':
        _pts = [(p_[0], p_[1]) for p_ in e.get_points()]
        if e.closed:
            _pts.append(_pts[0])
        WALLS += list(zip(_pts, _pts[1:]))
on_grid = 0
for a_, b_ in lines:
    run_ = 0.0
    for p_, q_ in WALLS:
        if abs(a_[0] - b_[0]) < 1e-6 and abs(p_[0] - q_[0]) < 1e-6 and abs(a_[0] - p_[0]) < 0.06:
            run_ = max(run_, min(max(a_[1], b_[1]), max(p_[1], q_[1])) - max(min(a_[1], b_[1]), min(p_[1], q_[1])))
        if abs(a_[1] - b_[1]) < 1e-6 and abs(p_[1] - q_[1]) < 1e-6 and abs(a_[1] - p_[1]) < 0.06:
            run_ = max(run_, min(max(a_[0], b_[0]), max(p_[0], q_[0])) - max(min(a_[0], b_[0]), min(p_[0], q_[0])))
    if run_ > 0.5:
        on_grid += 1
        problems.append(['?', 'main line on a booth grid line', round(run_, 2), [round(v, 2) for v in a_ + b_]])

dims = len(msp.query('DIMENSION'))
if dims:
    problems.append(['?', 'dimensions left on the plan', dims])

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
      'pits used', len(circles), 'shared by several booths', {p: sorted(b) for p, b in pit_booths.items() if len(b) > 1},
      'dimensions', dims, 'socket 15A with 15/s', sum(got_soc.values()),
      'design frames', len(fboxes), 'of', len(design), 'red names', red_names,
      'STD groups', len(groups), 'green mains', len(green_got), 'green 24h islands', len(want_u),
      '+Set', n_set, 'Socket 24 Hrs. symbols', sum(got24sym.values()), 'busiest pit', max((len(v), k) for k, v in PIT_MAINS.items()),
      'cabinets', len(CABS), 'mains from cabinets', n_cab, 'raw-space green', {n: raw_got[n] for n in RAW},
      'partition lines', len(PART), 'fills', dict(Counter(v for vs in fill_got.values() for v in vs)), 'problems', len(problems))
for p in problems:
    print(p)
