"""Print a region of a plan to a vector PDF on ONE A3 sheet (owner 2026-12-18: one page, A3, no page frames).

    python print_pdf.py plan_ele.dxf out.pdf x0,y0,x1,y1 [scale] [title]

The scale is the given one (e.g. 500 for 1:500) if the region fits on A3 at it, else the next round scale that
fits (by 50).  Portrait or landscape, whichever fits better.  The PDF is vector: zoom in to read the small text.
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

# ---------------- one A3 sheet ----------------
MT, MO = 14.0, 8.0                          # top margin (title line), other margins, mm
W, H = X1 - X0, Y1 - Y0
best = None
for PW, PH in ((297.0, 420.0), (420.0, 297.0)):          # portrait, landscape
    uw, uh = PW - 2 * MO, PH - MT - MO
    need = max(W * units_mm / uw, H * units_mm / uh)      # smallest scale denominator that fits
    d = max(den, math.ceil(need / 50.0) * 50.0)
    if best is None or d < best[0]:
        best = (d, PW, PH)
den, PW, PH = best
mm_per_unit = units_mm / den
big_pdf = backend.get_pdf_bytes(layout.Page(0, 0, layout.Units.mm),
                                settings=layout.Settings(fit_page=False, scale=mm_per_unit),
                                render_box=BoundingBox2d([(X0, Y0), (X1, Y1)]))
big = pymupdf.open('pdf', big_pdf)
PT = 72 / 25.4
k_big = big[0].rect.width / (W * mm_per_unit * PT)        # should be 1.0
if abs(k_big - 1) > 0.01:
    raise SystemExit('scale check failed: %.3f' % k_big)

THAI = '/usr/share/fonts/opentype/tlwg/Loma.otf'
out_doc = pymupdf.open()
pg = out_doc.new_page(width=PW * PT, height=PH * PT)
bw, bh = big[0].rect.width, big[0].rect.height
x0 = (PW * PT - bw) / 2
y0 = MT * PT + ((PH - MT - MO) * PT - bh) / 2
pg.show_pdf_page(pymupdf.Rect(x0, y0, x0 + bw, y0 + bh), big, 0)
pg.insert_text((MO * PT, (MT - 5) * PT), '%s   มาตราส่วน 1:%d บนกระดาษ A3' % (title, den), fontsize=11,
               fontfile=THAI, fontname='loma')
out_doc.set_metadata({'title': title or 'plan', 'creator': 'docs/cad/tools/print_pdf.py'})
out_doc.save(out, deflate=True, garbage=3)
print('pages', len(out_doc), 'A3', 'portrait' if PW < PH else 'landscape', 'scale 1:%d' % den)
