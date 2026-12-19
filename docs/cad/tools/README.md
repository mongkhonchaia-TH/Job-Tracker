# Drawing an ELE Summary onto an event plan

Used for Coffee & Rice Fest (TCF x R, 2026-12-18). Needs Python with `ezdxf`, `openpyxl` and `numpy`
(`matplotlib` for `rplan.py`). Convert the ELE `.xls` to `.xlsx` first (LibreOffice).

```bash
python texts.py  plan.dxf texts.json                 # 1. every text on the plan
python booths.py plan.dxf texts.json booths.json     # 2. each booth's box (from layer เลขบูธ) and its name texts
python ele.py    ele.xlsx ele.json                   # 3. the ELE Summary rows
python draw_ele.py plan.dxf booths.json ele.json out.dxf report.json   # 4. draw
python check_ele.py out.dxf booths.json ele.json check.json         # 5. check the drawing against the ELE sheet
python print_pdf.py out.dxf out.pdf x0,y0,x1,y1 0 "title"           # 6. PDF: one A3 page, filled, vector
python rplan.py  out.dxf view.png x0,y0,x1,y1 30     # optional: picture of a region, 30 px per metre
```

- `draw_ele.py` follows the owner's rules in `../../floor-plan-holes.md` (ELE Summary section): only add-on items,
  one symbol + number, breaker labels in blue/red, `+Set` / `Set15/s`, STD fills yellow / light blue, no fill for R.
- `draw_ele.py` also deletes the booth-size texts ("2x2", "6X6 m / 36 sq.m") on layer `เลขบูธ` and sets the
  booth names to Arial (Tahoma for Thai). Sizes are set for printing at 1:200 on A3: see `S`, `TH`, `LH`.
- Mains: one label per main (never "x2"), stacked, with a blue comb line and one L-shaped line to a circle on a
  sub-pit dot (layer `ELE-MAIN`). Pits may be shared. `pits.py` reads the sub-pits (layer `หลุ`) and names them
  like `4D2`. `draw_ele.py` places the mains block and the symbols in free space in the booth, off the names and
  the pit dots, and deletes the dimensions. `report.json` → `mains` lists booth, label, pit, distance, where.
  Socket 15Amp is a main too (`15/s` + its symbol). Touching STD booths with STD items form groups that get our
  own green mains (`30/s`, plus `15/s` for 4+ booths); `report.json` → `ncc_groups` lists them and the host booth.
  Green 24-hour sockets: one green `15/s[24]` per island for up to 3 (`report.json` → `h24_islands`). `+Set` is a
  row joined under a blue Power main of the same size (`SETROW`), else the booth gets a `Set..` main. At most 5 mains / 200 A per sub-pit (`PIT_MAX_MAINS`,
  `PIT_MAX_AMPS`): `split_mains` splits a booth's mains into blocks on different pits.
  A main goes up a pit inside its own booth (`near_pits`); a pit outside only when the booth has none inside, or
  they are full (noted). Pits behind a hall partition (blocks on a `Partition` layer) are never used; a booth whose
  nearest pit is behind one gets a 30/T main distribution cabinet against the partition (`cabinet_for`, block
  `MAIN_CABINET`, layer `ELE-CABINET`; `report.json` → `cabinets`). Raw-space booths (R, or a blank status without STD items) with our equipment get a green
  `15/s`, or `30/s` with more than 3 plugs (`report.json` → `raw_green`).
  STD fills: yellow for ฟลู 2/4/6 + ปลั๊ก 1/2/3, light blue for ฟลู 1 + ปลั๊ก 1, none for R (`report.json` → `fill`;
  `blank_status_ask` lists blank-status rows with STD items, to ask the owner about). `check_ele.py` checks every fill.
- `print_pdf.py`: the whole plan on one A3 page, filled; vector, line widths as at 1:200, sharp when zoomed.
- `check_ele.py` reads only the finished DXF and must print `problems 0` before the plan is sent.
- `ask_gemini.py "question" [--file F] [--chat CHAT.json]` (`--chat` keeps a discussion over several turns): a second opinion from Gemini (owner, 2026-12-19: Claude leads, Gemini helps).
  Claude checks every answer before using it. Key: a Network secret for `generativelanguage.googleapis.com`
  (header `x-goog-api-key`), or `GEMINI_API_KEY` for one command; never in a file. Free models only
  (always **Gemini Helium** `gemini-helium` with thinking level **high**, as the owner asked; no other model). Do not send the ELE sheet (customer names) without the owner's OK.
- New layers: `ELE-STD-FILL`, `ELE-SYMBOL`, `ELE-POWER`, `ELE-LIGHTING`, `ELE-MAIN`, `ELE-NCC` (dark green), `ELE-DESIGN` (red frame of a booth with an installation drawing), `ELE-CABINET` (main distribution cabinets). Symbol blocks come from
  `../make_symbol_blocks.py`.
- `ALIAS` in `draw_ele.py` maps ELE names to plan names for the central areas. It is per event: check it each time.
- `report.json` lists booths not found on the plan, items with no symbol, and booths whose fill colour is unclear.
  Read it and ask the owner about each one.
