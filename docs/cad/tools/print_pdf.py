"""Print a region of a plan to a vector PDF on A3 pages at a true scale (default 1:200).

    python print_pdf.py plan_ele.dxf out.pdf x0,y0,x1,y1 [scale=200] [title]

Page 1 is a key plan of the whole region with the page frames. Pages 2.. are A3 landscape windows at the scale,
overlapping a little so nothing is cut in half. At 1:200 a 0.5 m booth name prints 2.5 mm high.
Fonts for this preview: Arial -> Liberation Sans (same widths), Tahoma -> Loma (Thai), when the real fonts are not
installed. The DXF itself is not changed.
"""
import math
import sys

import ezdxf
import pymupdf
from ezdxf import bbox
from ezdxf.addons.drawing import Frontend, RenderContext, layout
from ezdxf.addons.drawing.config import BackgroundPolicy, ColorPolicy, Configuration
from ezdxf.addons.drawing.pymupdf import PyMuPdfBackend
from ezdxf.fonts import fonts
from ezdxf.math import BoundingBox2d

src, out, region = sys.argv[1], sys.argv[2], sys.argv[3]
den = float(sys.argv[4]) if len(sys.argv) > 4 else 200.0
title = sys.argv[5] if len(sys.argv) > 5 else ''
X0, Y0, X1, Y1 = [float(v) for v in region.split(',')]

doc = ezdxf.readfile(src)
msp = doc.modelspace()
units_mm = {6: 1000.0, 4: 1.0, 5: 10.0}.get(doc.header.get('$INSUNITS', 6), 1000.0)   # drawing unit in mm

# fonts that exist on this machine, for the preview only
SUBST = {'arial.ttf': 'LiberationSans-Regular.ttf', 'arialbd.ttf': 'LiberationSans-Bold.ttf', 'tahoma.ttf': 'Loma.otf'}
for st in doc.styles:
    f = (st.dxf.get('font', '') or '').lower()
    if f in SUBST and not fonts.font_manager.has_font(f):
        st.dxf.font = SUBST[f]

# only what lies in the region; LEADER renders as a black wedge in ezdxf, skip it
cache = bbox.Cache()
keep = []
for e in msp:
    if e.dxftype() == 'LEADER':
        continue
    try:
        b = bbox.extents([e], fast=True, cache=cache)
    except Exception:
        continue
    if b.has_data and b.size.x < 200 and b.size.y < 200 and b.extmax.x >= X0 and b.extmin.x <= X1 \
            and b.extmax.y >= Y0 and b.extmin.y <= Y1:
        keep.append(e)

backend = PyMuPdfBackend()
backend.set_background('#ffffff')          # draw_entities() sets no background; the backend default is black
cfg = Configuration(background_policy=BackgroundPolicy.WHITE, color_policy=ColorPolicy.COLOR)
Frontend(RenderContext(doc), backend, config=cfg).draw_entities(keep, filter_func=lambda e: True)

# One big page with the whole region at the true scale. (The backend can lay out its recording only once:
# it moves the drawing in place, so pages are cut from this big page instead.)
mm_per_unit = units_mm / den                # 1 m at 1:200 = 5 mm
big_pdf = backend.get_pdf_bytes(layout.Page(0, 0, layout.Units.mm),
                                settings=layout.Settings(fit_page=False, scale=mm_per_unit),
                                render_box=BoundingBox2d([(X0, Y0), (X1, Y1)]))
big = pymupdf.open('pdf', big_pdf)
PT = 72 / 25.4
k_big = big[0].rect.width / ((X1 - X0) * mm_per_unit * PT)   # should be 1.0
if abs(k_big - 1) > 0.01:
    raise SystemExit('scale check failed: %.3f' % k_big)


def to_big(x, y):
    """drawing coordinates -> points on the big page (origin top-left)"""
    return (x - X0) * mm_per_unit * PT, (Y1 - y) * mm_per_unit * PT


# ---------------- A3 pages at scale ----------------
PW, PH = 420.0, 297.0                       # A3 landscape, mm
MT, MO = 14.0, 8.0                          # top margin (title line), other margins
uw, uh = PW - 2 * MO, PH - MT - MO          # usable paper, mm
tw, th = uw / mm_per_unit, uh / mm_per_unit  # one page window in drawing units
W, H = X1 - X0, Y1 - Y0
ncol = max(1, math.ceil(W / (tw * 0.94)))
nrow = max(1, math.ceil(H / (th * 0.94)))
xs = [X0 + (W - tw) * (i / (ncol - 1) if ncol > 1 else 0.5) for i in range(ncol)]
ys = [Y1 - th - (H - th) * (j / (nrow - 1) if nrow > 1 else 0.5) for j in range(nrow)]   # top row first
tiles = [(x, y, x + tw, y + th) for y in ys for x in xs]

THAI = '/usr/share/fonts/opentype/tlwg/Loma.otf'
out_doc = pymupdf.open()


def header(page, text):
    page.insert_text((MO * PT, (MT - 5) * PT), text, fontsize=11, fontfile=THAI, fontname='loma')


# page 1: key plan on A3 portrait with the page frames
p0 = out_doc.new_page(width=297 * PT, height=420 * PT)
area = pymupdf.Rect(MO * PT, MT * PT, (297 - MO) * PT, (420 - MO) * PT)
bw, bh = big[0].rect.width, big[0].rect.height
k = min(area.width / bw, area.height / bh)
dst = pymupdf.Rect(area.x0, area.y0, area.x0 + bw * k, area.y0 + bh * k)
dst = dst + ((area.width - dst.width) / 2, (area.height - dst.height) / 2, (area.width - dst.width) / 2,
             (area.height - dst.height) / 2)
p0.show_pdf_page(dst, big, 0)
for n, (a, b, c, d) in enumerate(tiles, start=2):
    (u0, v0), (u1, v1) = to_big(a, d), to_big(c, b)
    r = pymupdf.Rect(dst.x0 + u0 * k, dst.y0 + v0 * k, dst.x0 + u1 * k, dst.y0 + v1 * k)
    p0.draw_rect(r, color=(0.85, 0.1, 0.1), width=1.2)
    p0.insert_text((r.x0 + 6, r.y0 + 26), str(n), fontsize=24, color=(0.85, 0.1, 0.1))
header(p0, '%s   แผนผังรวม: กรอบสีแดงคือเลขหน้า   (หน้า 2-%d พิมพ์ A3 มาตราส่วน 1:%d)' % (title, len(tiles) + 1, den))

# pages 2..: windows of the big page at 1:1, so the scale stays exact
for n, (a, b, c, d) in enumerate(tiles, start=2):
    (u0, v0), (u1, v1) = to_big(a, d), to_big(c, b)
    clip = pymupdf.Rect(u0, v0, u1, v1)
    pg = out_doc.new_page(width=PW * PT, height=PH * PT)
    pg.show_pdf_page(pymupdf.Rect(MO * PT, MT * PT, MO * PT + clip.width, MT * PT + clip.height), big, 0, clip=clip)
    header(pg, '%s   หน้า %d/%d   มาตราส่วน 1:%d บนกระดาษ A3' % (title, n, len(tiles) + 1, den))

out_doc.set_metadata({'title': title or 'plan', 'creator': 'docs/cad/tools/print_pdf.py'})
out_doc.save(out, deflate=True, garbage=3)
print('pages', len(out_doc), 'tiles', ncol, 'x', nrow, 'window %.1f x %.1f' % (tw, th))
