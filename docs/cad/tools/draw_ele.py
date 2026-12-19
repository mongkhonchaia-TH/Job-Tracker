"""Draw an ELE Summary onto the event plan DXF.

usage: draw_ele.py plan.dxf booths.json ele.json out.dxf report.json
Rules (owner, 2026-12-16/18): see docs/floor-plan-holes.md, "ELE Summary".
"""
import sys, json, re, math
import ezdxf
from ezdxf import bbox
from ezdxf.enums import MTextEntityAlignment as MA
sys.path.insert(0, __import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), '..'))
sys.path.insert(0, __import__('os').path.dirname(__import__('os').path.abspath(__file__)))
import make_symbol_blocks as SB
import pits as PITS

src, bjson, ejson, out, rjson = sys.argv[1:6]
doc = ezdxf.readfile(src)
msp = doc.modelspace()
# small things already on the plan (pillars, fire-hose cabinets): labels put in the aisle keep off them
PLAN_SMALL = []
for _ins in msp.query('INSERT'):
    _bb = bbox.extents([_ins], fast=True)
    if _bb.has_data and math.hypot(_bb.extmax.x - _bb.extmin.x, _bb.extmax.y - _bb.extmin.y) < 3.0:
        PLAN_SMALL.append((_bb.extmin.x, _bb.extmin.y, _bb.extmax.x, _bb.extmax.y))
SB.add_blocks(doc)
B = json.load(open(bjson))
E = json.load(open(ejson))

# ---------------- layers, style, colours ----------------
NCC_ACI = 94        # our own mains: dark green (0,127,0), easy to read on white and on the fills (owner 2026-12-18)
for name, aci in [('ELE-STD-FILL', 7), ('ELE-SYMBOL', NCC_ACI), ('ELE-POWER', 5), ('ELE-LIGHTING', 1),
                  ('ELE-MAIN', 5), ('ELE-NCC', NCC_ACI), ('ELE-DESIGN', 1), ('ELE-CABINET', 1)]:
    if name not in doc.layers:
        doc.layers.add(name, color=aci)
doc.layers.get('ELE-MAIN').dxf.lineweight = 35      # main lines: blue, 0.35 mm, as on the owner's plans
doc.layers.get('ELE-DESIGN').dxf.lineweight = -3    # red frame of a booth with an installation drawing: the same
#   line width as the booth outlines (Default), only red (owner 2026-12-19)

# the symbols' bright green (as on the owner's legend) becomes the same dark green as our mains, easier to read
# when printed (owner 2026-12-18)
from ezdxf import colors as _colors
_BRIGHT, _DARK = _colors.rgb2int((55, 221, 0)), _colors.rgb2int((0, 127, 0))
GREEN_RECOLOURED = 0
for _name, *_ in SB.REGIONS:
    for _e in doc.blocks[_name]:
        if _e.dxf.get('true_color') == _BRIGHT:
            _e.dxf.true_color = _DARK
            GREEN_RECOLOURED += 1

# ---------------- no dimensions on the plan (owner, 2026-12-18: "เอาระยะที่วัดระยะห่างของบูธออก") ----------------
dims_removed = 0
for e in list(msp.query('DIMENSION ARC_DIMENSION')):
    msp.delete_entity(e)
    dims_removed += 1
if 'ELE_ARIAL' not in doc.styles:
    doc.styles.add('ELE_ARIAL', font='arial.ttf')
if 'ELE_TAHOMA' not in doc.styles:
    doc.styles.add('ELE_TAHOMA', font='tahoma.ttf')     # Thai + Latin, for names with Thai letters

# ---------------- booth-name layer: drop the size texts, one formal font (owner, 2026-12-18) ----------------
NAME_LAYER = 'เลขบูธ'
SIZE_RE = re.compile(r'^\s*\d+(\.\d+)?\s*[xX×*]\s*\d+(\.\d+)?\s*(m)?\s*(\n\s*\d+(\.\d+)?\s*sq\.?\s*m\.?)?\s*$')
THAI_RE = re.compile('[\u0E00-\u0E7F]')
FONT_CODE_RE = re.compile(r'\\[fF][^;]*;')


def _plain(e):
    return e.plain_text() if e.dxftype() == 'MTEXT' else e.dxf.text


sizes_removed = restyled = 0
for e in list(msp.query('TEXT MTEXT')):
    if e.dxf.layer != NAME_LAYER:
        continue
    t = _plain(e)
    if SIZE_RE.match(t):                       # "2x2", "6X6 m / 36 sq.m", ...
        msp.delete_entity(e); sizes_removed += 1
        continue
    if e.dxftype() == 'MTEXT':
        e.text = FONT_CODE_RE.sub('', e.text)  # inline fonts such as Cordia New
    e.dxf.style = 'ELE_TAHOMA' if THAI_RE.search(t) else 'ELE_ARIAL'
    restyled += 1

YELLOW = (247, 245, 176)    # legend "STD ฟลู2ปลั๊ก1" fill, read from docs/cad/symbol-legend.pdf
BLUE = (189, 228, 250)      # light blue for STD ฟลู1ปลั๊ก1 (not on the legend; chosen, to be confirmed)

# central-area names: ELE name -> plan name
ALIAS = {
    'Coffee X Rice Stage': 'COFFEE X RICE  | SATGE',
    'SCATH': 'BY SCATH',
    'New Rice For All': 'NEW RICE FOR ALL',
    'LAB น้ำพริกลองเผ็ด DIY': 'LAB น้ำพริก ลองเผ็ดDIY',
    'Sauce ซิ่ง Bar': 'Sauceซิ่ง Bar',
    'Khaopraneat Platfrm': 'Khaopraneat | Platform',
    'CUP Taster / Latte Art/ Coffee Roasting': 'LATTE ART',
    'ห้องซักล้าง 1': 'ห้องซักล้าง',      # upper room on the plan (both rooms order the same: 1 basin)
    'ห้องซักล้าง 2': 'ห้องซักล้าง #2',
}

# Sizes for printing at 1:200 on A3 (1 m = 5 mm on paper), owner 2026-12-18: "not too small, not too big".
S = 0.085           # block scale: CE circle radius 3.0 on the legend -> 0.26 m (circle 2.6 mm on paper)
TH = 0.28           # quantity numbers: 1.4 mm capitals on paper
LH = 0.38           # breaker labels: 1.9 mm on paper (owner 2026-12-18: "a little bigger" than 1.6 mm)
SYM_ZOOM = {'WD_SINK': 1.6, 'WD_SUPPLY': 1.6}   # water symbols drawn bigger, easier to see (owner 2026-12-18)
K_STEPS = [1.0, 0.92, 0.85, 0.8]   # allowed shrink when a booth is crowded; never below 0.8

BLOCK_OF = {
    ('SOC', '5A SOC KET'): 'SOCKET_5A',
    ('SOC', '24Hr. SOC KET'): 'SOCKET_24H',
    ('SOC', 'Socket 15A 2 ช่อง'): 'SOCKET_15A',
    ('SOC', 'Socket 15A 24 Hr'): 'SOCKET_15A_24H_2P',
    ('LIGHT', 'DOW LIG 7W'): 'DOWN_LIGHT',
    ('LIGHT', 'FLU 14W 1.2m'): 'FLUORESCENT',
    ('LIGHT', 'Flood Light 50W'): 'FLOODLIGHT_50',
    ('LIGHT', 'Flood Light 100W'): 'FLOODLIGHT_100',
    ('LIGHT', 'Socket No Fuse 2 ช่อง'): 'SOCKET_15A_NOFUSE',
    ('LIGHT', 'Socket No Fuse 1 ช่อง'): 'SOCKET_15A_NOFUSE',
    ('LIGHT', 'S.P. HALO 4W'): 'HALOGEN_15',
    ('WATER', 'Water 13mm'): 'WD_SUPPLY',
    ('WATER', 'Water 25mm'): 'WD_SUPPLY',
    ('WATER', 'Water 13mm Basin'): 'WD_SINK',
}
NUM_ACI = {'SOCKET_15A': 5, 'SOCKET_15A_NOFUSE': 5, 'SOCKET_15A_24H_2P': 5, 'COMPRESSED_AIR': 5, 'WD_SUPPLY': 7, 'WD_SINK': 7}

# block extents (block coordinates, relative to base point)
BEXT = {}
for name, *_ in SB.REGIONS:
    bb = bbox.extents(doc.blocks[name], fast=True)
    BEXT[name] = (bb.extmin.x, bb.extmin.y, bb.extmax.x, bb.extmax.y)


def days(s):
    """'22-23,27/12/26 / ปูพรม' -> '22,23,27'.  Returns None if no date is found."""
    if s is None:
        return None
    s = str(s)
    # typo seen in the sheet: '22-23,2712/26' means '22-23,27/12/26'
    s = re.sub(r'(\d{2})12/(26|2026|2569)\b', r'\1/12/\2', s)
    m = re.match(r'(\d{4})-(\d{2})-(\d{2})', s)
    if m:
        return str(int(m.group(3)))
    out = []
    for part in re.findall(r'(\d{1,2}(?:\s*-\s*\d{1,2})?(?:\s*,\s*\d{1,2}(?:\s*-\s*\d{1,2})?)*)\s*/\s*12\s*/\s*(?:26|2026|2569)', s):
        for chunk in part.split(','):
            chunk = chunk.strip()
            if '-' in chunk:
                a, b = [int(v) for v in chunk.split('-')]
                out += list(range(a, b + 1))
            elif chunk:
                out.append(int(chunk))
    out = sorted(dict.fromkeys(out))
    return ','.join(str(v) for v in out) if out else None


def breaker(header):
    """'30A 220V S.P.' -> '30/s', '15A 220V 24 Hrs.' -> ('15/s', True)."""
    amps = re.match(r'(\d+)A', header).group(1)
    phase = '/T' if '380' in header else '/s'
    return amps + phase, '24' in header


def colour_note(note):
    n = str(note or '')
    if 'เหลือง' in n:
        return 'warm'
    return 'white'


report = {'drawn': [], 'not_on_plan': [], 'no_symbol': [], 'notes': [], 'mains': [], 'fill': {'yellow': [], 'blue': [], 'none_asked': [], 'blank_status_ask': []}}
fills = []


def add_fill(box, rgb):
    x0, y0, x1, y1 = box
    h = msp.add_hatch(dxfattribs={'layer': 'ELE-STD-FILL'})
    h.set_solid_fill(color=7, style=0, rgb=rgb)
    h.paths.add_polyline_path([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], is_closed=True)
    msp.entity_space.remove(h)
    msp.entity_space.insert(0, h)
    fills.append(h)


from ezdxf.fonts import fonts as _fonts
# Liberation Sans has the same letter widths as Arial; use it when Arial itself is not installed.
_ARIAL = _fonts.make_font('arial.ttf' if _fonts.font_manager.has_font('arial.ttf') else 'LiberationSans-Regular.ttf', 1.0)


_THAI_FONT = _fonts.make_font('tahoma.ttf' if _fonts.font_manager.has_font('tahoma.ttf') else 'Loma.otf', 1.0)


def text_w_thai(s, h):
    return _THAI_FONT.text_width(s) * h * 1.05


def text_w(s, h):
    return _ARIAL.text_width(s) * h * 1.03


CENTRED_RE = re.compile(r'\\pxqc;|\\pqc;|\\pxq[c];')


def _column_centre_x(e):
    """x of the middle of an MTEXT column, from its insert point, width and attachment."""
    w = e.dxf.get('width', 0) or 0
    ap = e.dxf.get('attachment_point', 1)
    x = e.dxf.insert.x
    return x + w / 2 if ap % 3 == 1 else (x if ap % 3 == 2 else x - w / 2)


def _true_box(e):
    """[x0, y0, x1, y1] of a name text.  ezdxf's bbox puts a centred paragraph (\\pxqc) at the column's left
    edge; move it to the middle of the column, where AutoCAD draws it."""
    b = bbox.extents([e], fast=False)
    if not b.has_data:
        return None
    x0, y0, x1, y1 = b.extmin.x, b.extmin.y, b.extmax.x, b.extmax.y
    if e.dxftype() == 'MTEXT':
        w = e.dxf.get('width', 0) or 0
        mw = x1 - x0
        if w > 0 and mw <= w + 1e-6 and CENTRED_RE.search(e.text):
            c = _column_centre_x(e)
            x0, x1 = c - mw / 2, c + mw / 2
    return [x0, y0, x1, y1]


def _wrapped_boxes():
    """MTEXT on the booth-name layer wraps inside its column width, so a name such as
    'Khaopraneat Platform' can take more lines on screen.  ezdxf's bbox ignores the wrap;
    grow each box to the wrapped line count.  Returns [x0, y0, x1, y1] of every name text on the plan
    as it is now (size texts removed, fonts changed)."""
    out = []
    for e in msp.query('TEXT MTEXT'):
        if e.dxf.layer != NAME_LAYER:
            continue
        is_m = e.dxftype() == 'MTEXT'
        w = (e.dxf.get('width', 0) or 0) if is_m else 0
        h = e.dxf.char_height if is_m else e.dxf.height
        try:
            tb0 = _true_box(e)
        except Exception:
            continue
        if not tb0:
            continue
        paras = _plain(e).split('\n')
        tw = text_w_thai if THAI_RE.search(_plain(e)) else text_w
        n0 = len(paras)
        n = 0
        for para in paras:
            if w <= 0:
                n += 1
                continue
            lines, cur = 1, ''
            for word in para.split():
                t = (cur + ' ' + word).strip()
                if cur and tw(t, h) > w:
                    lines, cur = lines + 1, word
                else:
                    cur = t
            n += lines
        x0, y0, x1, y1 = tb0
        if n > n0:
            dh = (y1 - y0) * (n / n0 - 1)
            ap = e.dxf.get('attachment_point', 1) if is_m else 7
            if ap <= 3:
                y0 -= dh
            elif ap <= 6:
                y0 -= dh / 2; y1 += dh / 2
            else:
                y1 += dh
            cx = (x0 + x1) / 2
            x0, x1 = min(x0, cx - w / 2), max(x1, cx + w / 2)
        out.append([x0, y0, x1, y1])
    return out


def _fit_names_to_booths():
    """Arial/Tahoma are wider than Cordia New: shrink a name that no longer fits across its booth."""
    boxes = [v['box'] for v in B.values() if v.get('box')]
    shrunk = []
    for e in msp.query('TEXT MTEXT'):
        if e.dxf.layer != NAME_LAYER:
            continue
        is_m = e.dxftype() == 'MTEXT'
        try:
            tb0 = _true_box(e)
        except Exception:
            continue
        if not tb0:
            continue
        px, py = (tb0[0] + tb0[2]) / 2, (tb0[1] + tb0[3]) / 2        # the name's real middle
        inside = [b for b in boxes if b[0] <= px <= b[2] and b[1] <= py <= b[3]]
        if not inside:
            continue
        b = min(inside, key=lambda r: (r[2] - r[0]) * (r[3] - r[1]))
        avail = (b[2] - b[0]) - 0.3
        h = e.dxf.char_height if is_m else e.dxf.height
        t = _plain(e)
        thai = bool(THAI_RE.search(t))
        wrap = is_m and (e.dxf.get('width', 0) or 0) > 0
        need = 0.0
        for para in t.split('\n'):
            parts = para.split() if wrap else [para]
            for part in parts:
                need = max(need, (text_w_thai if thai else text_w)(part, h))
        if need > avail > 0:
            f = avail / need
            if is_m:
                e.dxf.char_height = h * f
                if wrap and e.dxf.width > avail:
                    c = _column_centre_x(e)           # narrow the column about its middle
                    e.dxf.width = avail
                    ap = e.dxf.get('attachment_point', 1)
                    ins = e.dxf.insert
                    nx = c - avail / 2 if ap % 3 == 1 else (c if ap % 3 == 2 else c + avail / 2)
                    e.dxf.insert = (nx, ins.y, ins.z)
            else:
                e.dxf.height = h * f
            shrunk.append([t.replace('\n', ' / '), round(f, 2)])
    return shrunk


NAMES_SHRUNK = _fit_names_to_booths()
NAME_BOXES = _wrapped_boxes()


def names_in(box):
    """Name texts whose centre lies inside the booth box."""
    return [t for t in NAME_BOXES
            if box[0] <= (t[0] + t[2]) / 2 <= box[2] and box[1] <= (t[1] + t[3]) / 2 <= box[3]]



def sym_token(block, qty, show_qty, prefix=None):
    """A symbol with its quantity.  prefix: blue breaker text written before it (Socket 15Amp -> "15/s" + symbol,
    owner 2026-12-18)."""
    ex = BEXT[block]
    S_ = S * SYM_ZOOM.get(block, 1.0)
    bw, bh = (ex[2] - ex[0]) * S_, (ex[3] - ex[1]) * S_
    label = str(qty) if show_qty else ''
    tw = text_w(label, TH) if label else 0
    pw = text_w(prefix, LH) + 0.05 if prefix else 0
    w = pw + bw + (0.05 + tw if label else 0)

    def draw(x0, cy, k, block=block, ex=ex, label=label):
        s = S_ * k
        if prefix:
            t = msp.add_mtext(prefix, dxfattribs={'layer': 'ELE-SYMBOL', 'style': 'ELE_ARIAL', 'char_height': LH * k,
                                                   'color': 5})
            t.set_location((x0, cy), attachment_point=MA.MIDDLE_LEFT)
        x = x0 + pw * k
        bx = x - ex[0] * s
        by = cy - (ex[1] + ex[3]) / 2 * s
        msp.add_blockref(block, (bx, by), dxfattribs={'layer': 'ELE-SYMBOL', 'xscale': s, 'yscale': s})
        PLACED.append((x0, cy - max(bh, LH if prefix else 0) * k / 2, x0 + w * k, cy + max(bh, LH if prefix else 0) * k / 2))
        if label:
            t = msp.add_mtext(label, dxfattribs={'layer': 'ELE-SYMBOL', 'style': 'ELE_ARIAL', 'char_height': TH * k,
                                                  'color': NUM_ACI.get(block, NCC_ACI)})
            t.set_location((x + (ex[2] - ex[0]) * s + 0.05 * k, cy), attachment_point=MA.MIDDLE_LEFT)
    return {'w': w, 'h': max(bh, TH, LH * 1.1 if prefix else 0), 'draw': draw}




PLACED = []         # boxes of every label and symbol drawn: later booths keep off them

# ---------------- pits, dots and booth geometry ----------------
SUBPITS, _, _ = PITS.read_pits(msp)
DOTS = sorted({(round(c.dxf.center.x, 3), round(c.dxf.center.y, 3)) for c in msp.query('CIRCLE')
               if c.dxf.layer == PITS.PIT_LAYER and c.dxf.radius < 0.2})
ALL_BOXES = [v['box'] for v in B.values() if v.get('box')]
AISLE, OTHER = 3.0, 4.5     # extra cost (m) of a pit in the aisle / under another booth
PIT_R = 0.22                # the circle drawn on the sub-pit dot used
DOT_CLEAR = 0.22            # no label or symbol closer than this to a pit dot centre ("ต้องไม่บังหลุม"; dot r 0.1)
TICK, BUSGAP, BUSPAD = 0.2, 0.05, 0.03    # the comb: tick from the bus line to each main label
SIDE = BUSPAD + TICK + BUSGAP
SH = 0.8 * LH               # "+Set 22,23" and split dates: a little smaller, as on the owner's plans
LINES = []                  # every main line drawn: ((x0, y0), (x1, y1))
PIT_USED = {}               # sub-pit name -> booths fed from it (a pit may feed several mains and booths)


# ---- hall partitions (owner 2026-12-19): a pit on the other side of a hall partition cannot be used (line L at
# TCF x R, behind "Partition H6&7").  The long lines of the blocks on a "Partition" layer. ----
def _partition_lines():
    out = []

    def walk(e, depth):
        for v in e.virtual_entities():
            if v.dxftype() == 'INSERT' and depth < 3:
                walk(v, depth + 1)
            elif v.dxftype() == 'LINE':
                a, b = v.dxf.start, v.dxf.end
                if math.hypot(a.x - b.x, a.y - b.y) > 10:
                    out.append(((a.x, a.y), (b.x, b.y)))
    for ins in msp.query('INSERT'):
        if 'partition' in ins.dxf.layer.lower():
            walk(ins, 0)
    for ln in msp.query('LINE'):
        a, b = ln.dxf.start, ln.dxf.end
        if 'partition' in ln.dxf.layer.lower() and math.hypot(a.x - b.x, a.y - b.y) > 10:
            out.append(((a.x, a.y), (b.x, b.y)))
    return out


PARTITIONS = _partition_lines()


def _cross(p, q, a, b):
    """Do segments p-q and a-b cross?"""
    def o(u, v, w):
        return (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0])
    return o(p, q, a) * o(p, q, b) < 0 and o(a, b, p) * o(a, b, q) < 0


def _blocked(px, py, nx, ny):
    """The partition line between a pit and the booth, or None."""
    for a, b in PARTITIONS:
        if _cross((px, py), (nx, ny), a, b):
            return (a, b)
    return None


def _seg_hits(ax, ay, bx, by, r):
    """Does segment a-b pass through rectangle r (x0, y0, x1, y1)?  Liang-Barsky clipping."""
    t0, t1 = 0.0, 1.0
    dx, dy = bx - ax, by - ay
    for p, q in ((-dx, ax - r[0]), (dx, r[2] - ax), (-dy, ay - r[1]), (dy, r[3] - ay)):
        if p == 0:
            if q < 0:
                return False
        else:
            t = q / p
            if p < 0:
                t0 = max(t0, t)
            else:
                t1 = min(t1, t)
            if t0 > t1:
                return False
    return t1 - t0 > 1e-6


def _contains(b, x, y):
    return b[0] <= x <= b[2] and b[1] <= y <= b[3]


def _where(px, py, box):
    dx = max(box[0] - px, 0, px - box[2])
    dy = max(box[1] - py, 0, py - box[3])
    d = math.hypot(dx, dy)
    if d == 0:
        return d, 'in the booth', 0.0
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    for b in ALL_BOXES:
        if b is box or _contains(b, cx, cy):
            continue          # the booth itself, or a big area that contains it
        if _contains(b, px, py):
            return d, 'under another booth', OTHER
    return d, 'aisle', AISLE


def _crossings(px, py, ex, ey, box):
    """Extra cost for a cable that would run through another booth on its way to this one."""
    cost = 0.0
    lo_x, hi_x, lo_y, hi_y = min(px, ex), max(px, ex), min(py, ey), max(py, ey)
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    for b in ALL_BOXES:
        if b is box or b[2] < lo_x or b[0] > hi_x or b[3] < lo_y or b[1] > hi_y:
            continue
        if _contains(b, cx, cy) or _contains(b, px, py):
            continue
        if _seg_hits(px, py, ex, ey, (b[0] + 0.05, b[1] + 0.05, b[2] - 0.05, b[3] - 0.05)):
            cost += OTHER
    return cost


_PC = {}


def pit_choices(box):
    """Sub-pits for a booth, best first: inside the booth, then the nearest just outside (the aisle), then under
    a neighbouring booth.  Pits may be shared (owner, 2026-12-18).  Pits behind a hall partition are left out
    (owner 2026-12-19).  A booth with no pit inside whose nearest pit is behind a partition is fed from a main
    distribution cabinet against the partition instead: then the only choice is ('CAB', ...)."""
    key = tuple(box)
    if key in _PC:
        return _PC[key]
    out, near = [], None
    for name_, px, py, _ in SUBPITS:
        d, kind, extra = _where(px, py, box)
        if d > 20:
            continue
        nx, ny = min(max(px, box[0]), box[2]), min(max(py, box[1]), box[3])
        wall = _blocked(px, py, nx, ny)
        if near is None or d < near[0]:
            near = (d, wall, (nx, ny))
        if wall:
            continue
        out.append((d + extra + _crossings(px, py, nx, ny, box), name_, px, py, d, kind))
    out.sort()
    if near and near[0] > 0 and near[1] and not any(c[5] == 'in the booth' for c in out):
        a, b = near[1]
        # distance from the booth to the partition (a vertical or horizontal partition line)
        dpart = abs(a[0] - near[2][0]) if abs(a[0] - b[0]) < 1e-6 else abs(a[1] - near[2][1])
        out = [(dpart, 'CAB', None, None, dpart, 'cabinet', near[1])]
    _PC[key] = out
    return out


# ---- the main distribution cabinet ("ตู้กระจายเมน", owner 2026-12-19): the symbol of the 30/T panels on the hall
# wall of the owner's THAIWATSADU Hall 5-6 plan (pink box, red frame, red marks on the wall side, blue "30/T"
# across it), scaled to fit between the booths and the partition.  Lines come to its left edge. ----
CAB_F = 0.184                    # the owner's symbol (drawing units) -> metres: the box is 0.55 x 1.21 m
CAB_BOX = (-1.495, -3.30, 1.495, 3.30)
CAB_W = 2.385 * CAB_F            # from the centre to the marks on the wall side
CAB_MAX_MAINS, CAB_MAX_AMPS = 5, 90    # a 30/T panel: 3 x 30 A
CAB_REACH = 5.0                  # a booth shares a cabinet whose centre is at most this far along the partition
CABINETS = {}                    # name -> {'x', 'y', 'rect', 'pt', 'half', 'line'}
CAB_GAP = 0.03                   # cabinet to partition face
PART_HALF = 0.08                 # half the partition's thickness (H6&7: 0.16 m panels)


def _cab_block():
    if 'MAIN_CABINET' in doc.blocks:
        return
    blk = doc.blocks.new('MAIN_CABINET')
    f = CAB_F
    pts = [(-1.495, 3.305), (1.495, 3.305), (1.495, -3.299), (-1.495, -3.299)]
    P = lambda v: [(x * f, y * f) for x, y in v]
    h = blk.add_hatch(dxfattribs={'layer': '0', 'true_color': _colors.rgb2int((255, 190, 190))})
    h.paths.add_polyline_path(P(pts), is_closed=True)
    blk.add_lwpolyline(P(pts), close=True, dxfattribs={'layer': '0', 'color': 1})
    marks = [  # the red marks of the owner's symbol, copied from it: on top, and two on the wall side
        [(-0.855, 3.94), (-0.791, 3.686), (-0.601, 3.622), (1.177, 3.622), (1.431, 3.75), (1.495, 4.067),
         (1.304, 4.321), (0.923, 4.448), (-0.157, 4.448), (-0.537, 4.321)],
        [(2.003, 0.574), (1.749, 0.384), (1.749, -0.886), (2.003, -1.076), (2.193, -1.013), (2.383, -0.441),
         (2.32, 0.257), (2.193, 0.511)],
        [(2.003, 2.67), (1.749, 2.48), (1.749, 1.21), (2.003, 1.019), (2.193, 1.083), (2.383, 1.654),
         (2.257, 2.48)]]
    for m_ in marks:
        h = blk.add_hatch(dxfattribs={'layer': '0', 'true_color': _colors.rgb2int((255, 0, 0))})
        h.paths.add_polyline_path(P(m_), is_closed=True)
    blk.add_line((1.935 * f, -3.17 * f), (1.935 * f, -1.33 * f), dxfattribs={'layer': '0', 'color': 1})


def cabinet_for(box, mains, wall):
    """A cabinet for the booth's mains: an existing one on the same partition within reach with room, else a new
    one against the partition right behind the booth, off pillars, booths and other cabinets."""
    real = [m for m in mains if m[1] != SETROW]
    need_n, need_a = len(real), sum(amps_of(m[0]) for m in real)
    (ax, ay), (bx_, by_) = wall
    vertical = abs(ax - bx_) < 1e-6
    cy_b = (box[1] + box[3]) / 2
    best = None
    for name_, c in CABINETS.items():
        if c['line'] != wall:
            continue
        n_, a_ = PIT_LOAD.get(name_, (0, 0))
        if n_ + need_n > CAB_MAX_MAINS or a_ + need_a > CAB_MAX_AMPS:
            continue
        d = abs(c['y'] - cy_b)
        if d <= CAB_REACH and (best is None or d < best[0]):
            best = (d, name_)
    if best:
        return best[1]
    if not vertical:
        return None                  # only partitions running north-south so far (TCF x R)
    side = -1 if box[2] <= ax else 1             # the booth is west (-1) or east (+1) of the partition
    cx = ax + side * (PART_HALF + CAB_GAP + CAB_W)
    lo_y, hi_y = min(ay, by_) + 1.0, max(ay, by_) - 1.0
    obst = [b for b in ALL_BOXES] + list(PLAN_SMALL) + [c['rect'] for c in CABINETS.values()]
    hw, top, bot = CAB_BOX[2] * CAB_F, 4.45 * CAB_F, CAB_BOX[1] * CAB_F
    for i in range(0, 121):
        dy = (i + 1) // 2 * 0.1 * (1 if i % 2 else -1)
        cy = cy_b + dy
        if not lo_y <= cy <= hi_y:
            continue
        x0, x1 = (cx - hw, cx + CAB_W) if side < 0 else (cx - CAB_W, cx + hw)
        r = (x0 - 0.05, cy + bot - 0.05, x1, cy + top + 0.05)
        if any(r[0] < o[2] and o[0] < r[2] and r[1] < o[3] and o[1] < r[3] for o in obst):
            continue
        name_ = 'ตู้%d' % (len(CABINETS) + 1)
        edge = cx - hw if side < 0 else cx + hw          # lines come to the booth side of the box
        pt_x = edge + side * -0.06
        CABINETS[name_] = {'x': cx, 'y': cy, 'rect': (min(x0, x1), cy + bot, max(x0, x1), cy + top), 'line': wall,
                           'pt': (pt_x, cy), 'half': (0.06, -bot), 'side': side}
        PLACED.append(CABINETS[name_]['rect'])     # drawn at the end if some main uses it (draw_cabinets)
        return name_
    return None


def draw_cabinets():
    """Draw the cabinets that feed some main; forget the others."""
    report['cabinets'] = []
    for name_, c in list(CABINETS.items()):
        if not PIT_USED.get(name_):
            PLACED.remove(c['rect'])
            del CABINETS[name_]
            continue
        _cab_block()
        ins = msp.add_blockref('MAIN_CABINET', (c['x'], c['y']), dxfattribs={'layer': 'ELE-CABINET'})
        if c['side'] > 0:
            ins.dxf.xscale = -1          # the marks always on the wall side
        t = msp.add_text('30/T', dxfattribs={'layer': 'ELE-POWER', 'style': 'ELE_ARIAL', 'height': 0.36,
                                             'rotation': 270, 'color': 5})
        t.set_placement((c['x'], c['y']), align=ezdxf.enums.TextEntityAlignment.MIDDLE_CENTER)
        n_, a_ = PIT_LOAD.get(name_, (0, 0))
        report['cabinets'].append({'name': name_, 'x': round(c['x'], 3), 'y': round(c['y'], 3),
                                   'booths': sorted(set(PIT_USED[name_])), 'mains': n_, 'amps': a_})


def _overlaps(r, obst):
    for o in obst:
        if r[0] < o[2] and o[0] < r[2] and r[1] < o[3] and o[1] < r[3]:
            return True
    return False


def obstacles_near(region, own_box, outside):
    """Things equipment must keep off: booth names, pit dots, other booths' labels/symbols/lines, and (outside
    the booth) other booths and the pillars / cabinets in the aisle."""
    def near(r):
        return r[0] < region[2] and region[0] < r[2] and r[1] < region[3] and region[1] < r[3]
    obst = [(t[0] - 0.05, t[1] - 0.05, t[2] + 0.05, t[3] + 0.05) for t in NAME_BOXES]
    obst += [(x - DOT_CLEAR, y - DOT_CLEAR, x + DOT_CLEAR, y + DOT_CLEAR) for x, y in DOTS]
    obst += list(PLACED)
    for (ax, ay), (bx, by) in LINES:
        obst.append((min(ax, bx) - 0.06, min(ay, by) - 0.06, max(ax, bx) + 0.06, max(ay, by) + 0.06))
    cx, cy = (own_box[0] + own_box[2]) / 2, (own_box[1] + own_box[3]) / 2
    for b in ALL_BOXES:
        if b is own_box or _contains(b, cx, cy):
            continue                                   # the booth itself, or a big area around it
        if _contains(own_box, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2) or outside:
            obst.append(b)                             # a booth inside this area, or (outside) any other booth
    if outside:
        obst += PLAN_SMALL
    return [o for o in obst if near(o)]


# ---------------- the mains block: labels stacked, a comb line, one line to a pit ----------------
def _sym_wh(sym):
    ex = BEXT[sym]
    return (ex[2] - ex[0]) * S, (ex[3] - ex[1]) * S


SETROW = '+SET'      # marks a "+Set dd" row in a mains list: drawn right under the main before it


def block_spec(mains, set_row, split_dates):
    """Rows of the mains block, top to bottom: (parts, height, is_main, indent, symbol).  A main is (parts, symbol):
    the symbol (Socket 15Amp, owner 2026-12-18) is drawn right after its "15/s"."""
    rows = []
    for parts, sym in mains:
        if sym == SETROW:                               # "+Set dd" under the main it is joined to
            rows.append((parts, SH, False, 0.4 * LH, None))
        elif split_dates and len(parts) == 1 and parts[0][0].startswith('Set') and ' ' in parts[0][0]:
            a, b = parts[0][0].split(' ', 1)
            rows.append(([(a, parts[0][1])], LH, True, 0.0, None))
            rows.append(([(b, parts[0][1])], SH, False, 0.4 * LH, None))
        else:
            rows.append((parts, LH, True, 0.0, sym))
    if set_row:
        rows.append(([(set_row, 1)], SH, False, 0.4 * LH, None))
    widths = [ind + text_w(''.join(p[0] for p in parts), h) + (0.05 + _sym_wh(sym)[0] if sym else 0)
              for parts, h, _, ind, sym in rows]
    rhs = [max(h * 1.25, _sym_wh(sym)[1] * 1.1 if sym else 0) for parts, h, _, _, sym in rows]
    return {'rows': rows, 'widths': widths, 'rhs': rhs, 'w': max(widths), 'h': sum(rhs)}


def block_geom(spec, bx, top, k, side):
    """Where everything of the block goes.  side 'L': bus line left of the labels, 'R': right of them."""
    bw = (spec['w'] + SIDE) * k
    lx0 = bx + SIDE * k if side == 'L' else bx
    busx = bx + BUSPAD * k if side == 'L' else bx + bw - BUSPAD * k
    y, rows = top, []
    for (parts, h, is_main, ind, sym), w, rh in zip(spec['rows'], spec['widths'], spec['rhs']):
        rh *= k
        cy = y - rh / 2
        if side == 'L':
            x = lx0 + ind * k
        else:
            x = lx0 + (spec['w'] - w) * k + ind * k     # right-aligned against the bus
        rows.append((parts, h * k, is_main, x, cy, (w - ind) * k, sym))
        y -= rh
    rect = (bx, top - spec['h'] * k, bx + bw, top)
    labels = (lx0, rect[1], lx0 + spec['w'] * k, top)
    return rows, busx, rect, labels


def route(rows, busx, px, py, half=None):
    """The comb and the L-shaped line from the pit: along the pit's row, then up/down the bus line.  half: the
    half width and height of what the line ends on (the pit circle, or a main distribution cabinet)."""
    rx, ry = half or (PIT_R, PIT_R)
    ticks = []
    for parts, h, is_main, x, cy, w, _ in rows:
        if is_main:
            end = x - BUSGAP * 0.5 if busx < x else x + w + BUSGAP * 0.5
            ticks.append(((busx, cy), (end, cy)))
    ys = [t[0][1] for t in ticks]
    segs = list(ticks)
    if abs(px - busx) > rx:
        sx = px + rx * (1 if busx > px else -1)
        segs.append(((sx, py), (busx, py)))
        lo, hi = min(ys + [py]), max(ys + [py])
    else:                                            # the bus line runs into the pit's circle: end on it
        lo, hi = min(ys), max(ys)
        dy = math.sqrt(max(PIT_R ** 2 - (px - busx) ** 2, 0.0)) if half is None else ry
        if py < lo:
            lo = py + dy
        elif py > hi:
            hi = py - dy
        else:                                        # between the ticks: stop at the circle on both sides
            if py - dy - lo > 1e-6:
                segs.append(((busx, lo), (busx, py - dy)))
            if hi - (py + dy) > 1e-6:
                segs.append(((busx, py + dy), (busx, hi)))
            return segs
    if hi - lo > 1e-6:
        segs.append(((busx, lo), (busx, hi)))
    return segs


def route_out(rows, busx, px, py, half=None):
    """The other L (owner 2026-12-19, lines off the booth grid): the comb only spans its labels; from the comb
    the line goes straight across to the pit's column, then up/down into the pit's circle.  None when that is
    the same as route() (the pit level with the labels, or the bus line over the pit)."""
    rx, ry = half or (PIT_R, PIT_R)
    ticks = []
    for parts, h, is_main, x, cy, w, _ in rows:
        if is_main:
            end = x - BUSGAP * 0.5 if busx < x else x + w + BUSGAP * 0.5
            ticks.append(((busx, cy), (end, cy)))
    ys = [t[0][1] for t in ticks]
    lo, hi = min(ys), max(ys)
    if abs(px - busx) <= rx or lo - ry <= py <= hi + ry:
        return None
    y0 = lo if py < lo else hi
    segs = list(ticks)
    if hi - lo > 1e-6:
        segs.append(((busx, lo), (busx, hi)))
    segs.append(((busx, y0), (px, y0)))
    segs.append(((px, y0), (px, py + ry if py < y0 else py - ry)))
    return segs


def _seg_len(segs):
    return sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in segs)


def _grid(lo, hi, n=40):
    if hi < lo:
        return []
    step = max(0.05, (hi - lo) / n)
    v, out = lo, []
    while v <= hi + 1e-9:
        out.append(v); v += step
    return out


def front_boxes(box, region):
    """Other booths near the region (not big areas around the booth): an aisle label must be nearer its own booth."""
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    return [b for b in ALL_BOXES if b is not box and not _contains(b, cx, cy)
            and b[0] < region[2] + 1 and region[0] - 1 < b[2] and b[1] < region[3] + 1 and region[1] - 1 < b[3]]


def _box_gap(a, b):
    return math.hypot(max(a[0] - b[2], 0, b[0] - a[2]), max(a[1] - b[3], 0, b[1] - a[3]))


def front_cost(r, box, others):
    """Outside the booth (owner 2026-12-18: if the booth has no room, always in front of it, in the aisle): right
    by its own booth and clearly nearer it than any other booth.  None if not allowed, else the extra cost."""
    d = _box_gap(r, box)
    if d > 0.6:
        return None
    cost = 3.0 * d
    for b in others:
        g = _box_gap(r, b)
        if g < d + 0.1:                                # must be clearly nearer its own booth
            return None
        if g < 0.3:
            cost += 2.0                                # also touching a neighbour: less clear whose it is
    return cost


def _straddles(r, box):
    """Part inside the booth, part outside: a label across the booth's own wall."""
    inter = r[0] < box[2] and box[0] < r[2] and r[1] < box[3] and box[1] < r[3]
    inside = box[0] <= r[0] and r[2] <= box[2] and box[1] <= r[1] and r[3] <= box[3]
    return inter and not inside


def walls_near(region):
    """Booth walls around the region: ('v', x, y0, y1) and ('h', y, x0, x1)."""
    out = []
    for b in ALL_BOXES:
        if b[0] > region[2] + 3 or b[2] < region[0] - 3 or b[1] > region[3] + 3 or b[3] < region[1] - 3:
            continue
        out += [('v', b[0], b[1], b[3]), ('v', b[2], b[1], b[3]), ('h', b[1], b[0], b[2]), ('h', b[3], b[0], b[2])]
    return out


WALL_NEAR = 0.2     # a main line closer than this to a booth outline reads as lying on it when printed
                    # (owner 2026-12-19: "เมนยังทับเส้นกริด")


def _along_walls(a, b, walls, near=None):
    """Length of a line that runs on top of, or right next to, a booth wall (it would hide the wall and read as
    one)."""
    run = 0.0
    if abs(a[0] - b[0]) < 1e-9:
        lo, hi = sorted((a[1], b[1]))
        for kind, c, w0, w1 in walls:
            if kind == 'v' and abs(c - a[0]) < (near or WALL_NEAR):
                run += max(0.0, min(hi, w1) - max(lo, w0))
    elif abs(a[1] - b[1]) < 1e-9:
        lo, hi = sorted((a[0], b[0]))
        for kind, c, w0, w1 in walls:
            if kind == 'h' and abs(c - a[1]) < (near or WALL_NEAR):
                run += max(0.0, min(hi, w1) - max(lo, w0))
    return run


def _inside_len(a, b, r):
    """Length of segment a-b inside rectangle r."""
    t0, t1 = 0.0, 1.0
    dx, dy = b[0] - a[0], b[1] - a[1]
    for p, q in ((-dx, a[0] - r[0]), (dx, r[2] - a[0]), (-dy, a[1] - r[1]), (dy, r[3] - a[1])):
        if p == 0:
            if q < 0:
                return 0.0
        else:
            t = q / p
            if p < 0:
                t0 = max(t0, t)
            else:
                t1 = min(t1, t)
            if t0 > t1:
                return 0.0
    return (t1 - t0) * math.hypot(dx, dy)


def block_candidates(spec, region, box, obst, pit, k, out_pen, half=None):
    px, py = pit
    res = []
    walls = walls_near(region)
    names = [(t[0] - 0.12, t[1] - 0.06, t[2] + 0.12, t[3] + 0.06) for t in NAME_BOXES      # lines keep clear of names
             if t[0] < region[2] + 3 and t[2] > region[0] - 3 and t[1] < region[3] + 3 and t[3] > region[1] - 3]
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    others = [(b[0] + 0.05, b[1] + 0.05, b[2] - 0.05, b[3] - 0.05) for b in ALL_BOXES
              if b is not box and not _contains(b, cx, cy) and not _contains(b, px, py)
              and b[0] < max(region[2], px) + 1 and b[2] > min(region[0], px) - 1
              and b[1] < max(region[3], py) + 1 and b[3] > min(region[1], py) - 1]
    fronts = front_boxes(box, region) if out_pen else []
    for side in ('L', 'R'):
        bw, bh = (spec['w'] + SIDE) * k, spec['h'] * k
        for bx in _grid(region[0], region[2] - bw):
            for top in _grid(region[1] + bh, region[3]):
                rows, busx, rect, labels = block_geom(spec, bx, top, k, side)
                if _overlaps(rect, obst) or (out_pen and _straddles(rect, box)):
                    continue
                best = None
                for segs in (route(rows, busx, px, py, half), route_out(rows, busx, px, py, half)):
                    if segs is None:
                        continue
                    main_line = segs[-2:] if len(segs) > 1 else segs
                    inner = (labels[0] + 0.01, labels[1] + 0.01, labels[2] - 0.01, labels[3] - 0.01)
                    if any(_seg_hits(a[0], a[1], b[0], b[1], inner) for a, b in main_line):
                        continue                       # the line must not run through its own labels
                    c_ = _seg_len(segs)
                    for a, b in segs:
                        c_ += 6.0 * _along_walls(a, b, walls)   # right next to a booth line
                        c_ += 30.0 * _along_walls(a, b, walls, 0.06)   # on it
                        c_ += 4.0 * sum(_inside_len(a, b, o) for o in others)   # through another booth
                        c_ += 10.0 * sum(1 for t in names if _seg_hits(a[0], a[1], b[0], b[1], t))  # over a name
                        for o in obst:                 # crossing a name, a symbol or another dot costs extra
                            if _seg_hits(a[0], a[1], b[0], b[1], o):
                                c_ += 1.5
                    if best is None or c_ < best[0]:
                        best = (c_, segs)
                if best is None:
                    continue
                cost, segs = best
                if not (box[0] <= rect[0] and rect[2] <= box[2] and box[1] <= rect[1] and rect[3] <= box[3]):
                    fc = front_cost(rect, box, fronts)
                    if fc is None:
                        continue
                    cost += out_pen + fc
                res.append((cost, bx, top, side, rows, busx, rect, segs))
    res.sort(key=lambda r: r[0])
    return res


# ---------------- symbols: packed in rows, placed in free space ----------------
def pack(tokens, maxw, k, gap):
    rows, row, rw = [], [], 0.0
    for t in tokens:
        w = t['w'] * k
        if w > maxw + 1e-9:
            return None
        if row and rw + gap + w <= maxw:
            row.append(t); rw += gap + w
        else:
            if row:
                rows.append((row, rw))
            row, rw = [t], w
    if row:
        rows.append((row, rw))
    h = sum(max(q['h'] for q in r) * k for r, _ in rows) + gap * (len(rows) - 1)
    return rows, max(rw for _, rw in rows), h


def place_cluster(tokens, region, box, obst, target, k, out_pen):
    """Best spot for tokens packed in rows (tried at several widths), or None."""
    gap = 0.08 * k
    best = None
    full = region[2] - region[0]
    fronts = front_boxes(box, region) if out_pen else []
    for frac in (1.0, 0.75, 0.5, 0.35):
        p = pack(tokens, full * frac, k, gap)
        if not p:
            continue
        rows, w, h = p
        for x in _grid(region[0], region[2] - w):
            for y in _grid(region[1], region[3] - h):
                r = (x, y, x + w, y + h)
                if _overlaps(r, obst) or (out_pen and _straddles(r, box)):
                    continue
                cost = math.hypot((x + w / 2) - target[0], (y + h / 2) - target[1])
                if not (box[0] <= r[0] and r[2] <= box[2] and box[1] <= r[1] and r[3] <= box[3]):
                    fc = front_cost(r, box, fronts)
                    if fc is None:
                        continue
                    cost += out_pen + fc
                if best is None or cost < best[0]:
                    best = (cost, x, y, w, h, rows)
    return best


def place_symbols(tokens, region, box, obst, target, k, out_pen, depth=0):
    """[(x, y_top, rows)] for all tokens, splitting them into groups when one group has no room."""
    if not tokens:
        return []
    c = place_cluster(tokens, region, box, obst, target, k, out_pen)
    if c:
        _, x, y, w, h, rows = c
        return [(x, y + h, rows, (x, y, x + w, y + h))]
    if depth >= 2 or len(tokens) < 2:
        return None
    half = len(tokens) // 2
    a = place_symbols(tokens[:half], region, box, obst, target, k, out_pen, depth + 1)
    if a is None:
        return None
    b = place_symbols(tokens[half:], region, box, obst + [g[3] for g in a], target, k, out_pen, depth + 1)
    return None if b is None else a + b


def draw_symbols(groups, k):
    gap = 0.08 * k
    for x, top, rows, _ in groups:
        y = top
        for row, rw in rows:
            hgt = max(q['h'] for q in row) * k
            cx = x
            for t in row:
                t['draw'](cx, y - hgt / 2, k)
                cx += t['w'] * k + gap
            y -= hgt + gap


def draw_block(spec, cand, k, pit):
    _, bx, top, side, rows, busx, rect, segs = cand
    for parts, h, is_main, x, cy, w, sym in rows:
        content = ''.join('\\C%d;%s' % (aci, txt) for txt, aci in parts)
        layer = {5: 'ELE-POWER', NCC_ACI: 'ELE-NCC'}.get(parts[0][1], 'ELE-LIGHTING')
        t = msp.add_mtext(content, dxfattribs={'layer': layer, 'style': 'ELE_ARIAL', 'char_height': h})
        t.set_location((x, cy), attachment_point=MA.MIDDLE_LEFT)
        if sym:                                         # "15/s" + the Socket 15Amp symbol
            ex, sc = BEXT[sym], S * k
            sx = x + text_w(''.join(p[0] for p in parts), h) + 0.05 * k
            msp.add_blockref(sym, (sx - ex[0] * sc, cy - (ex[1] + ex[3]) / 2 * sc),
                             dxfattribs={'layer': 'ELE-SYMBOL', 'xscale': sc, 'yscale': sc})
    PLACED.append(rect)
    for a, b in segs:
        msp.add_line(a, b, dxfattribs={'layer': 'ELE-MAIN'})
        LINES.append((a, b))
    name_, px, py = pit
    if name_ not in PIT_USED and name_ not in CABINETS:
        msp.add_circle((px, py), PIT_R, dxfattribs={'layer': 'ELE-MAIN'})
    PIT_USED.setdefault(name_, [])


def layout_booth(box, tb, spec_variants, sym_toks, pits, outer_ok=True):
    """Place the mains block and the symbols in the booth, off the names and the pit dots.  Booth first; if it
    has no room, just outside it (owner: in front of the booth is allowed then).  Returns what was drawn."""
    if tb:
        tx = (min(t[0] for t in tb) + max(t[2] for t in tb)) / 2
        ty = min(t[1] for t in tb)
    else:
        tx, ty = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    m = 0.06
    inner = (box[0] + m, box[1] + m, box[2] - m, box[3] - m)
    outer = (box[0] - 1.5, box[1] - 1.5, box[2] + 1.5, box[3] + 1.5)
    for region, out_pen in ((inner, 0.0), (outer, 6.0)) if outer_ok else ((inner, 0.0),):
        obst = obstacles_near(region, box, region is outer)
        for k in K_STEPS:
            target = (tx, ty - 0.45 * k)                # symbols: just under the booth name
            if not spec_variants:
                g = place_symbols(sym_toks, region, box, obst, target, k, out_pen)
                if g is not None:
                    draw_symbols(g, k)
                    return k, True, None, region is outer
                continue
            cands = []
            for spec in spec_variants:
                for name_, px, py, pcost in pits:      # pit cost: inside the booth 0, outside more
                    half = CABINETS[name_]['half'] if name_ in CABINETS else None
                    for c in block_candidates(spec, region, box, obst, (px, py), k, out_pen, half)[:60]:
                        cands.append((c[0] + pcost, c, spec, (name_, px, py)))
            cands.sort(key=lambda c: c[0])
            # the main labels keep their size as long as possible: shrink the symbols first
            for ks in [v for v in K_STEPS if v <= k]:
                ts = (tx, ty - 0.45 * ks)
                for _, c, spec, pit in cands[:160]:
                    seg_obst = [(min(a[0], b[0]) - 0.06, min(a[1], b[1]) - 0.06, max(a[0], b[0]) + 0.06,
                                 max(a[1], b[1]) + 0.06) for a, b in c[7]]
                    g = place_symbols(sym_toks, region, box, obst + [c[6]] + seg_obst, ts, ks, out_pen)
                    if g is not None:
                        draw_block(spec, c, k, pit)
                        draw_symbols(g, ks)
                        return min(k, ks), True, pit, region is outer
    return None, False, None, False


def tokens_for(e, ncc=(), n24=0):
    """The booth's mains (one per breaker, owner 2026-12-18: two 15/s are two labels, never "15/s x2"), the
    +Set row, and the symbol tokens.  ncc: our own green mains for the booth's STD group, drawn first.
    n24: green "15/s[24]" mains of the booth's island drawn in this booth (see H24 below)."""
    toks, notes = [], []
    items = e['items']
    d = days(e['date'])
    mains = [(list(p), None) for p in ncc]
    for g, hdr, q in items:
        if g in ('PWR', 'LIG'):
            txt, h24 = breaker(hdr)
            parts = [(txt, 5 if g == 'PWR' else 1)]
            if h24:
                parts.append(('[24]', 1))
            for _ in range(max(1, int(q or 1))):
                mains.append((list(parts), None))
    # sockets drawn as mains, each with a line from a pit (owner 2026-12-18):
    #   Socket 24 Hrs. (green symbol)        -> green "15/s[24]", one per island of up to 3 sockets; the symbol
    #                                           itself is drawn in each booth that has it (with the symbols)
    #   Socket15A 24 Hrs. 2รู (blue symbol)  -> blue "15/s" + its symbol, one per socket
    #   Socket 15Amp                         -> blue "15/s" + its symbol, one per socket
    for _ in range(n24):
        mains.append(([('15/s', NCC_ACI), ('[24]', 1)], None))   # "[24]" in red (owner 2026-12-18)
    for g, hdr, q in items:
        blk = BLOCK_OF.get((g, hdr))
        if blk in ('SOCKET_15A_24H_2P', 'SOCKET_15A'):
            for _ in range(max(1, int(q or 1))):
                mains.append(([('15/s', 5)], blk))
    # construction power (owner 2026-12-18): "+Set dd" joined under the booth's own blue Power main of the same
    # size as the Set; a booth without one gets its own "Set15/s dd" main.
    sets = [(hdr, q) for g, hdr, q in items if g == 'SET']
    # Set only joins a blue Power main of its own size (owner 2026-12-18): a Set 15/s never goes on a 30/s, and
    # never on a red Lighting main.  The blue 15/s socket main is a Power main (A23: "+Set 23,27" under it).
    split_ok = False
    if sets:
        if d is None:
            notes.append('ไฟก่อสร้างไม่มีวันที่: %r' % e['date'])
        want = breaker(sets[0][0])[0]
        same = [i for i, (parts, sym) in enumerate(mains) if parts[0][1] == 5 and parts[0][0] == want
                and len(parts) == 1]
        same.sort(key=lambda i: (mains[i][1] is not None, i))       # a breaker before a socket main
        if same and len(sets) == 1 and max(1, int(sets[0][1] or 1)) == 1:
            mains.insert(same[0] + 1, ([('+Set %s' % (d or '?'), 1)], SETROW))
        else:
            for hdr, q in sets:
                txt, _ = breaker(hdr)
                for _ in range(max(1, int(q or 1))):
                    mains.append(([('Set%s %s' % (txt, d or '?'), 1)], None))
            split_ok = True
    tone = colour_note(e['date'])
    for g, hdr, q in items:
        q = int(q) if isinstance(q, (int, float)) else q
        if g in ('STD', 'PWR', 'LIG', 'SET'):
            continue
        if g == 'CE':
            toks.append(sym_token('CE', q, True)); continue
        if g == 'CN':
            toks.append(sym_token('CN', q, True)); continue
        if g == 'LIGHT' and hdr.startswith('S.P. 9W'):
            arm = '(A)' in hdr
            blk = {(False, 'white'): 'SPOTLIGHT_STD', (True, 'white'): 'SPOTLIGHT_ARM',
                   (False, 'warm'): 'SPOTLIGHT_WARM', (True, 'warm'): 'SPOTLIGHT_WARM_TAIL'}[(arm, tone)]
            toks.append(sym_token(blk, q, q != 1)); continue
        if g == 'AIR':
            toks.append(sym_token('COMPRESSED_AIR', q, q != 1)); continue
        blk = BLOCK_OF.get((g, hdr))
        if blk in ('SOCKET_15A', 'SOCKET_15A_24H_2P'):
            continue                   # drawn in the mains block
        # Socket 24 Hrs. (5A, green symbol): its symbol is drawn in its own booth too, with the quantity (owner
        # 2026-12-18), besides the island's green 15/s[24] main
        if blk:
            toks.append(sym_token(blk, q, q != 1))
        else:
            report['no_symbol'].append([e['booth'], g, hdr, q])
    return mains, split_ok, toks, notes


def specs_for(mains, split_ok):
    """The block layouts to try for a set of mains: as is, and (a booth with only Set mains) the dates of each
    "Set15/s" on a row of their own, for narrow booths."""
    return [block_spec(mains, None, False)] + ([block_spec(mains, None, True)] if split_ok else [])


# ---- our own mains (NCC, green) for the STD booths, owner 2026-12-18: STD booths with STD items that touch
# each other form a group; a group of up to 3 booths gets one 30/s, a bigger group a 30/s and a 15/s.  They are
# drawn in one booth of the group, best pit first (each thing of the booth's own counts as 1.5 m more to the
# pit).  A booth with nothing of its own is preferred: those groups are drawn last, in the first such booth where
# the labels fit inside once its neighbours are done (pit dots leave no room in some).  Otherwise they join the
# best booth's stack. ----
def _touch(a, b, tol=0.05):
    ox = min(a[2], b[2]) - max(a[0], b[0])
    oy = min(a[3], b[3]) - max(a[1], b[1])
    if (abs(a[2] - b[0]) < tol or abs(b[2] - a[0]) < tol) and oy > 0.1:
        return True
    return (abs(a[3] - b[1]) < tol or abs(b[3] - a[1]) < tol) and ox > 0.1


STD_BOOTH = {}       # plan name -> number of items
for e in E:
    pname = ALIAS.get(e['booth'], e['booth'])
    info = B.get(pname)
    # a blank status with STD items counts as STD too (owner 2026-12-19: E16-E27 at TCF x R, "นับเป็น STD")
    if e['status'] in ('STD', None) and info and info.get('box') and any(g == 'STD' and q for g, _, q in e['items']):
        busy = sum(int(q) if isinstance(q, (int, float)) and g in ('PWR', 'LIG', 'SET', 'SOC') else 1
                   for g, _, q in e['items'] if g != 'STD')
        STD_BOOTH[pname] = STD_BOOTH.get(pname, 0) + busy
_names = sorted(STD_BOOTH)
_up = {n: n for n in _names}


def _root(n):
    while _up[n] != n:
        _up[n] = _up[_up[n]]
        n = _up[n]
    return n


for i, a in enumerate(_names):
    for b in _names[i + 1:]:
        if _touch(B[a]['box'], B[b]['box']):
            _up[_root(a)] = _root(b)
STD_GROUPS = {}
for n in _names:
    STD_GROUPS.setdefault(_root(n), []).append(n)
NCC = {}             # host booth -> its group's green mains
NCC_LATER = []       # (group, green mains, booths with nothing of their own): drawn after all the booths
report['ncc_groups'] = []
for grp in sorted(STD_GROUPS.values(), key=lambda g: g[0]):
    def _host_key(n):
        ch = pit_choices(B[n]['box'])
        return ((ch[0][0] if ch else 1e9) + 1.5 * STD_BOOTH[n], STD_BOOTH[n], n)
    green = [[('30/s', NCC_ACI)]] + ([[('15/s', NCC_ACI)]] if len(grp) > 3 else [])

    order_ = sorted(grp, key=_host_key)
    idle = [n for n in order_ if STD_BOOTH[n] == 0]
    if idle:                 # drawn last, when the booths around are done: the first of these with room
        NCC_LATER.append((grp, green, idle))
    else:                    # every booth has things of its own: the green labels join the best one's stack
        NCC[order_[0]] = green
        report['ncc_groups'].append({'booths': sorted(grp), 'host': order_[0], 'mains': [m[0][0] for m in green]})


# ---- raw-space booths (status R, พื้นที่เปล่า) with our equipment get our own green main too (owner
# 2026-12-19): few things -> a green 15/s; more than 3 plugs -> a green 30/s.  Our equipment: Socket 5Amp, the
# lights (spotlights, fluorescents, ...), Socket No Fuse, CN.  Plugs: Socket 5Amp and Socket No Fuse.  Not
# counted: Socket 15Amp and the 24-hour sockets (they have mains of their own), CE (a charge on the booth's own
# power), the customer's breakers, water and air. ----
report['raw_green'] = []
for e in E:
    pname = ALIAS.get(e['booth'], e['booth'])
    # a blank status without STD items is treated like R (owner 2026-12-19: New Rice For All, 16 S.P. HALO of ours)
    blank = e['status'] is None and not any(g == 'STD' and q for g, _, q in e['items'])
    if not (e['status'] == 'R' or blank) or not B.get(pname, {}).get('box'):
        continue
    plugs = ours = 0
    for g, hdr, q in e['items']:
        n = max(1, int(q or 1)) if isinstance(q, (int, float)) or not q else 1
        blk = BLOCK_OF.get((g, hdr))
        if blk in ('SOCKET_5A', 'SOCKET_15A_NOFUSE'):
            plugs += n; ours += n
        elif g in ('LIGHT', 'CN'):
            ours += n
    if ours:
        size = '30/s' if plugs > 3 else '15/s'
        NCC[pname] = list(NCC.get(pname, [])) + [[(size, NCC_ACI)]]
        report['raw_green'].append({'booth': pname, 'plugs': plugs, 'equipment': ours, 'main': size})


# ---- green 24-hour sockets (Socket 24 Hrs., green symbol), owner 2026-12-18: counted per island of touching
# STD booths (the same groups as above; a booth in no group is an island of its own).  Up to 3 sockets in the
# island -> one green "15/s[24]"; more -> one per 3 sockets.  Drawn in the island's booth with the most of them
# (a tie: the best pit). ----
_n24 = {}
for e in E:
    pname = ALIAS.get(e['booth'], e['booth'])
    if B.get(pname, {}).get('box'):
        n = sum(max(1, int(q or 1)) for g, hdr, q in e['items'] if BLOCK_OF.get((g, hdr)) == 'SOCKET_24H')
        if n:
            _n24[pname] = _n24.get(pname, 0) + n
H24 = {}             # host booth -> number of green 15/s[24] mains drawn there
report['h24_islands'] = []
_isl = {}
for pname, n in _n24.items():
    _isl.setdefault(_root(pname) if pname in STD_BOOTH else pname, []).append(pname)
for members in sorted(_isl.values()):
    n = sum(_n24[m] for m in members)
    def _h24_key(m):
        ch = pit_choices(B[m]['box'])
        return (-_n24[m], ch[0][0] if ch else 1e9, m)
    host = min(members, key=_h24_key)
    H24[host] = -(-n // 3)
    report['h24_islands'].append({'booths': sorted(members), 'sockets': n, 'host': host, 'mains': H24[host]})


# ---- pits (owner 2026-12-18): no more than 5 mains up one sub-pit; big mains are spread over pits (3 x 100/T
# all at 16A3 -> one stays, two go to 16A4).  Big mains (owner confirmed): at most 200 A of
# breakers per sub-pit. ----
PIT_MAX_MAINS, PIT_MAX_AMPS = 5, 200
PIT_LOAD = {}        # sub-pit -> [mains, amps]


def amps_of(parts):
    m = re.search(r'(\d+)/', ''.join(p[0] for p in parts))
    return int(m.group(1)) if m else 0


def split_mains(mains):
    """Split a booth's mains so no block needs more than 5 mains or 200 A from its pit.  A "+Set" row stays with
    its main.  Biggest first, each into the lightest block with room; the block with the booth's first main comes
    first (it carries the symbols and the best pit)."""
    units = []
    for i, m in enumerate(mains):
        if m[1] == SETROW and units:
            units[-1].append(i)
        else:
            units.append([i])
    cnt = len(units)
    amps = [amps_of(mains[u[0]][0]) for u in units]
    nb = max(1, -(-cnt // PIT_MAX_MAINS), -(-sum(amps) // PIT_MAX_AMPS))
    while True:
        blocks = [[] for _ in range(nb)]
        load = [[0, 0] for _ in range(nb)]
        ok = True
        for j in sorted(range(cnt), key=lambda j: (-amps[j], j)):
            room = [b for b in range(nb) if load[b][0] < PIT_MAX_MAINS and load[b][1] + amps[j] <= PIT_MAX_AMPS]
            if not room:
                ok = False
                break
            b = min(room, key=lambda b: (load[b][1], load[b][0], b))
            blocks[b].append(j)
            load[b][0] += 1
            load[b][1] += amps[j]
        if ok or nb >= cnt:
            break
        nb += 1
    blocks = sorted((sorted(b) for b in blocks if b), key=lambda b: b[0])
    return [[mains[i] for j in b for i in units[j]] for b in blocks]


def _pit_fits(pit, mains):
    real = [m for m in mains if m[1] != SETROW]
    c, a = PIT_LOAD.get(pit, (0, 0))
    return c + len(real) <= PIT_MAX_MAINS and a + sum(amps_of(m[0]) for m in real) <= PIT_MAX_AMPS


def record_mains(name, mains, pit, info_pit):
    c = info_pit[pit[0]]
    PIT_USED[pit[0]].append(name)
    load = PIT_LOAD.setdefault(pit[0], [0, 0])
    for parts, sym in mains:
        if sym == SETROW:
            continue
        load[0] += 1
        load[1] += amps_of(parts)
        MAINS.append((name, ''.join(p[0] for p in parts)))
        report['mains'].append([name, ''.join(p[0] for p in parts), pit[0], round(c[4], 1), c[5]])


def near_pits(box, mains=(), skip=(), allow_out=False):
    """The best sub-pit for the booth and any nearly as good, leaving out pits that are full (5 mains / 200 A)
    and those in skip.  A second block of the booth goes up a free sub-pit of the same pit first (owner
    2026-12-18: two 100/T from 16A3 to 16A4).
    A main goes up a pit inside its own booth only; only a booth with no pit inside at all uses one outside it
    (owner 2026-12-19).  allow_out: the pits inside are full or have no room for the labels (noted).
    A booth whose nearest pit is behind a hall partition gets a main distribution cabinet (cabinet_for)."""
    allc = pit_choices(box)
    if allc and allc[0][1] == 'CAB':
        name_ = cabinet_for(box, mains, allc[0][6])
        if not name_:
            return [], {}
        c = CABINETS[name_]
        return [(name_, c['pt'][0], c['pt'][1], 0.0)], {name_: (0.0, name_, c['pt'][0], c['pt'][1], allc[0][4],
                                                                 'cabinet')}
    has_in = any(c[5] == 'in the booth' for c in allc)
    ch = [c for c in allc if c[1] not in skip and _pit_fits(c[1], mains)]
    if has_in and not allow_out:
        ch = [c for c in ch if c[5] == 'in the booth']
    if not ch:
        return [], {}
    sib = {u[:-1] for u in skip}
    if any(c[1][:-1] in sib for c in ch):
        best = ch[0][0]
        ch = sorted(ch, key=lambda c: (c[1][:-1] not in sib, c[0]))
        ch = [(min(c[0], best),) + tuple(c[1:]) if c[1][:-1] in sib else c for c in ch]
    return [(c[1], c[2], c[3], c[0]) for c in ch if c[0] <= ch[0][0] + 4.5][:6], {c[1]: c for c in ch}


def has_pit_inside(box):
    return any(c[5] == 'in the booth' for c in pit_choices(box))


MAINS = []          # (booth, label text) for every main drawn
for e in E:
    name = e['booth']
    pname = ALIAS.get(name, name)
    std = {h: q for g, h, q in e['items'] if g == 'STD'}
    info = B.get(pname)
    if not info or not info.get('box'):
        report['not_on_plan'].append([e['sheet'], name, e['status'], e['company'], [i for i in e['items'] if i[0] != 'STD']])
        continue
    box = info['box']
    tb = names_in(box)
    # fill
    flu = std.get('FLU 14W', 0) or 0
    soc = (std.get('5A SOC KET', 0) or 0) + (std.get('15A SOC KET', 0) or 0)
    if e['status'] is None and any(std.values()):    # owner 2026-12-19: E16-E27 kept for now; ask in a new event
        report['fill']['blank_status_ask'].append(name)
    if e['status'] != 'R' and std:
        # 3x3 standard and booths made of 2 or 3 of them (3x6 ฟลู 4 ปลั๊ก 2, 3x9 ฟลู 6 ปลั๊ก 3: owner 2026-12-19)
        if (flu, soc) in ((2, 1), (4, 2), (6, 3)):
            add_fill(box, YELLOW); report['fill']['yellow'].append(name)
        elif flu == 1 and soc == 1:
            add_fill(box, BLUE); report['fill']['blue'].append(name)
        else:
            report['fill']['none_asked'].append([name, 'FLU %s / ปลั๊ก %s' % (flu, soc)])
    mains, split_ok, toks, notes = tokens_for(e, NCC.pop(pname, ()), H24.pop(pname, 0))
    if notes:
        report['notes'].append([name] + notes)
    if not mains and not toks:
        continue
    chunks = split_mains(mains) if mains else [[]]
    if len(chunks) > 1:
        report['notes'].append([name, 'เมนแบ่งขึ้น %d หลุม (หลุมละไม่เกิน 5 เมน / 200A)' % len(chunks)])
    used, all_ok, kmin = [], True, None
    for ci, chunk in enumerate(chunks):
        pits, info_pit = [], {}
        if chunk:                   # the best pit, and any pit nearly as good: the layout picks between them
            pits, info_pit = near_pits(box, chunk, used)
        ok = False
        sib = [p_ for p_ in pits if p_[0][:-1] in {u[:-1] for u in used}]
        if sib:                     # a second block: the same pit's other sub-pits first, inside the booth only
            k, ok, pit, outside = layout_booth(box, tb, specs_for(chunk, split_ok), [], sib, outer_ok=False)
        if not ok and (pits or not chunk):
            k, ok, pit, outside = layout_booth(box, tb, specs_for(chunk, split_ok) if chunk else [],
                                               toks if ci == 0 else [], pits)
        if not ok and chunk and has_pit_inside(box):
            # the pits inside the booth are full or leave no room for the labels: a pit outside (noted)
            tried = {p_[0] for p_ in pits}
            pits2, info2 = near_pits(box, chunk, used, allow_out=True)
            pits2 = [p_ for p_ in pits2 if p_[0] not in tried]
            if pits2:
                k, ok, pit, outside = layout_booth(box, tb, specs_for(chunk, split_ok), toks if ci == 0 else [],
                                                   pits2)
                if ok:
                    info_pit = info2
                    report['notes'].append([name, 'หลุมในบูธเต็มหรือไม่มีที่วาง ใช้หลุมนอกบูธ'])
        if chunk and not ok and not pits:
            report['notes'].append([name, 'ไม่มีหลุมใกล้บูธ'])
        if not ok:
            all_ok = False
            report['notes'].append([name, 'ที่ในบูธไม่พอ วางไม่ครบ'])
            break
        kmin = k if kmin is None else min(kmin, k)
        if outside:
            report['notes'].append([name, 'วางบางส่วนไว้นอกบูธ (หน้าบูธ)'])
        if pit:
            record_mains(name, chunk, pit, info_pit)
            used.append(pit[0])
    report['drawn'].append([name, len(toks) + len(mains), round(kmin, 2) if kmin else None, all_ok])

# the green labels of the groups left for last: in the first booth of the group where they fit inside, else in
# front of the first one
for grp, green, idle in NCC_LATER:
    mains = [(m, None) for m in green]
    specs = [block_spec(mains, None, False)]
    for i, n in enumerate(idle + idle[:1]):
        box = B[n]['box']
        pits, info_pit = near_pits(box, mains)
        k, ok, pit, outside = layout_booth(box, names_in(box), specs, [], pits, outer_ok=i == len(idle))
        if ok:
            break
    if not ok and has_pit_inside(B[idle[0]]['box']):     # pits inside full or no room: a pit outside (noted)
        n = idle[0]
        box = B[n]['box']
        pits, info_pit = near_pits(box, mains, allow_out=True)
        k, ok, pit, outside = layout_booth(box, names_in(box), specs, [], pits)
        if ok:
            report['notes'].append([n, 'หลุมในบูธเต็มหรือไม่มีที่วาง ใช้หลุมนอกบูธ'])
    report['ncc_groups'].append({'booths': sorted(grp), 'host': n, 'mains': [m[0][0] for m in green]})
    if not ok:
        report['notes'].append([n, 'เมนของเรา (สีเขียว) วางไม่ได้'])
        continue
    if outside:
        report['notes'].append([n, 'เมนของเรา (สีเขียว) วางไว้นอกบูธ (หน้าบูธ)'])
    record_mains(n, mains, pit, info_pit)
draw_cabinets()


# ---- a booth with an installation drawing (Utility Service ✓, Wingdings "ü"): red frame and red name
# (owner 2026-12-18).  "รอ" (drawing still to come) stays as it is. ----
report['design'] = []
DESIGN = sorted({ALIAS.get(e['booth'], e['booth']) for e in E if e.get('util') == 'ü'})


def _smallest_box(x, y):
    inside = [b for b in ALL_BOXES if _contains(b, x, y)]
    return min(inside, key=lambda b: (b[2] - b[0]) * (b[3] - b[1])) if inside else None


_NAME_ENTS = []
for _t in msp.query('TEXT MTEXT'):
    if _t.dxf.layer == NAME_LAYER:
        _tb = _true_box(_t)
        if _tb:
            _NAME_ENTS.append((_t, (_tb[0] + _tb[2]) / 2, (_tb[1] + _tb[3]) / 2))
for pname in DESIGN:
    info = B.get(pname)
    if not info or not info.get('box'):
        continue                                          # not on the plan: listed in not_on_plan already
    x0, y0, x1, y1 = box = info['box']
    msp.add_lwpolyline([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], close=True, dxfattribs={'layer': 'ELE-DESIGN'})
    named = 0
    for t, cx, cy in _NAME_ENTS:
        if _smallest_box(cx, cy) is box:
            t.dxf.color = 1
            if t.dxftype() == 'MTEXT':
                t.text = re.sub(r'\\[Cc]\d+;', '', t.text)    # inline colours would override the red
            named += 1
    report['design'].append([pname, named])

# fills go to the back
order = dict(msp.get_redraw_order())
for i, h in enumerate(fills):
    order[h.dxf.handle] = '%X' % (i + 1)
msp.set_redraw_order(order)

doc.saveas(out)
json.dump(report, open(rjson, 'w'), ensure_ascii=False, indent=1)
report['names_shrunk'] = NAMES_SHRUNK
print('dimensions removed', dims_removed, 'symbol parts made dark green', GREEN_RECOLOURED)
print('booths with an installation drawing (red frame)', len(report['design']), 'without a red name',
      [d[0] for d in report['design'] if not d[1]])
print('STD groups', len(report['ncc_groups']), 'green mains', sum(len(g['mains']) for g in report['ncc_groups']),
      'by size', sorted(__import__('collections').Counter(len(g['booths']) for g in report['ncc_groups']).items()))
print('green 24 h islands', [(g['host'], g['sockets'], g['mains']) for g in report['h24_islands']],
      'busiest pits', sorted(PIT_LOAD.items(), key=lambda kv: -kv[1][0])[:4])
print('mains', len(MAINS), 'pits by kind', dict(__import__('collections').Counter(m[4] for m in report['mains'])))
print('size texts removed', sizes_removed, 'name texts restyled', restyled, 'names shrunk to fit', NAMES_SHRUNK)
print('drawn', len(report['drawn']), 'fills', len(fills), 'not on plan', len(report['not_on_plan']),
      'no symbol', report['no_symbol'], 'tight', [d for d in report['drawn'] if not d[3] or d[2] < 1])
