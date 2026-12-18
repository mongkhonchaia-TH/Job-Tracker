"""Step 1: list every TEXT/MTEXT of a plan as [layer, text, x, y, height, type] (rounded) -> texts.json."""
import ezdxf, json, sys
doc = ezdxf.readfile(sys.argv[1])
out = []
for e in doc.modelspace().query('TEXT MTEXT'):
    t = e.dxf.text if e.dxftype() == 'TEXT' else e.plain_text().replace('\n', ' | ')
    h = e.dxf.height if e.dxftype() == 'TEXT' else e.dxf.char_height
    p = e.dxf.insert
    out.append([e.dxf.layer, t, round(p.x, 2), round(p.y, 2), round(h, 3), e.dxftype()])
json.dump(out, open(sys.argv[2], 'w'), ensure_ascii=False)
print(len(out))
