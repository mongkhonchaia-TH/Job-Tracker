"""Print a region of a plan to a vector PDF on ONE A3 page, filled (owner 2026-12-19: "PDF A3 หน้าเดียวแบบเต็ม
เวลาซูมต้องคมชัด").

    python print_pdf.py plan_ele.dxf out.pdf x0,y0,x1,y1 [min_scale=0] [title]

The region is fitted to the A3 page (portrait or landscape, whichever gives the bigger drawing) with small
margins, at the exact scale that fills it (about 1:480 for Hall 5-6), or min_scale if that is larger.  Everything
is vector (lines and text as paths, no pictures), so it stays sharp at any zoom.  Line widths are drawn as they
would be at 1:200, so a zoomed-in view looks like the 1:200 print and lines do not swamp the text.
Fonts for this preview: Arial -> Liberation Sans (same widths), Tahoma -> Loma (Thai), when the real fonts are not
installed. The DXF itself is not changed.
"""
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
min_den = float(sys.argv[4]) if len(sys.argv) > 4 else 0.0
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

# ---------------- the page: A3, the region as big as it fits ----------------
MT, MO = 9.0, 4.0                           # top margin (title line), other margins, mm
W, H = X1 - X0, Y1 - Y0
best = None
for PW, PH in ((297.0, 420.0), (420.0, 297.0)):          # portrait, landscape
    need = max(W * units_mm / (PW - 2 * MO), H * units_mm / (PH - MT - MO))   # scale denominator that fills it
    d = max(need, min_den)
    if best is None or d < best[0]:
        best = (d, PW, PH)
den, PW, PH = best
mm_per_unit = units_mm / den

backend = PyMuPdfBackend()
backend.set_background('#ffffff')          # draw_entities() sets no background; the backend default is black
cfg = Configuration(background_policy=BackgroundPolicy.WHITE, color_policy=ColorPolicy.COLOR,
                    lineweight_scaling=200.0 / den)       # line widths as at 1:200
Frontend(RenderContext(doc), backend, config=cfg).draw_entities(keep, filter_func=lambda e: True)
big_pdf = backend.get_pdf_bytes(layout.Page(0, 0, layout.Units.mm),
                                settings=layout.Settings(fit_page=False, scale=mm_per_unit),
                                render_box=BoundingBox2d([(X0, Y0), (X1, Y1)]))
big = pymupdf.open('pdf', big_pdf)
PT = 72 / 25.4
if abs(big[0].rect.width / (W * mm_per_unit * PT) - 1) > 0.01:
    raise SystemExit('scale check failed')

THAI = '/usr/share/fonts/opentype/tlwg/Loma.otf'
out_doc = pymupdf.open()
pg = out_doc.new_page(width=PW * PT, height=PH * PT)
bw, bh = big[0].rect.width, big[0].rect.height
x0 = (PW * PT - bw) / 2
y0 = MT * PT + ((PH - MT - MO) * PT - bh) / 2
pg.show_pdf_page(pymupdf.Rect(x0, y0, x0 + bw, y0 + bh), big, 0)
pg.insert_text((MO * PT, (MT - 3) * PT), '%s   A3   มาตราส่วนประมาณ 1:%d   (ไฟล์เวกเตอร์ ซูมดูได้คมชัด)' % (title, round(den)),
               fontsize=10, fontfile=THAI, fontname='loma')
out_doc.set_metadata({'title': title or 'plan', 'creator': 'docs/cad/tools/print_pdf.py'})
out_doc.save(out, deflate=True, garbage=3)
print('pages', len(out_doc), 'A3', 'portrait' if PW < PH else 'landscape', 'scale 1:%.0f' % den,
      'drawing %.0f x %.0f mm' % (bw / PT, bh / PT))
