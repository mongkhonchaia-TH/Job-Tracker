"""Draw an ELE Summary onto the event plan DXF.

usage: draw_ele.py plan.dxf booths.json ele.json out.dxf report.json
Rules (owner, 2026-12-16/18): see docs/floor-plan-holes.md, "ELE Summary".
"""
import sys, json, re, math
import ezdxf
from ezdxf import bbox
from ezdxf.enums import MTextEntityAlignment as MA
sys.path.insert(0, __import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), '..'))
import make_symbol_blocks as SB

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

S = 0.06            # block scale: CE circle radius 3.0 mm on the legend -> 0.18 m on the plan
TH = 0.22           # height of quantity numbers (m)
LH = 0.26           # height of breaker labels (m)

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
_ARIAL = _fonts.make_font('arial.ttf', 1.0)


def text_w(s, h):
    return _ARIAL.text_width(s) * h * 1.04


def _wrapped_boxes():
    """MTEXT on the booth-name layer wraps inside its column width, so a name such as
    '14X12 m / 168 sq.m' can take four lines on screen.  ezdxf's bbox ignores the wrap;
    grow each box to the wrapped line count.  Key: rounded (x0, y0) of the unwrapped box."""
    out = {}
    for e in msp.query('MTEXT'):
        if e.dxf.layer != 'เลขบูธ':
            continue
        w = e.dxf.get('width', 0) or 0
        h = e.dxf.char_height
        try:
            b = bbox.extents([e], fast=False)
        except Exception:
            continue
        if not b.has_data:
            continue
        paras = [p for p in e.plain_text().split('\n')]
        n0 = len(paras)
        n = 0
        for para in paras:
            if w <= 0:
                n += 1
                continue
            lines, cur = 1, ''
            for word in para.split():
                t = (cur + ' ' + word).strip()
                if cur and text_w(t, h) > w:
                    lines, cur = lines + 1, word
                else:
                    cur = t
            n += lines
        x0, y0, x1, y1 = b.extmin.x, b.extmin.y, b.extmax.x, b.extmax.y
        if n > n0:
            dh = (y1 - y0) * (n / n0 - 1)
            ap = e.dxf.get('attachment_point', 1)
            if ap <= 3:
                y0 -= dh
            elif ap <= 6:
                y0 -= dh / 2; y1 += dh / 2
            else:
                y1 += dh
            cx = (x0 + x1) / 2
            x0, x1 = min(x0, cx - w / 2), max(x1, cx + w / 2)
        out[(round(b.extmin.x, 3), round(b.extmin.y, 3))] = [x0, y0, x1, y1]
    return out


WRAPPED = _wrapped_boxes()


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
        if row and not row[-1].get('own_row') and rw + gap + w <= avail_w:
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
    for k in [1.0, 0.85, 0.72, 0.6, 0.5, 0.42]:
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
        if label:
            t = msp.add_mtext(label, dxfattribs={'layer': 'ELE-SYMBOL', 'style': 'ELE_ARIAL', 'char_height': TH * k,
                                                  'color': NUM_ACI.get(block, 3)})
            t.set_location((x + (ex[2] - ex[0]) * s + 0.05 * k, cy), attachment_point=MA.MIDDLE_LEFT)
    return {'w': w, 'h': max(bh, TH), 'draw': draw}


def label_token(parts):
    """parts: list of (text, aci). One MTEXT with inline colours."""
    plain = ''.join(p[0] for p in parts)
    w = text_w(plain, LH)
    content = ''.join('\\C%d;%s' % (aci, txt) for txt, aci in parts)
    layer = 'ELE-POWER' if parts[0][1] == 5 else 'ELE-LIGHTING'

    def draw(x, cy, k):
        t = msp.add_mtext(content, dxfattribs={'layer': layer, 'style': 'ELE_ARIAL', 'char_height': LH * k})
        t.set_location((x, cy), attachment_point=MA.MIDDLE_LEFT)
    return {'w': w, 'h': LH * 1.3, 'draw': draw, 'own_row': True}


def tokens_for(e):
    toks, notes = [], []
    items = e['items']
    has_breaker = any(g in ('PWR', 'LIG') for g, _, _ in items)
    d = days(e['date'])
    # breaker labels first
    labels = []
    for g, hdr, q in items:
        if g in ('PWR', 'LIG'):
            txt, h24 = breaker(hdr)
            aci = 5 if g == 'PWR' else 1
            parts = [(txt, aci)]
            if h24:
                parts.append(('[24]', 1))
            if q and int(q) > 1:
                parts.append((' x%d' % int(q), aci))
            labels.append(parts)
    sets = [(hdr, q) for g, hdr, q in items if g == 'SET']
    if sets:
        if d is None:
            notes.append('ไฟก่อสร้างไม่มีวันที่: %r' % e['date'])
        if has_breaker:
            labels[-1] = labels[-1] + [(' +Set %s' % (d or '?'), 1)]
        else:
            for hdr, q in sets:
                txt, _ = breaker(hdr)
                labels.append([('Set%s %s' % (txt, d or '?'), 1)])
    one_row, split = [], []
    if labels:
        row = []
        for i, parts in enumerate(labels):
            row += ([('  ', parts[0][1])] if i else []) + parts
        one_row = [label_token(row)]
        split = [label_token(parts) for parts in labels]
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
    return (one_row + toks, split + toks), notes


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
    tb = [WRAPPED.get((round(t[1], 3), round(t[2], 3)), t[1:]) for t in info.get('texts', []) if t[0] not in ('',)]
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
    (ta, tb_), notes = tokens_for(e)
    if notes:
        report['notes'].append([name] + notes)
    if ta:
        ka, oka = layout_booth(box, tb, ta, draw=False)
        kb, okb = layout_booth(box, tb, tb_, draw=False)
        toks = ta if (oka, ka) >= (okb, kb) else tb_
        k, ok = layout_booth(box, tb, toks)
        report['drawn'].append([name, len(toks), round(k, 2), ok])
        if not ok:
            report['notes'].append([name, 'ที่ในบูธไม่พอ วางไม่ครบ'])

# fills go to the back
order = dict(msp.get_redraw_order())
for i, h in enumerate(fills):
    order[h.dxf.handle] = '%X' % (i + 1)
msp.set_redraw_order(order)

doc.saveas(out)
json.dump(report, open(rjson, 'w'), ensure_ascii=False, indent=1)
print('drawn', len(report['drawn']), 'fills', len(fills), 'not on plan', len(report['not_on_plan']),
      'no symbol', report['no_symbol'], 'tight', [d for d in report['drawn'] if not d[3] or d[2] < 1])
