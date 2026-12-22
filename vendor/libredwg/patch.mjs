// How dwg.wasm.gz was made from the npm package: lowers the starting memory from 1 GB to 64 MB (it grows when needed),
// because phones refuse to reserve 1 GB. Nothing else in the file changes.
//   node patch.mjs <package>/wasm/libredwg-web.wasm dwg.wasm && gzip -9n dwg.wasm
import fs from 'fs';
const b = fs.readFileSync(process.argv[2]), PAGES = 64 * 16; // 64 KB each
let p = 8;
const leb = () => { let r = 0, s = 0, c; do { c = b[p++]; r |= (c & 127) << s; s += 7; } while (c & 128); return r >>> 0; };
while (p < b.length) {
  const id = b[p++], size = leb(), body = p;
  if (id === 5) { // memory section: count, flags, starting pages (same number of bytes as before)
    leb(); p++;
    const at = p; leb();
    const len = p - at;
    for (let i = 0, v = PAGES; i < len; i++, v >>>= 7) b[at + i] = (v & 127) | (i < len - 1 ? 128 : 0);
  }
  p = body + size;
}
fs.writeFileSync(process.argv[3], b);
