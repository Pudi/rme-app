'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Fingerprint, Mail, Smartphone, Plus, Trash2, LockKeyhole, KeyRound } from 'lucide-react';
import { api, fmtTime, guessDeviceName, passkeyRegister, passkeySupport } from '@/lib/client';
import { Badge, Modal, useToast } from './ui';
import Notice from './Notice';
import NewPasswordForm from './NewPasswordForm';

export default function SecurityView() {
  const toast = useToast();
  const router = useRouter();
  const [me, setMe] = useState(null);
  const [creds, setCreds] = useState([]);
  const [support, setSupport] = useState({ supported: true, platform: true });
  const [adding, setAdding] = useState(null);     // nama perangkat yang sedang didaftarkan
  const [revoking, setRevoking] = useState(null); // perangkat yang akan dicabut
  const [verifying, setVerifying] = useState(null); // 'email' | 'phone'
  const [current, setCurrent] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [m, c] = await Promise.all([api('/api/me'), api('/api/auth/credentials')]);
    setMe(m.user); setCreds(c);
  }, []);
  useEffect(() => { load(); passkeySupport().then(setSupport); }, [load]);

  async function addPasskey() {
    setBusy(true);
    try {
      await passkeyRegister(adding);
      toast('Perangkat terdaftar', 'Anda kini dapat masuk dengan sidik jari / pengenalan wajah perangkat ini.');
      setAdding(null); load();
    } catch (e) {
      toast('Pendaftaran gagal', e.name === 'NotAllowedError' ? 'Dibatalkan atau ditolak perangkat.' : e.name === 'InvalidStateError' ? 'Perangkat ini sudah terdaftar.' : e.message, 'danger');
    }
    setBusy(false);
  }

  async function changePassword(next) {
    setBusy(true);
    try {
      await api('/api/me/password', 'POST', { current, next });
      toast('Password diganti', 'Sesi di perangkat lain telah diakhiri.');
      setCurrent(''); await load(); router.refresh();
    } catch (e) { toast('Gagal', e.message, 'danger'); }
    setBusy(false);
  }

  if (!me) return <p className="muted">Memuat…</p>;

  return (
    <>
      <h2>Keamanan Saya</h2>
      {me.must_change && <div style={{ marginBottom: 14 }}><Notice type="warning" title="Wajib ganti password" message="Anda masih memakai password awal. Ganti password sebelum melanjutkan." /></div>}
      <div className="grid cols">
        <section className="card">
          <h3 className="row"><Fingerprint size={20} aria-hidden="true" /> Perangkat biometrik (passkey)</h3>
          <p className="muted small">Sidik jari, pengenalan wajah, atau Windows Hello diverifikasi oleh perangkat Anda. RME tidak membaca atau menyimpan data biometrik; server hanya menyimpan kunci publik.</p>
          {creds.length ? creds.map(c => (
            <div key={c.id} className="row between" style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
              <div><b>{c.device_name}</b><div className="muted small">Didaftarkan {fmtTime(c.created_at)} · Terakhir dipakai {fmtTime(c.last_used_at)}</div></div>
              <button className="btn sm danger" onClick={() => setRevoking(c)} aria-label={`Cabut ${c.device_name}`}><Trash2 size={15} /> Cabut</button>
            </div>
          )) : <p className="muted">Belum ada perangkat terdaftar.</p>}
          {!support.supported && <div style={{ marginTop: 10 }}><Notice type="warning" title="Tidak didukung" message="Browser/perangkat ini tidak mendukung passkey atau tidak diakses lewat HTTPS." code="AUTH-012" /></div>}
          {adding === null ? (
            <button className="btn primary" style={{ marginTop: 12 }} disabled={!support.supported} onClick={() => setAdding(guessDeviceName())}><Plus size={16} /> Daftarkan perangkat ini</button>
          ) : (
            <div style={{ marginTop: 12 }}>
              <label htmlFor="dev">Nama perangkat</label>
              <input id="dev" value={adding} onChange={e => setAdding(e.target.value)} maxLength={150} />
              <p className="muted small">Daftarkan hanya perangkat pribadi atau perangkat kerja yang diizinkan — bukan komputer bersama.</p>
              <div className="row"><button className="btn" onClick={() => setAdding(null)}>Batal</button><button className="btn primary" disabled={busy || !adding.trim()} onClick={addPasskey}>Lanjut verifikasi</button></div>
            </div>
          )}
        </section>

        <section className="card">
          <h3 className="row"><KeyRound size={20} aria-hidden="true" /> Kanal pemulihan akun</h3>
          <p className="muted small">Kode lupa password hanya dikirim ke kontak yang sudah terverifikasi. Perubahan data kontak dilakukan oleh admin sesuai data kepegawaian.</p>
          {[['email', Mail, 'Email', me.email, me.email_verified], ['phone', Smartphone, 'Nomor HP', me.phone, me.phone_verified]].map(([k, Icon, label, val, ok]) => (
            <div key={k} className="row between" style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
              <div className="row"><Icon size={18} aria-hidden="true" /><div><b>{label}</b><div className="muted small">{val || 'Belum diisi'}</div></div></div>
              {ok ? <Badge kind="ok">Terverifikasi</Badge> : val ? <button className="btn sm" onClick={() => setVerifying(k)}>Verifikasi</button> : <Badge kind="gray">Kosong</Badge>}
            </div>
          ))}
        </section>

        <section className="card">
          <h3 className="row"><LockKeyhole size={20} aria-hidden="true" /> Ganti password</h3>
          <input type="text" autoComplete="username" value={me.username} readOnly hidden />
          <label htmlFor="pw0">Password saat ini</label>
          <input id="pw0" type="password" value={current} onChange={e => setCurrent(e.target.value)} autoComplete="current-password" />
          <div style={{ marginTop: 12 }}>
            {current ? <NewPasswordForm onSubmit={changePassword} busy={busy} username={me.username} /> : <p className="muted small">Isi password saat ini untuk melanjutkan.</p>}
          </div>
        </section>
      </div>

      {revoking && <RevokeModal cred={revoking} onClose={() => setRevoking(null)} onDone={() => { setRevoking(null); toast('Perangkat dicabut'); load(); }} />}
      {verifying && <VerifyContactModal channel={verifying} onClose={() => setVerifying(null)} onDone={() => { setVerifying(null); toast('Kontak terverifikasi'); load(); }} />}
    </>
  );
}

// Pencabutan perangkat wajib autentikasi ulang
function RevokeModal({ cred, onClose, onDone }) {
  const [pw, setPw] = useState('');
  const [error, setError] = useState('');
  async function go() {
    try { await api('/api/auth/credentials/revoke', 'POST', { id: cred.id, password: pw }); onDone(); }
    catch (e) { setError(e.message); }
  }
  return (
    <Modal title={`Cabut "${cred.device_name}"`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn danger" disabled={!pw} onClick={go}>Cabut perangkat</button></>}>
      <p className="muted small">Konfirmasi dengan password Anda. Perangkat ini tidak dapat lagi dipakai untuk login biometrik.</p>
      <label htmlFor="rv">Password</label>
      <input id="rv" type="password" value={pw} onChange={e => setPw(e.target.value)} autoComplete="current-password" autoFocus />
      {error && <div className="alert" style={{ marginTop: 10 }}>{error}</div>}
    </Modal>
  );
}

function VerifyContactModal({ channel, onClose, onDone }) {
  const [id, setId] = useState(null);
  const [otp, setOtp] = useState('');
  const [msg, setMsg] = useState(null);
  async function send() {
    setMsg(null);
    try { const r = await api('/api/me/contact/start', 'POST', { channel }); setId(r.id); if (r.devEcho) setMsg({ type: 'warning', title: 'MODE UJI LOKAL', message: r.devEcho }); }
    catch (e) { setMsg({ type: 'error', title: 'Gagal', message: e.message }); }
  }
  async function verify() {
    try { await api('/api/me/contact/verify', 'POST', { id, otp }); onDone(); }
    catch (e) { setMsg({ type: 'error', title: 'Gagal', message: e.message }); }
  }
  return (
    <Modal title={`Verifikasi ${channel === 'email' ? 'email' : 'nomor HP'}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button>{id ? <button className="btn primary" disabled={otp.length !== 6} onClick={verify}>Verifikasi</button> : <button className="btn primary" onClick={send}>Kirim kode</button>}</>}>
      {msg && <div style={{ marginBottom: 10 }}><Notice {...msg} /></div>}
      {id ? <>
        <label htmlFor="cv">Kode 6 digit</label>
        <input id="cv" className="otp" value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" autoFocus />
      </> : <p className="muted small">Kode verifikasi akan dikirim ke kontak terdaftar dan berlaku 5 menit.</p>}
    </Modal>
  );
}
