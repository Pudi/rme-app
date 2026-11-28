'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  api, fmtTime, webauthnRegister, webauthnSupported,
  loadFaceApi, startCamera, stopCamera, captureDescriptor,
} from '@/lib/client';
import { Badge, Modal, useToast } from './ui';

export default function SecurityView() {
  const toast = useToast();
  const router = useRouter();
  const [me, setMe] = useState(null);
  const [creds, setCreds] = useState([]);
  const [fpOk, setFpOk] = useState(false);
  const [fpLabel, setFpLabel] = useState(null); // null = form nama perangkat tertutup
  const [faceOpen, setFaceOpen] = useState(false);
  const [pw, setPw] = useState({ current: '', next: '' });

  const load = useCallback(async () => {
    const [m, c] = await Promise.all([api('/api/me'), api('/api/me/credentials')]);
    setMe(m.user); setCreds(c);
  }, []);
  useEffect(() => { load(); setFpOk(webauthnSupported()); }, [load]);

  async function addFingerprint() {
    try {
      await webauthnRegister(fpLabel || undefined);
      toast('Berhasil', 'Sidik jari terdaftar.');
      setFpLabel(null); load();
    } catch (e) {
      toast('Gagal mendaftar', e.name === 'NotAllowedError' ? 'Dibatalkan atau ditolak perangkat.' : e.message, 'danger');
    }
  }
  async function removeCred(id) { await api(`/api/me/credentials/${id}`, 'DELETE'); load(); }
  async function removeFace() { await api('/api/me/face', 'DELETE'); load(); }
  async function savePassword(e) {
    e.preventDefault();
    try {
      await api('/api/me/password', 'POST', pw);
      toast('Password diganti');
      setPw({ current: '', next: '' });
      await load();     // perbarui status wajib ganti password di halaman ini
      router.refresh(); // perbarui data user di layout (sidebar & pengalihan)
    } catch (err) { toast('Gagal', err.message, 'danger'); }
  }

  if (!me) return <p className="muted">Memuat…</p>;

  return (
    <>
      <h2>Keamanan Saya</h2>
      {me.must_change && <div className="alert" style={{ marginBottom: 14 }}>Anda masih memakai password awal. Ganti password sebelum melanjutkan.</div>}
      <div className="grid cols">
        <div className="card">
          <h3>Sidik jari / biometrik perangkat</h3>
          <p className="muted small">Daftarkan sensor sidik jari, Face ID, atau Windows Hello perangkat ini. Data biometrik tetap di perangkat; server hanya menyimpan kunci publik.</p>
          {creds.length ? creds.map(c => (
            <div key={c.id} className="row between" style={{ margin: '6px 0' }}>
              <span>{c.label} <span className="muted small">{fmtTime(c.created_at)}</span></span>
              <button className="btn sm danger" onClick={() => removeCred(c.id)}>Hapus</button>
            </div>
          )) : <p className="muted">Belum ada perangkat terdaftar.</p>}
          {fpLabel === null ? (
            <button className="btn primary" disabled={!fpOk} title={fpOk ? '' : 'Perlu HTTPS/localhost'} onClick={() => setFpLabel('Perangkat ini')}>
              + Daftarkan sidik jari
            </button>
          ) : (
            <div>
              <label htmlFor="fpl">Nama perangkat</label>
              <input id="fpl" value={fpLabel} onChange={e => setFpLabel(e.target.value)} maxLength={60} />
              <div className="row" style={{ marginTop: 10 }}>
                <button className="btn" onClick={() => setFpLabel(null)}>Batal</button>
                <button className="btn primary" onClick={addFingerprint}>Lanjut verifikasi</button>
              </div>
            </div>
          )}
        </div>

        <div className="card">
          <h3>Wajah (kamera)</h3>
          <p className="muted small">Status: {me.has_face ? <Badge kind="ok">Terdaftar</Badge> : <Badge kind="gray">Belum terdaftar</Badge>}</p>
          <div className="row">
            <button className="btn primary" onClick={() => setFaceOpen(true)}>{me.has_face ? 'Daftarkan ulang wajah' : 'Daftarkan wajah'}</button>
            {me.has_face && <button className="btn danger" onClick={removeFace}>Hapus</button>}
          </div>
        </div>

        <form className="card" onSubmit={savePassword}>
          <h3>Ganti password</h3>
          <input type="text" autoComplete="username" value={me.username} readOnly hidden />
          <label htmlFor="pw0">Password saat ini</label>
          <input id="pw0" type="password" value={pw.current} onChange={e => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" />
          <label htmlFor="pw1">Password baru (min. 8 karakter)</label>
          <input id="pw1" type="password" value={pw.next} onChange={e => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" />
          <button className="btn primary" style={{ marginTop: 14 }}>Simpan password</button>
        </form>
      </div>
      {faceOpen && <FaceEnroll onClose={() => setFaceOpen(false)} onSaved={() => { setFaceOpen(false); toast('Berhasil', 'Wajah terdaftar.'); load(); }} />}
    </>
  );
}

function FaceEnroll({ onClose, onSaved }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [status, setStatus] = useState('Memuat…');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);

  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        await loadFaceApi(s => alive && setStatus(s));
        if (!alive) return;
        setStatus('Mengaktifkan kamera…');
        const s = await startCamera(videoRef.current);
        if (!alive) return stopCamera(s);
        streamRef.current = s; setStatus('Siap — posisikan wajah di dalam lingkaran'); setReady(true);
      } catch (e) { if (alive) { setStatus(e.message); setFailed(true); } }
    })();
    return () => { alive = false; stopCamera(streamRef.current); };
  }, []);

  async function capture() {
    setBusy(true); setFailed(false);
    try {
      // Simpan beberapa sampel (bukan hanya rata-rata) agar login dari kamera lain tetap cocok
      const { samples } = await captureDescriptor(videoRef.current, 5, setStatus);
      setStatus('Menyimpan…');
      await api('/api/me/face', 'POST', { descriptors: samples });
      onSaved();
    } catch (e) { setStatus(e.message); setFailed(true); setBusy(false); }
  }

  return (
    <Modal title="Daftarkan wajah" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button>
        <button className="btn primary" disabled={!ready || busy} onClick={capture}>{busy ? 'Memindai…' : failed && ready ? 'Coba lagi' : 'Ambil & simpan'}</button></>}>
      <p className="muted small">Hadapkan wajah ke kamera dengan pencahayaan cukup, tanpa masker/kacamata gelap. Tahan posisi beberapa detik.</p>
      <div className="camera">
        <video ref={videoRef} playsInline muted autoPlay />
        <div className="ring" />
        <div className={`stat ${failed ? 'err' : ''}`} aria-live="polite">{status}</div>
      </div>
    </Modal>
  );
}
