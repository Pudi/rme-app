'use client';
import { useState } from 'react';

/* Avatar pengguna: foto bila ada; bila tidak, ilustrasi sesuai jenis kelamin (L/P) atau netral. */
export function GenderFace({ gender, size = 40 }) {
  const id = gender === 'L' ? 'm' : gender === 'P' ? 'f' : 'n';
  const t = { m: ['#dbeafe', '#2563eb', '#1e3a8a'], f: ['#fce7f3', '#db2777', '#4a2c2a'], n: ['#e2e8f0', '#64748b', '#475569'] }[id];
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={gender === 'L' ? 'Laki-laki' : gender === 'P' ? 'Perempuan' : 'Jenis kelamin belum diisi'}>
      <circle cx="32" cy="32" r="32" fill={t[0]} />
      {id === 'f' && <path d="M16 34c0-13 7-21 16-21s16 8 16 21v14H16z" fill={t[2]} />}
      <path d="M10 64c1-12 10-19 22-19s21 7 22 19z" fill={t[1]} />
      {id !== 'n' && <path d="M27 41h10v6c-2 2-8 2-10 0z" fill="#e8b48f" />}
      <circle cx="32" cy="29" r="12" fill={id === 'n' ? '#94a3b8' : '#f2c9a0'} />
      {id === 'm' && <path d="M20 28c0-9 5-14 12-14s12 5 12 14c-2-4-6-6-12-6s-10 2-12 6z" fill={t[2]} />}
      {id === 'f' && <path d="M20 29c0-9 5-14 12-14s12 5 12 14c-3-5-8-8-12-8s-9 3-12 8z" fill={t[2]} />}
      {id === 'n' && <path d="M10 64c1-12 10-19 22-19s21 7 22 19z" fill="#94a3b8" />}
    </svg>
  );
}
export default function Avatar({ user, size = 40, src }) {
  const [broken, setBroken] = useState(false);
  const url = src || (user?.photo_v ? `/api/users/${user.id}/photo?v=${user.photo_v}` : null);
  return (
    <span className={`avatar g-${user?.gender || 'n'}`} style={{ width: size, height: size }}>
      {url && !broken ? <img src={url} alt={`Foto ${user?.nama || ''}`} width={size} height={size} loading="lazy" onError={() => setBroken(true)} />
        : <GenderFace gender={user?.gender} size={size} />}
    </span>
  );
}
/* Kecilkan & potong persegi di browser sebelum diunggah (hemat kuota & penyimpanan) */
export function resizeImage(file, size = 256) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) && !/\.(jpe?g|png|webp|heic)$/i.test(file.name)) return reject(new Error('Pilih file gambar (JPG/PNG/WEBP).'));
    if (file.size > 15 * 1024 * 1024) return reject(new Error('File terlalu besar (maks. 15 MB).'));
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(img.naturalWidth, img.naturalHeight);
      const c = document.createElement('canvas'); c.width = size; c.height = size;
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
      g.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 3, s, s, 0, 0, size, size); // sedikit ke atas: wajah
      URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', 0.86));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Gambar tidak dapat dibaca. Gunakan JPG/PNG.')); };
    img.src = url;
  });
}
