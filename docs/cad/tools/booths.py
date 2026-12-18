"""Find each booth's box on the event plan: cast rays from the booth name to the booth-outline segments."""
import ezdxf, json, re, sys
doc=ezdxf.readfile(sys.argv[1]); msp=doc.modelspace()
rows=json.load(open(sys.argv[2]))
LAY={'2x2','3x3'}
H=[];V=[]   # (y,x0,x1) / (x,y0,y1)
def seg(a,b):
    (x0,y0),(x1,y1)=a,b
    if abs(y0-y1)<0.02 and abs(x1-x0)>0.3: H.append(((y0+y1)/2,min(x0,x1),max(x0,x1)))
    elif abs(x0-x1)<0.02 and abs(y1-y0)>0.3: V.append(((x0+x1)/2,min(y0,y1),max(y0,y1)))
for e in msp:
    if e.dxf.layer not in LAY: continue
    if e.dxftype()=='LINE': seg((e.dxf.start.x,e.dxf.start.y),(e.dxf.end.x,e.dxf.end.y))
    elif e.dxftype()=='LWPOLYLINE':
        p=[q[:2] for q in e.get_points('xy')]
        if e.closed: p=p+[p[0]]
        for a,b in zip(p,p[1:]): seg(a,b)
def box(x,y):
    r=min([s[0]-x for s in V if s[0]>x+0.05 and s[1]<=y<=s[2]],default=None)
    l=min([x-s[0] for s in V if s[0]<x-0.05 and s[1]<=y<=s[2]],default=None)
    u=min([s[0]-y for s in H if s[0]>y+0.05 and s[1]<=x<=s[2]],default=None)
    d=min([y-s[0] for s in H if s[0]<y-0.05 and s[1]<=x<=s[2]],default=None)
    if None in (r,l,u,d): return None
    return [x-l,y-d,x+r,y+u]
names=[r for r in rows if r[0]=='เลขบูธ' and not re.fullmatch(r'\d+x\d+',r[1])]
sizes=[r for r in rows if r[0]=='เลขบูธ' and re.fullmatch(r'\d+x\d+',r[1])]
rects=[]
for e in msp.query('LWPOLYLINE'):
    p=[q[:2] for q in e.get_points('xy')]
    if len(p)<4: continue
    xs=[q[0] for q in p]; ys=[q[1] for q in p]
    w=max(xs)-min(xs); h=max(ys)-min(ys)
    if 1.5<w<60 and 1.5<h<60:
        # rectangle: every vertex on the bbox edge
        if all(min(abs(q[0]-min(xs)),abs(q[0]-max(xs)))<0.02 or min(abs(q[1]-min(ys)),abs(q[1]-max(ys)))<0.02 for q in p):
            rects.append([min(xs),min(ys),max(xs),max(ys)])
def dims(size):
    a,b=[float(v) for v in size.lower().split('x')]; return sorted([a,b])
out={}
for n in names:
    x,y=n[2],n[3]
    # size label just under the name, if any
    s=min(sizes,key=lambda s:(s[2]-x)**2+(s[3]-y)**2) if sizes else None
    if s and abs(s[2]-x)<1.5 and 0<y-s[3]<3.5: py=(y+s[3])/2; size=s[1]
    else: py=y-0.3; size=None
    b=box(x,py); how='rays'
    if size:
        want=dims(size)
        ok=lambda r: abs(sorted([r[2]-r[0],r[3]-r[1]])[0]-want[0])<0.15 and abs(sorted([r[2]-r[0],r[3]-r[1]])[1]-want[1])<0.15
        if not (b and ok(b)):
            c=[r for r in rects if r[0]<=x<=r[2] and r[1]<=py<=r[3] and ok(r)]
            if c: b=min(c,key=lambda r:(r[2]-r[0])*(r[3]-r[1])); how='rect'
            elif b and not ok(b): how='rays-mismatch'
    if not size:
        c=[r for r in rects if r[0]<=x<=r[2] and r[1]<=py<=r[3] and (r[2]-r[0])>=1.9 and (r[3]-r[1])>=1.9]
        if c: b=min(c,key=lambda r:(r[2]-r[0])*(r[3]-r[1])); how='rect-nosize'
        elif b and (b[2]-b[0]>25 or b[3]-b[1]>25): b=None
    key=n[1]
    while key in out: key=key+' #2' if ' #' not in key else key[:-1]+str(int(key[-1])+1)
    out[key]={'xy':[x,y],'h':n[4],'size':size,'box':b,'how':how}
# the booth-name texts inside each box, so symbols can be placed around them: [text, x0, y0, x1, y1]
import ezdxf.bbox
_tx=[]
for e in msp.query('TEXT MTEXT'):
    if e.dxf.layer!='เลขบูธ': continue
    try: bb=ezdxf.bbox.extents([e],fast=False)
    except Exception: continue
    if not bb.has_data: continue
    t=e.dxf.text if e.dxftype()=='TEXT' else e.plain_text().replace('\n',' | ')
    _tx.append([t,bb.extmin.x,bb.extmin.y,bb.extmax.x,bb.extmax.y,e.dxf.insert.x,e.dxf.insert.y])
for v in out.values():
    b=v['box']
    if b: v['texts']=[t[:5] for t in _tx if b[0]<=(t[1]+t[3])/2<=b[2] and b[1]<=(t[2]+t[4])/2<=b[3]]
json.dump(out,open(sys.argv[3],'w'),ensure_ascii=False,indent=0)
bad=[k for k,v in out.items() if not v['box']]
print(len(out),'no box:',bad)
print('mismatch:',[(k,v['size']) for k,v in out.items() if v['how']=='rays-mismatch'])
print('no size label:',[k for k,v in out.items() if not v['size']])
for k in ['A01','A06','A13','A23','B04','C03','C05','C07.1','FZ01','B02']:
    v=out.get(k); print(k,v and v['size'],v and [round(t,2) for t in v['box']] if v and v['box'] else None, v and v['box'] and (round(v['box'][2]-v['box'][0],2),round(v['box'][3]-v['box'][1],2)))
