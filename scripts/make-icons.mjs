/* Membuat ikon PWA (sekali, hasil di-commit ke public/icons). Jalankan: node scripts/make-icons.mjs */
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
const OUT = new URL('../public/icons/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
// pad: ruang aman untuk ikon maskable Android (lingkaran 80%)
const svg = ({ pad = 0, round = 112 } = {}) => {
  const s = 512, k = 1 - pad * 2, o = (s * pad);
  const g = v => o + v * k;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
  <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1e40af"/><stop offset="1" stop-color="#172554"/></linearGradient></defs>
  <rect width="${s}" height="${s}" rx="${round}" fill="url(#bg)"/>
  <rect x="${g(132)}" y="${g(92)}" width="${248 * k}" height="${318 * k}" rx="${30 * k}" fill="#ffffff"/>
  <rect x="${g(196)}" y="${g(70)}" width="${120 * k}" height="${52 * k}" rx="${16 * k}" fill="#93c5fd"/>
  <path d="M${g(232)} ${g(160)}h${48 * k}v${46 * k}h${46 * k}v${48 * k}h-${46 * k}v${46 * k}h-${48 * k}v-${46 * k}h-${46 * k}v-${48 * k}h${46 * k}z" fill="#dc2626"/>
  <path d="M${g(166)} ${g(352)}h${50 * k}l${20 * k} -${38 * k} ${28 * k} ${66 * k} ${22 * k} -${44 * k}h${60 * k}" fill="none" stroke="#1e40af" stroke-width="${16 * k}" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;
};
const out = [
  ['icon-192.png', 192, svg()], ['icon-512.png', 512, svg()],
  ['icon-maskable-512.png', 512, svg({ pad: 0.1, round: 0 })], ['icon-maskable-192.png', 192, svg({ pad: 0.1, round: 0 })],
  ['apple-touch-icon.png', 180, svg({ pad: 0.04, round: 0 })], ['badge-72.png', 72, svg({ round: 0 })], ['favicon-32.png', 32, svg()],
];
for (const [name, size, s] of out) await sharp(Buffer.from(s)).resize(size, size).png().toFile(OUT + name);
console.log('ikon dibuat:', out.map(o => o[0]).join(', '));
