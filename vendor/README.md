# Libraries kept with the site

Everything the site needs is served from here, so it works when an outside CDN is down. Files used by the 3D hall are
requested with `?v=<library version>`; change that number in the code when a library is updated.

| File | Library | License | Used by |
|---|---|---|---|
| `supabase.js` | supabase-js | MIT | `index.html` |
| `motion.js` | Motion | MIT | `index.html` |
| `three.js` | three.js 0.187.0, only the parts the hall uses | MIT | `hall/hall3d.js`, loaded when the hall opens |
| `xlsx.js` | SheetJS `xlsx` 0.18.5, `xlsx.core.min.js` | Apache-2.0 | `hall/setup/read-all.js`, loaded when an Excel file is chosen |
| `libredwg/` | `@mlightcad/libredwg-web` 0.9.16 (GNU LibreDWG) | **GPL-3.0** | `hall/setup/read-all.js`, loaded when a DWG file is chosen |

## libredwg

- Source: <https://github.com/mlightcad/libredwg-web> (tag for 0.9.16) and the npm package
  `@mlightcad/libredwg-web@0.9.16`. License text: `libredwg/LICENSE.txt`.
- `dwg.wasm.gz` is the package's `wasm/libredwg-web.wasm` with a smaller starting memory (`libredwg/patch.mjs`), gzipped.
- `dwg.js` is the package's `wasm/libredwg-web.js` followed by its UMD build. Two edits: `import.meta.url` replaced and
  `export default` turned into `self.createModule = ...`, so a plain worker can load it with `importScripts`.
- It runs on its own in a web worker and only reads the chosen file on the user's device.
