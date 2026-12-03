/* Membuat ikon PWA (sekali, hasil di-commit ke public/icons). Jalankan: node scripts/make-icons.mjs
   Ikon: maskot "dokter udang" (public/brand/mascot.png, latar transparan) di atas gradien hijau
   yang senada dengan halaman login. sharp tersedia sebagai dependensi bawaan Next.js. */
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
const OUT = new URL('../public/icons/', import.meta.url).pathname;
const MASCOT = new URL('../public/brand/mascot.png', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

// Latar: gradien hijau tua → hijau-biru malam + kilau lembut di kiri-atas & cahaya emas di belakang maskot (seperti login)
const bg = (s, round) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#16a974"/><stop offset=".45" stop-color="#0e6b4f"/><stop offset="1" stop-color="#06231f"/></linearGradient>
    <radialGradient id="h" cx=".18" cy=".1" r=".75"><stop offset="0" stop-color="#6ee7b7" stop-opacity=".45"/><stop offset="1" stop-color="#6ee7b7" stop-opacity="0"/></radialGradient>
    <radialGradient id="o" cx=".5" cy=".46" r=".42"><stop offset="0" stop-color="#f2a900" stop-opacity=".28"/><stop offset="1" stop-color="#f2a900" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="512" height="512" rx="${round}" fill="url(#g)"/>
  <rect width="512" height="512" rx="${round}" fill="url(#h)"/>
  <rect width="512" height="512" rx="${round}" fill="url(#o)"/>
</svg>`);

/* scale: tinggi maskot relatif terhadap ikon. Maskable memakai zona aman lingkaran 80% → maskot lebih kecil. */
async function icon(name, size, { scale = 0.86, round = 112, dy = 0.01, head = false } = {}) {
  const h = Math.round(size * scale);
  // head: hanya kepala maskot (untuk ukuran sangat kecil seperti favicon agar tetap dikenali)
  const src = head ? await sharp(MASCOT).extract({ left: 0, top: 0, width: 199, height: 205 }).toBuffer() : MASCOT;
  const m = await sharp(src).resize({ height: h, kernel: 'lanczos3' }).toBuffer();
  const { width: w } = await sharp(m).metadata();
  // bayangan lembut di bawah maskot agar menonjol dari latar
  const shadow = await sharp(m).ensureAlpha().linear([0, 0, 0, 0.35], [0, 0, 0, 0]).blur(Math.max(0.6, size / 80)).png().toBuffer();
  const left = Math.round((size - w) / 2), top = Math.round((size - h) / 2 + size * dy);
  await sharp(bg(size, round)).resize(size, size)
    .composite([{ input: shadow, left, top: Math.min(size - h, top + Math.round(size / 90)) }, { input: m, left, top }])
    .png().toFile(OUT + name);
}

// Badge notifikasi Android: hanya kanal alpha yang dipakai → siluet putih maskot di latar transparan
async function badge(name, size) {
  const h = Math.round(size * 0.92);
  const m = await sharp(MASCOT).resize({ height: h }).ensureAlpha().toBuffer();
  const { width: w } = await sharp(m).metadata();
  const white = await sharp(m).composite([{ input: { create: { width: w, height: h, channels: 4, background: '#ffffff' } }, blend: 'in' }]).png().toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: white, left: Math.round((size - w) / 2), top: Math.round((size - h) / 2) }]).png().toFile(OUT + name);
}

await icon('icon-512.png', 512); await icon('icon-192.png', 192);
await icon('icon-maskable-512.png', 512, { scale: 0.66, round: 0, dy: 0.005 }); await icon('icon-maskable-192.png', 192, { scale: 0.66, round: 0, dy: 0.005 });
await icon('apple-touch-icon.png', 180, { scale: 0.8, round: 0 });
await icon('favicon-32.png', 32, { scale: 0.92, round: 7, dy: 0.02, head: true });
await badge('badge-72.png', 72);
console.log('ikon dibuat di public/icons');
