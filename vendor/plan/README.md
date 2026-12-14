# vendor/plan

Libraries used only by the plan setup screen (Settings → 7. แปลนงาน). They are loaded when a head or owner opens that
screen, never on staff devices. `sw.js` does not cache this folder.

| File | Package | Version | Licence |
|---|---|---|---|
| `pdf.min.mjs`, `pdf.worker.min.mjs` | pdfjs-dist | 6.5.438 | Apache-2.0 (`LICENSE-pdfjs.txt`) |
| `tesseract.min.js`, `worker.min.js` | tesseract.js | 5.1.1 | Apache-2.0 (`LICENSE-tesseract.js.md`) |
| `tesseract-core-lstm.wasm.js`, `tesseract-core-simd-lstm.wasm.js` | tesseract.js-core | 5.1.1 | Apache-2.0 (`LICENSE-tesseract-core.txt`) |
| `eng.traineddata.gz` | @tesseract.js-data/eng (4.0.0_best_int) | 1.0.0 | MIT packaging, Apache-2.0 tessdata |

Copied unchanged from the npm packages. pdf.js runs without `standard_fonts`, `cmaps` and its wasm decoders: a PDF
whose fonts are not embedded, or that uses JPEG 2000 images, may draw text or images slightly differently, but the
orange pits, blue rings and booth walls are vector shapes and are not affected.
