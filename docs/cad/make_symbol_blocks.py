"""Convert the owner's CAD symbol sheet (docs/cad/symbol-legend.pdf, vector) into DXF blocks.

Needs: pip install ezdxf pymupdf numpy.  Usage from Python:
    import ezdxf, sys; sys.path.insert(0, 'docs/cad'); import make_symbol_blocks as SB
    doc = ezdxf.readfile('plan.dxf'); SB.add_blocks(doc)
    msp.add_blockref('CE', (x, y), dxfattribs={'xscale': s, 'yscale': s})   # s = wanted circle radius / SB.BLOCKINFO['CE']['r']
Block names and meanings: docs/floor-plan-holes.md, "AutoCAD block names".

add_blocks(doc) defines one BLOCK per symbol, geometry copied exactly from the PDF.
Units: mm. Each block's base point is the centre of its main circle (circle symbols)
or the centre of its bounding box (others). BLOCKINFO[name] = dict(r=main circle radius or None).
"""
import math, os, numpy as np, pymupdf as fitz, ezdxf
from ezdxf import colors

PDF = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'symbol-legend.pdf')
PT = 25.4 / 72
PAGE_H = 842

# symbol regions on the 150-dpi render (x0, y0, x1, y1) -> block name, legend text
S = 72 / 150
REGIONS = [
    ('SPOTLIGHT_WARM', 'Spotlight Warm', (18, 545, 64, 594)),
    ('SPOTLIGHT_WARM_TAIL', 'Spotlight Warm', (80, 545, 160, 594)),
    ('DOWN_LIGHT', 'Down Light', (72, 600, 132, 660)),
    ('FLOODLIGHT_WARM_100', 'Floodlight Warm', (76, 662, 158, 708)),
    ('FLOODLIGHT_100', 'Floodlight', (76, 708, 158, 750)),
    ('FLOODLIGHT_WARM_30', 'Floodlight Warm', (122, 455, 204, 500)),
    ('FLOODLIGHT_WARM_50', 'Floodlight Warm', (24, 484, 106, 530)),
    ('FLOODLIGHT_30', 'Floodlight', (222, 434, 302, 480)),
    ('FLOODLIGHT_50', 'Floodlight', (222, 484, 302, 530)),
    ('CE', 'CE', (78, 772, 126, 822)),
    ('CN', 'ต่อไฟให้ลูกค้า', (78, 822, 126, 870)),
    ('SOCKET_5A', 'Socket 5Amp', (78, 873, 126, 923)),
    ('SOCKET_24H', 'Socket 24 Hrs.', (76, 928, 126, 978)),
    ('SOCKET_15A_24H_2P', 'Socket15A 24 Hrs. 2รู', (76, 978, 126, 1028)),
    ('SOCKET_TV', 'Socket TV', (70, 1036, 120, 1085)),
    ('COMPRESSED_AIR', 'Compressed Air', (68, 1088, 128, 1140)),
    ('SPOTLIGHT_ARM', 'Spotlight with arm', (478, 550, 562, 600)),
    ('SPOTLIGHT_STD', 'Spotlight standard', (478, 610, 526, 662)),
    ('FLUORESCENT', 'Fluorescent', (478, 678, 546, 706)),
    ('HALOGEN_25', 'Spotlight Halogen 25cm.', (480, 728, 544, 760)),
    ('HALOGEN_15', 'Spotlight Halogen 15cm.', (480, 776, 524, 808)),
    ('TRACK_LIGHT', 'Track Light', (456, 826, 550, 874)),
    ('AIR_SUPPLY', 'Air Supply', (478, 880, 530, 932)),
    ('WD_SINK', 'Water&Drain Supply+Sink', (478, 935, 530, 985)),
    ('WD_SUPPLY', 'Water&Drain Supply', (480, 993, 532, 1045)),
    ('SOCKET_15A_NOFUSE', 'Socket 15Amp No Fuse', (486, 1048, 534, 1095)),
    ('SOCKET_15A', 'Socket 15Amp', (486, 1095, 534, 1141)),
    ('CB_1P', 'ตำแหน่งตู้ CB', (85, 1215, 188, 1283)),
    ('CB_3P', 'ตำแหน่งตู้ CB', (231, 1215, 334, 1283)),
    ('STD_BOOTH', 'STD ฟลู2ปลั๊ก1', (560, 1168, 650, 1258)),
]
BLOCKINFO = {}


def P(p):
    return (p.x * PT, (PAGE_H - p.y) * PT)


def subpaths(d):
    """Split a PyMuPDF drawing into lists of points (closed flag per subpath)."""
    out, cur = [], []
    for it in d['items']:
        k = it[0]
        if k == 're':
            r = it[1]
            out.append(([fitz.Point(r.x0, r.y0), fitz.Point(r.x1, r.y0), fitz.Point(r.x1, r.y1), fitz.Point(r.x0, r.y1)], True)); continue
        if k == 'qu':
            q = it[1]
            out.append(([q.ul, q.ur, q.lr, q.ll], True)); continue
        a = it[1]
        if cur and abs(cur[-1].x - a.x) + abs(cur[-1].y - a.y) > 1e-3:
            out.append((cur, False)); cur = []
        if not cur: cur = [a]
        if k == 'l':
            cur.append(it[2])
        elif k == 'c':
            p0, c1, c2, p3 = it[1], it[2], it[3], it[4]
            for t in np.linspace(0, 1, 9)[1:]:
                u = 1 - t
                cur.append(p0 * (u ** 3) + c1 * (3 * u * u * t) + c2 * (3 * u * t * t) + p3 * (t ** 3))
    if cur: out.append((cur, False))
    res = []
    for pts, cl in out:
        if len(pts) > 2 and abs(pts[0].x - pts[-1].x) + abs(pts[0].y - pts[-1].y) < 1e-3:
            pts = pts[:-1]; cl = True
        res.append(([P(p) for p in pts], cl or d.get('closePath')))
    return res


def fit_circle(pts):
    a = np.array(pts)
    if len(a) < 16: return None
    A = np.c_[2 * a, np.ones(len(a))]
    b = (a ** 2).sum(1)
    cx, cy, c = np.linalg.lstsq(A, b, rcond=None)[0]
    r = math.sqrt(c + cx * cx + cy * cy)
    err = np.abs(np.hypot(a[:, 0] - cx, a[:, 1] - cy) - r).max()
    return (cx, cy, r) if err < r * 0.03 else None


def tc(rgb):
    return colors.rgb2int(tuple(int(round(v * 255)) for v in rgb))


def emit(space, d, off=(0, 0), layer='0', lw=None):
    """Write one PDF drawing into a DXF layout, shifted by -off. Returns circles found."""
    ox, oy = off
    circles = []
    sps = [([(x - ox, y - oy) for x, y in pts], cl) for pts, cl in subpaths(d)]
    if d['type'] in ('f', 'fs') and d.get('fill') is not None:
        h = space.add_hatch(dxfattribs={'layer': layer})
        h.set_solid_fill(color=7, style=0, rgb=tuple(int(round(v * 255)) for v in d['fill']))
        for pts, _ in sps:
            if len(pts) >= 2: h.paths.add_polyline_path(pts, is_closed=True)
    if d['type'] in ('s', 'fs') and d.get('color') is not None:
        for pts, cl in sps:
            c = fit_circle(pts) if cl else None
            at = {'layer': layer}
            if lw == 'pdf':
                w = (d.get('width') or 0.7) * PT * 100
                at['lineweight'] = min(ezdxf.lldxf.const.VALID_DXF_LINEWEIGHTS, key=lambda v: abs(v - w))
            elif lw: at['lineweight'] = lw
            if c:
                e = space.add_circle((c[0], c[1]), c[2], dxfattribs=at); circles.append(c)
            else:
                e = space.add_lwpolyline(pts, close=cl, dxfattribs=at)
            e.dxf.true_color = tc(d['color'])
    return circles


def drawings():
    return fitz.open(PDF)[0].get_drawings()


def region_members(dr):
    """name -> list of drawing indexes whose bbox lies inside the region."""
    mem = {}
    for name, _, (x0, y0, x1, y1) in REGIONS:
        X0, Y0, X1, Y1 = x0 * S, y0 * S, x1 * S, y1 * S
        mem[name] = [i for i, d in enumerate(dr) if d['rect'].x0 >= X0 and d['rect'].x1 <= X1 and d['rect'].y0 >= Y0 and d['rect'].y1 <= Y1]
    return mem


def add_blocks(doc, dr=None):
    dr = dr or drawings()
    mem = region_members(dr)
    bases = {}
    for name, label, _ in REGIONS:
        idx = mem[name]
        # base point: biggest stroked circle centre, else bbox centre
        best = None
        for i in idx:
            for pts, cl in subpaths(dr[i]):
                c = fit_circle(pts) if cl and dr[i]['type'] in ('s', 'fs') else None
                if c and (best is None or c[2] > best[2]): best = c
        if best:
            base = (best[0], best[1]); r = best[2]
        else:
            R = fitz.Rect(dr[idx[0]]['rect'])
            for i in idx[1:]: R |= dr[i]['rect']
            base = ((R.x0 + R.x1) / 2 * PT, (PAGE_H - (R.y0 + R.y1) / 2) * PT); r = None
        if name in doc.blocks: doc.blocks.delete_block(name, safe=False)
        b = doc.blocks.new(name=name, dxfattribs={'description': label})
        for i in idx: emit(b, dr[i], base, lw=-2)  # ByBlock: the INSERT decides
        BLOCKINFO[name] = {'r': r, 'label': label, 'n': len(idx)}
        bases[name] = base
    return mem, bases
