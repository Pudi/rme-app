'use client';
import { useEffect, useRef, useState } from 'react';
import { Camera, Image as ImageIcon } from 'lucide-react';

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
/* Kecilkan & potong persegi di browser sebelum diunggah (hemat kuota & penyimpanan).
   Tangguh untuk ponsel: file dari galeri/Drive kadang tanpa tipe MIME/ekstensi → tetap dicoba didekode;
   createImageBitmap memakai orientasi EXIF (foto kamera tidak miring); gambar besar didekode bertahap. */
async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* fallback <img> */ }
  }
  return new Promise((resolve, reject) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad')); };
    img.src = url;
  });
}
export async function resizeImage(file, size = 256) {
  if (!file) throw new Error('Tidak ada gambar.');
  const type = String(file.type || '').toLowerCase();
  if (/^(video|audio|text)\//.test(type) || type === 'application/pdf') throw new Error('File yang dipilih bukan gambar.'); // tipe kosong/octet-stream tetap dicoba
  if (file.size > 25 * 1024 * 1024) throw new Error('File terlalu besar (maks. 25 MB).');
  let img;
  try { img = await decode(file); }
  catch { throw new Error(/heic|heif/.test(type) || /\.hei[cf]$/i.test(file.name || '') ? 'Format HEIC belum didukung browser ini. Ubah kamera ke format JPG atau pilih foto lain.' : 'Gambar tidak dapat dibaca. Gunakan JPG/PNG/WEBP.'); }
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  if (!w || !h) throw new Error('Gambar kosong.');
  const s = Math.min(w, h);
  const c = document.createElement('canvas'); c.width = size; c.height = size;
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, size, size);
  g.drawImage(img, (w - s) / 2, (h - s) / 3, s, s, 0, 0, size, size); // sedikit ke atas: wajah
  img.close?.();
  let out = c.toDataURL('image/jpeg', 0.86);
  if (out.length > 380000) out = c.toDataURL('image/jpeg', 0.7);
  return out;
}

/* Pemilih foto profil: Galeri/berkas, Kamera (ponsel: kamera bawaan; komputer: webcam), tempel (Ctrl+V) & seret-lepas. */
const isTouch = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
export function PhotoPicker({ onPick, onError }) {
  const gal = useRef(null); const cam = useRef(null);
  const [webcam, setWebcam] = useState(false);
  async function take(file) { try { onPick(await resizeImage(file)); } catch (e) { onError?.(e.message); } }
  const onFile = e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) take(f); };
  useEffect(() => {
    const paste = e => { const it = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/')); if (it) { e.preventDefault(); take(it.getAsFile()); } };
    window.addEventListener('paste', paste); return () => window.removeEventListener('paste', paste);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const openCam = () => (isTouch() || !navigator.mediaDevices?.getUserMedia ? cam.current?.click() : setWebcam(true));
  return (
    <>
      <div className="u-pick">
        <button type="button" className="btn sm" onClick={() => gal.current?.click()}><ImageIcon size={14} /> Galeri / berkas</button>
        <button type="button" className="btn sm" onClick={openCam}><Camera size={14} /> Kamera</button>
      </div>
      <input ref={gal} type="file" accept="image/*" onChange={onFile} className="u-file" tabIndex={-1} aria-hidden="true" />
      <input ref={cam} type="file" accept="image/*" capture="user" onChange={onFile} className="u-file" tabIndex={-1} aria-hidden="true" />
      {webcam && <Webcam onClose={() => setWebcam(false)} onShot={blob => { setWebcam(false); take(blob); }} onError={m => { setWebcam(false); onError?.(m); cam.current?.click(); }} />}
    </>
  );
}
export function PhotoDrop({ onPick, onError, children }) {
  const [over, setOver] = useState(false);
  return (
    <div className={`u-photo${over ? ' over' : ''}`} onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={async e => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) { try { onPick(await resizeImage(f)); } catch (er) { onError?.(er.message); } } }}>
      {children}
    </div>
  );
}
function Webcam({ onClose, onShot, onError }) {
  const v = useRef(null); const [ready, setReady] = useState(false);
  useEffect(() => {
    let stream; let off = false;
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then(s => { if (off) { s.getTracks().forEach(t => t.stop()); return; } stream = s; v.current.srcObject = s; v.current.play().catch(() => {}); setReady(true); })
      .catch(e => onError(e?.name === 'NotAllowedError' ? 'Izin kamera ditolak. Izinkan kamera di browser atau pilih dari galeri.' : 'Kamera tidak tersedia di perangkat ini.'));
    return () => { off = true; stream?.getTracks().forEach(t => t.stop()); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  function shoot() {
    const el = v.current; const c = document.createElement('canvas'); c.width = el.videoWidth; c.height = el.videoHeight;
    const g = c.getContext('2d'); g.translate(c.width, 0); g.scale(-1, 1); g.drawImage(el, 0, 0); // cermin seperti pratinjau
    c.toBlob(b => b && onShot(b), 'image/jpeg', 0.92);
  }
  return (
    <div className="u-cam" role="dialog" aria-label="Ambil foto">
      <div className="u-cam-box">
        <div className="u-cam-view"><video ref={v} playsInline muted /><span className="u-cam-ring" aria-hidden="true" /></div>
        <div className="row end"><button type="button" className="btn" onClick={onClose}>Batal</button><button type="button" className="btn primary" disabled={!ready} onClick={shoot}><Camera size={16} /> Ambil foto</button></div>
      </div>
    </div>
  );
}
