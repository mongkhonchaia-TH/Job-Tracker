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
SB.add_blocks(doc)
B = json.load(open(bjson))
E = json.load(open(ejson))

# ---------------- layers, style, colours ----------------
for name, aci in [('ELE-STD-FILL', 7), ('ELE-SYMBOL', 3), ('ELE-POWER', 5), ('ELE-LIGHTING', 1)]:
    if name not in doc.layers:
        doc.layers.add(name, color=aci)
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
LH = 0.32           # breaker labels: 1.6 mm capitals on paper (booth names are 0.5 m = 2.5 mm)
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


report = {'drawn': [], 'not_on_plan': [], 'no_symbol': [], 'notes': [], 'fill': {'yellow': [], 'blue': [], 'none_asked': []}}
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


def flow(tokens, rect, k, gap):
    """Fit as many tokens as possible into rect in centred rows. Returns (placements, rest)."""
    rx0, ry0, rx1, ry1 = rect
    avail_w, avail_h = rx1 - rx0, ry1 - ry0
    rows, row, rw, used_h, rest = [], [], 0.0, 0.0, list(tokens)
    while rest:
        t = rest[0]
        w, h = t['w'] * k, t['h'] * k
        if w > avail_w or h > avail_h:
            break
        if row and not row[-1].get('own_row') and not t.get('own_row') and not t.get('row_start') \
                and rw + gap + w <= avail_w:
            row.append(t); rw += gap + w; rest.pop(0); continue
        if row:
            rows.append((row, rw)); used_h += max(q['h'] * k for q in row) + gap; row, rw = [], 0.0
        if used_h + h > avail_h + 1e-9:
            break
        row, rw = [t], w; rest.pop(0)
    if row:
        rows.append((row, rw)); used_h += max(q['h'] * k for q in row)
    placements = []
    y = (ry0 + ry1) / 2 + used_h / 2
    for row, rw in rows:
        hgt = max(q['h'] * k for q in row)
        x = (rx0 + rx1) / 2 - rw / 2
        for t in row:
            placements.append((t, x, y - hgt / 2))
            x += t['w'] * k + gap
        y -= hgt + gap
    return placements, rest


def layout_booth(box, textboxes, tokens, draw=True):
    """Place tokens inside the booth, never over its name/size text: below it, then above, right, left."""
    x0, y0, x1, y1 = box
    m = 0.06
    if textboxes:
        tx0 = min(t[0] for t in textboxes) - 0.05; ty0 = min(t[1] for t in textboxes) - 0.05
        tx1 = max(t[2] for t in textboxes) + 0.05; ty1 = max(t[3] for t in textboxes) + 0.05
    else:
        tx0 = tx1 = (x0 + x1) / 2; ty0 = ty1 = y1 - m
    bands = [(x0 + m, y0 + m, x1 - m, ty0),        # below the name
             (x0 + m, ty1, x1 - m, y1 - m),        # above the name
             (tx1, ty0, x1 - m, ty1),              # right of the name
             (x0 + m, ty0, tx0, ty1)]              # left of the name
    bands = sorted(bands, key=lambda r: -max(0, r[2] - r[0]) * max(0, r[3] - r[1]))
    for k in K_STEPS:
        gap = 0.08 * k
        rest, allp = list(tokens), []
        for r in bands:
            if r[2] - r[0] <= 0 or r[3] - r[1] <= 0:
                continue
            p, rest = flow(rest, r, k, gap)
            allp += p
            if not rest:
                break
        if not rest:
            break
    if draw:
        for t, x, cy in allp:
            t['draw'](x, cy, k)
    return k, not rest


def sym_token(block, qty, show_qty):
    ex = BEXT[block]
    bw, bh = (ex[2] - ex[0]) * S, (ex[3] - ex[1]) * S
    label = str(qty) if show_qty else ''
    tw = text_w(label, TH) if label else 0
    w = bw + (0.05 + tw if label else 0)

    def draw(x, cy, k, block=block, ex=ex, label=label):
        s = S * k
        bx = x - ex[0] * s
        by = cy - (ex[1] + ex[3]) / 2 * s
        msp.add_blockref(block, (bx, by), dxfattribs={'layer': 'ELE-SYMBOL', 'xscale': s, 'yscale': s})
        PLACED.append((x, cy - bh * k / 2, x + w * k, cy + bh * k / 2))
        if label:
            t = msp.add_mtext(label, dxfattribs={'layer': 'ELE-SYMBOL', 'style': 'ELE_ARIAL', 'char_height': TH * k,
                                                  'color': NUM_ACI.get(block, 3)})
            t.set_location((x + (ex[2] - ex[0]) * s + 0.05 * k, cy), attachment_point=MA.MIDDLE_LEFT)
    return {'w': w, 'h': max(bh, TH), 'draw': draw}


PLACED = []         # boxes of every label and symbol drawn, so pit circles keep off them


def label_token(parts, own_row=True, main=False):
    """parts: list of (text, aci). One MTEXT with inline colours. A main (one breaker) gets a line to a pit."""
    plain = ''.join(p[0] for p in parts)
    w = text_w(plain, LH)
    content = ''.join('\\C%d;%s' % (aci, txt) for txt, aci in parts)
    layer = 'ELE-POWER' if parts[0][1] == 5 else 'ELE-LIGHTING'
    # side-by-side mains need a clear gap, or "15/s 15/s" reads as "15/s15/s"
    tok = {'w': w + (0.7 * LH if not own_row else 0), 'h': LH * 1.3, 'own_row': own_row, 'text': plain}
    if main:
        tok['main'] = {'aci': parts[0][1], 'layer': layer}

    def draw(x, cy, k):
        t = msp.add_mtext(content, dxfattribs={'layer': layer, 'style': 'ELE_ARIAL', 'char_height': LH * k})
        t.set_location((x, cy), attachment_point=MA.MIDDLE_LEFT)
        tok['placed'] = (x, cy - LH * k * 0.6, x + w * k, cy + LH * k * 0.6)
        PLACED.append(tok['placed'])
    tok['draw'] = draw
    return tok


def tokens_for(e):
    toks, notes = [], []
    items = e['items']
    has_breaker = any(g in ('PWR', 'LIG') for g, _, _ in items)
    d = days(e['date'])
    # breaker labels first
    labels = []      # one entry per main (owner 2026-12-18: two 15/s mains are two labels, never "15/s x2")
    for g, hdr, q in items:
        if g in ('PWR', 'LIG'):
            txt, h24 = breaker(hdr)
            aci = 5 if g == 'PWR' else 1
            parts = [(txt, aci)]
            if h24:
                parts.append(('[24]', 1))
            for _ in range(max(1, int(q or 1))):
                labels.append(list(parts))
    sets = [(hdr, q) for g, hdr, q in items if g == 'SET']
    if sets:
        if d is None:
            notes.append('ไฟก่อสร้างไม่มีวันที่: %r' % e['date'])
        if has_breaker:
            labels[-1] = labels[-1] + [(' +Set %s' % (d or '?'), 1)]
        else:
            for hdr, q in sets:
                txt, _ = breaker(hdr)
                for _ in range(max(1, int(q or 1))):
                    labels.append([('Set%s %s' % (txt, d or '?'), 1)])
    one_row, split, narrow = [], [], []
    if labels:
        one_row = [label_token(parts, own_row=False, main=True) for parts in labels]   # side by side
        split = [label_token(parts, main=True) for parts in labels]                    # one per line
        # narrow booths: the construction part on its own line, "+Set 22,23" under the breaker,
        # "Set15/s" over its dates
        for parts in labels:
            head = [p for p in parts if not p[0].startswith(' +Set')]
            tail = [(p[0].strip(), p[1]) for p in parts if p[0].startswith(' +Set')]
            if len(head) == 1 and head[0][0].startswith('Set') and ' ' in head[0][0]:
                a, b = head[0][0].split(' ', 1)
                head, tail = [(a, head[0][1])], [(b, head[0][1])]
            narrow.append(label_token(head, main=True))
            if tail:
                narrow.append(label_token(tail))
    # symbols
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
        if blk:
            toks.append(sym_token(blk, q, q != 1))
        else:
            report['no_symbol'].append([e['booth'], g, hdr, q])
    if toks:
        toks[0]['row_start'] = True
    return (one_row + toks, split + toks, narrow + toks), notes


MAINS = []          # (booth, box, label token) for every main drawn
for e in E:
    name = e['booth']
    pname = ALIAS.get(name, name)
    std = {h: q for g, h, q in e['items'] if g == 'STD'}
    if True:
        info = B.get(pname)
    if not info or not info.get('box'):
        report['not_on_plan'].append([e['sheet'], name, e['status'], e['company'], [i for i in e['items'] if i[0] != 'STD']])
        continue
    box = info['box']
    tb = names_in(box)
    # fill
    flu = std.get('FLU 14W', 0) or 0
    soc = (std.get('5A SOC KET', 0) or 0) + (std.get('15A SOC KET', 0) or 0)
    if e['status'] != 'R' and std:
        if flu == 2 and soc == 1:
            add_fill(box, YELLOW); report['fill']['yellow'].append(name)
        elif flu == 1 and soc == 1:
            add_fill(box, BLUE); report['fill']['blue'].append(name)
        else:
            report['fill']['none_asked'].append([name, 'FLU %s / ปลั๊ก %s' % (flu, soc)])
    variants, notes = tokens_for(e)
    if notes:
        report['notes'].append([name] + notes)
    if variants[0]:
        # keep the first variant that fits at the largest size (one row > per breaker > narrow)
        best = None
        for i, v in enumerate(variants):
            kv, okv = layout_booth(box, tb, v, draw=False)
            score = (okv, kv, -i)
            if best is None or score > best[0]:
                best = (score, v)
        toks = best[1]
        k, ok = layout_booth(box, tb, toks)
        report['drawn'].append([name, len(toks), round(k, 2), ok])
        if not ok:
            report['notes'].append([name, 'ที่ในบูธไม่พอ วางไม่ครบ'])
        MAINS.extend((name, box, t) for t in toks if t.get('main'))

# ---------------- a pit for every main (owner, 2026-12-18) ----------------
# The ELE Summary gives no pit, so choose one: a pit inside the booth first; otherwise the nearest pit in the
# aisle beside it (that is in front of the booth, used only when needed); a pit under another booth last,
# because the cable would cross that booth. One main per sub-pit. A circle on the sub-pit dot and a line to
# the main's label, in the label's colour.
SUBPITS, _, _ = PITS.read_pits(msp)
ALL_BOXES = [v['box'] for v in B.values() if v.get('box')]
AISLE, OTHER = 3.0, 4.5     # extra cost (m) of a pit in the aisle / under another booth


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


def _end_point(px, py, placed):
    x0, y0, x1, y1 = placed
    ex, ey = min(max(px, x0), x1), min(max(py, y0), y1)
    if x0 < px < x1 and y0 < py < y1:
        ex, ey = x0, (y0 + y1) / 2
    return ex, ey


def _crossings(px, py, ex, ey, box):
    """Extra cost for a line that crosses another booth (the cable would run through it) or a booth name."""
    cost = 0.0
    lo_x, hi_x, lo_y, hi_y = min(px, ex), max(px, ex), min(py, ey), max(py, ey)
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    for b in ALL_BOXES:
        if b is box or b[2] < lo_x or b[0] > hi_x or b[3] < lo_y or b[1] > hi_y:
            continue
        if b[0] <= cx <= b[2] and b[1] <= cy <= b[3]:
            continue          # a big area that contains this booth
        if b[0] <= px <= b[2] and b[1] <= py <= b[3]:
            continue          # the pit's own booth: already costed in _where
        if _seg_hits(px, py, ex, ey, (b[0] + 0.05, b[1] + 0.05, b[2] - 0.05, b[3] - 0.05)):
            cost += OTHER
    for t in NAME_BOXES:
        if not (t[2] < lo_x or t[0] > hi_x or t[3] < lo_y or t[1] > hi_y) and _seg_hits(px, py, ex, ey, t):
            cost += 1.0
    return cost


def _where(px, py, box):
    dx = max(box[0] - px, 0, px - box[2])
    dy = max(box[1] - py, 0, py - box[3])
    d = math.hypot(dx, dy)
    if d == 0:
        return d, 'in the booth', 0.0
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    for b in ALL_BOXES:
        if b is box or (b[0] <= cx <= b[2] and b[1] <= cy <= b[3]):
            continue          # the booth itself, or a big area that contains it
        if b[0] <= px <= b[2] and b[1] <= py <= b[3]:
            return d, 'under another booth', OTHER
    return d, 'aisle', AISLE


pairs = []
for i, (bname, box, tok) in enumerate(MAINS):
    if 'placed' not in tok:
        continue
    for j, sp in enumerate(SUBPITS):
        d, kind, extra = _where(sp[1], sp[2], box)
        if d < 20:
            ex, ey = _end_point(sp[1], sp[2], tok['placed'])
            extra += _crossings(sp[1], sp[2], ex, ey, box)
            extra += 0.25 * math.hypot(ex - sp[1], ey - sp[2])     # shorter lines first
            if any(r[0] - 0.25 < sp[1] < r[2] + 0.25 and r[1] - 0.25 < sp[2] < r[3] + 0.25 for r in PLACED):
                extra += 2.0                                 # the pit circle would sit on a label or symbol
            pairs.append((d + extra, i, j, d, kind))
pairs.sort()
taken_m, taken_p, chosen = set(), set(), {}
for cost, i, j, d, kind in pairs:
    if i in taken_m or j in taken_p:
        continue
    taken_m.add(i); taken_p.add(j); chosen[i] = (j, d, kind)


def _cross(a, b, c, d):
    """True if segment a-b crosses segment c-d."""
    def o(p, q, r):
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    return o(a, b, c) * o(a, b, d) < 0 and o(c, d, a) * o(c, d, b) < 0


# Within one booth, give its pits to its labels in the order that keeps lines short, apart and off the other
# labels (C09, F05 had lines crossing each other and running through the next label).
by_booth = {}
for i in chosen:
    by_booth.setdefault(MAINS[i][0], []).append(i)
for bname, idx in by_booth.items():
    if not 2 <= len(idx) <= 6:
        continue
    pits_ = [chosen[i][0] for i in idx]
    best = None
    for perm in __import__('itertools').permutations(pits_):
        segs, cost = [], 0.0
        for i, j in zip(idx, perm):
            px, py = SUBPITS[j][1], SUBPITS[j][2]
            ex, ey = _end_point(px, py, MAINS[i][2]['placed'])
            segs.append(((px, py), (ex, ey)))
            cost += math.hypot(ex - px, ey - py)
            if math.hypot(ex - px, ey - py) < 0.5:
                cost += 10.0                                 # the circle would touch its label: no line to see
            if any(r[0] - 0.25 < px < r[2] + 0.25 and r[1] - 0.25 < py < r[3] + 0.25 for r in PLACED):
                cost += 2.0                                  # the circle would sit on a label or symbol
            for r in PLACED:
                if r is not MAINS[i][2]['placed'] and _seg_hits(px, py, ex, ey, r):
                    cost += 1.5
        cost += sum(5.0 for a in range(len(segs)) for b in range(a + 1, len(segs)) if _cross(*segs[a], *segs[b]))
        if best is None or cost < best[0] - 1e-9:
            best = (cost, perm)
    for i, j in zip(idx, best[1]):
        d, kind, _ = _where(SUBPITS[j][1], SUBPITS[j][2], MAINS[i][1])
        chosen[i] = (j, d, kind)

report['mains'] = []
for i, (bname, box, tok) in enumerate(MAINS):
    if i not in chosen:
        report['mains'].append([bname, tok['text'], None, None, 'no pit found'])
        continue
    j, d, kind = chosen[i]
    name_, px, py = SUBPITS[j][:3]
    lay = tok['main']['layer']
    R = 0.22
    msp.add_circle((px, py), R, dxfattribs={'layer': lay})
    ex, ey = _end_point(px, py, tok['placed'])      # the nearest point of the label's box
    L = math.hypot(ex - px, ey - py)
    if L > R:
        sx, sy = px + (ex - px) * R / L, py + (ey - py) * R / L
        msp.add_line((sx, sy), (ex, ey), dxfattribs={'layer': lay})
    report['mains'].append([bname, tok['text'], name_, round(d, 1), kind])

# fills go to the back
order = dict(msp.get_redraw_order())
for i, h in enumerate(fills):
    order[h.dxf.handle] = '%X' % (i + 1)
msp.set_redraw_order(order)

doc.saveas(out)
json.dump(report, open(rjson, 'w'), ensure_ascii=False, indent=1)
report['names_shrunk'] = NAMES_SHRUNK
print('mains', len(MAINS), 'pits by kind', dict(__import__('collections').Counter(m[4] for m in report['mains'])))
print('size texts removed', sizes_removed, 'name texts restyled', restyled, 'names shrunk to fit', NAMES_SHRUNK)
print('drawn', len(report['drawn']), 'fills', len(fills), 'not on plan', len(report['not_on_plan']),
      'no symbol', report['no_symbol'], 'tight', [d for d in report['drawn'] if not d[3] or d[2] < 1])
