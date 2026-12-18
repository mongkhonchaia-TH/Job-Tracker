import sys, ezdxf, matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
from ezdxf import bbox
from ezdxf.addons.drawing import RenderContext, Frontend
from ezdxf.addons.drawing.matplotlib import MatplotlibBackend
from ezdxf.addons.drawing.config import Configuration, BackgroundPolicy, ColorPolicy
src,out,box,ppm=sys.argv[1],sys.argv[2],sys.argv[3],float(sys.argv[4])   # ppm = pixels per metre
x0,y0,x1,y1=[float(v) for v in box.split(',')]
doc=ezdxf.readfile(src); msp=doc.modelspace()
keep=set()
cache=bbox.Cache()
for e in msp:
    try:
        b=bbox.extents([e],fast=True,cache=cache)
    except Exception: continue
    if e.dxftype()!='LEADER' and b.has_data and b.size.x<200 and b.size.y<200 and b.extmax.x>=x0 and b.extmin.x<=x1 and b.extmax.y>=y0 and b.extmin.y<=y1: keep.add(id(e))
W=(x1-x0)*ppm/100; H=(y1-y0)*ppm/100
fig=plt.figure(figsize=(W,H)); ax=fig.add_axes([0,0,1,1]); ax.set_axis_off()
cfg=Configuration(background_policy=BackgroundPolicy.WHITE,color_policy=ColorPolicy.COLOR,lineweight_scaling=0.5)
Frontend(RenderContext(doc),MatplotlibBackend(ax,adjust_figure=False),config=cfg).draw_entities((e for e in msp if id(e) in keep),filter_func=lambda e:True)
ax.set_xlim(x0,x1); ax.set_ylim(y0,y1); ax.set_aspect('auto')
fig.savefig(out,dpi=100,facecolor='white'); print('kept',len(keep))
