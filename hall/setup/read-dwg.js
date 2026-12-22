// อ่าน DWG เฉพาะที่ใช้ (ตัวหนังสือ กรอบ เส้น วงกลม บล็อก) ไม่แปลงทั้งไฟล์ จึงเร็วและกินหน่วยความจำน้อย
// คืน { ents, blocks } แบบเดียวกับตัวอ่าน DXF: T ตัวหนังสือ, P เส้นหลายจุด, L เส้นตรง, C วงกลม, I บล็อกที่วางไว้
function readDwg(lib, LW, bytes, step) {
  const ptr = lib.dwg_read_data(bytes, 0); if (!ptr) throw new Error('DWG_OPEN'); lib.prepareStringDecoder(ptr);
  const O = LW.Dwg_Object_Type, D = (e, f) => lib.dwg_dynapi_entity_data(e, f), ents = [], blocks = {}, base = {}, n = lib.dwg_get_num_objects(ptr), layer = {}, h = o => String(lib.dwg_object_get_handle_object(o).value);
  for (let i = 0; i < n; i++) { const o = lib.dwg_get_object(ptr, i); if (o && lib.dwg_object_get_fixedtype(o) === O.DWG_TYPE_LAYER) layer[h(o)] = D(lib.dwg_object_to_object_tio(o), 'name') || ''; else if (o && lib.dwg_object_get_fixedtype(o) === O.DWG_TYPE_BLOCK_HEADER) { const p = D(lib.dwg_object_to_object_tio(o), 'base_pt'); if (p && (p.x || p.y)) base[h(o)] = [p.x, p.y]; } }
  const layerOf = e => { try { return layer[String(lib.dwg_object_entity_get_layer_object_ref(e).handleref.value)] || '0'; } catch (x) { return '0'; } };
  const text = (t, l, s, hh) => { const p = D(t, 'ins_pt'); return { k: 'T', s: D(t, s) || '', x: p.x, y: p.y, h: D(t, hh) || 0, l }; };
  const make = {
    [O.DWG_TYPE_TEXT]: (t, l) => text(t, l, 'text_value', 'height'), [O.DWG_TYPE_MTEXT]: (t, l) => text(t, l, 'text', 'text_height'),
    [O.DWG_TYPE_CIRCLE]: (t, l) => { const p = D(t, 'center'); return { k: 'C', x: p.x, y: p.y, r: D(t, 'radius'), l }; },
    [O.DWG_TYPE_LINE]: (t, l) => { const a = D(t, 'start'), b = D(t, 'end'); return { k: 'L', v: [[a.x, a.y], [b.x, b.y]], l }; },
    [O.DWG_TYPE_LWPOLYLINE]: (t, l) => { const c = D(t, 'num_points'), pp = D(t, 'points'); if (!pp || c < 2 || c > 40) return null; const v = lib.dwg_ptr_to_point2d_array(pp, c).map(q => [q.x, q.y]); if (D(t, 'flag') & 513) v.push(v[0]); return { k: 'P', v, l }; },
    [O.DWG_TYPE_INSERT]: (t, l) => { const ref = D(t, 'block_header'), b = ref && lib.dwg_ref_get_object(ref); if (!b) return null; const p = D(t, 'ins_pt'), s = D(t, 'scale') || { x: 1, y: 1 }, at = []; (lib.dwg_entity_insert_get_attribs(t) || []).forEach(a => { if (lib.dwg_object_get_fixedtype(a) === O.DWG_TYPE_ATTRIB) at.push(text(lib.dwg_object_to_entity_tio(a), l, 'text_value', 'height')); }); return { k: 'I', b: h(b), x: p.x, y: p.y, sx: s.x, sy: s.y, r: D(t, 'rotation') || 0, at, l }; }
  };
  for (let i = 0; i < n; i++) {
    if (step && !(i & 8191)) step(i / n);
    const o = lib.dwg_get_object(ptr, i), f = o && make[lib.dwg_object_get_fixedtype(o)]; if (!f) continue;
    const e = lib.dwg_object_to_entity(o), t = lib.dwg_object_to_entity_tio(o); if (!e || !t) continue;
    const mode = Number(lib.dwg_dynapi_common_data(t, 'entmode')); if (mode === 1) continue; // 1 = หน้ากระดาษพิมพ์ ไม่ใช่แปลน
    const x = f(t, layerOf(e)); if (!x) continue;
    if (mode === 2) ents.push(x); else { const k = String(lib.dwg_object_entity_get_ownerhandle_object(e).absolute_ref); (blocks[k] = blocks[k] || []).push(x); }
  }
  lib.dwg_free(ptr); if (!ents.length) throw new Error('DWG_OPEN'); return { ents, blocks, base };
}
