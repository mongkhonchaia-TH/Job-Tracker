"""Pits (หลุม) of a plan: every sub-pit dot with its name, e.g. '4D2' = row 4, line D, sub-pit 2.

Dots are CIRCLEs on the pit layer. Row numbers (1-17) and line letters (A-W) are TEXT on the same layer.
Sub-pits: left column bottom-to-top = 1, 2; right column = 3, 4. A pit with only 2 dots side by side: 1, 2.
See docs/floor-plan-holes.md.
"""
import collections

PIT_LAYER = 'หลุ'


def read_pits(msp, layer=PIT_LAYER):
    rows, lines = {}, {}
    for e in msp.query('TEXT MTEXT'):
        if e.dxf.layer != layer:
            continue
        t = (e.plain_text() if e.dxftype() == 'MTEXT' else e.dxf.text).strip()
        p = e.dxf.insert
        if t.isdigit():
            rows[int(t)] = p.y
        elif len(t) == 1 and t.isalpha() and t.isupper():
            lines[t] = p.x
    dots = sorted({(round(e.dxf.center.x, 3), round(e.dxf.center.y, 3))
                   for e in msp.query('CIRCLE') if e.dxf.layer == layer})
    groups = collections.defaultdict(list)
    for x, y in dots:
        ln = min(lines, key=lambda k: abs(lines[k] - x))
        rw = min(rows, key=lambda k: abs(rows[k] - y))
        if abs(lines[ln] - x) < 2.5 and abs(rows[rw] - y) < 2.5:
            groups[(rw, ln)].append((x, y))
    subpits = []          # [name, x, y, (row, line)]
    for (rw, ln), pts in sorted(groups.items()):
        cx = sum(p[0] for p in pts) / len(pts)
        cy = sum(p[1] for p in pts) / len(pts)
        left = sorted([p for p in pts if p[0] <= cx], key=lambda p: p[1])
        right = sorted([p for p in pts if p[0] > cx], key=lambda p: p[1])
        if len(pts) not in (2, 4):
            continue                      # e.g. 17C on TCF x R: 3 dots, numbering unclear -> not used
        if len(pts) == 2 and abs(pts[0][1] - pts[1][1]) < 0.3:       # two dots side by side
            named = [(1, left[0]), (2, right[0])]
        else:
            named = [(i + 1, p) for i, p in enumerate(left[:2])] + [(i + 3, p) for i, p in enumerate(right[:2])]
        for n, (x, y) in named:
            subpits.append(['%d%s%d' % (rw, ln, n), x, y, (rw, ln)])
    return subpits, rows, lines
