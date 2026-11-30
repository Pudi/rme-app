/* Salin aset OCR (Tesseract) ke public/ocr agar dilayani dari domain sendiri (tanpa CDN pihak ketiga).
   Foto KTP diproses di browser; tidak diunggah ke server. */
import { mkdirSync, copyFileSync, existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const out = path.resolve('public/ocr');
mkdirSync(out, { recursive: true });
const tjs = path.dirname(require.resolve('tesseract.js/package.json'));
const core = path.dirname(require.resolve('tesseract.js-core/package.json'));
const ind = path.dirname(require.resolve('@tesseract.js-data/ind/package.json'));
const files = [
  [path.join(tjs, 'dist/worker.min.js'), 'worker.min.js'],
  [path.join(core, 'tesseract-core-simd-lstm.wasm.js'), 'tesseract-core-simd-lstm.wasm.js'],
  [path.join(core, 'tesseract-core-lstm.wasm.js'), 'tesseract-core-lstm.wasm.js'],
  [path.join(ind, '4.0.0_best_int/ind.traineddata.gz'), 'ind.traineddata.gz'],
];
for (const [src, name] of files) {
  if (!existsSync(src)) throw new Error(`Aset OCR tidak ditemukan: ${src}`);
  copyFileSync(src, path.join(out, name));
}
console.log(`[ocr] ${files.length} aset disalin ke public/ocr (${files.map(([s]) => (statSync(s).size / 1e6).toFixed(1) + 'MB').join(', ')})`);
