'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { User, Mail, Smartphone, ArrowLeft, Loader2, LifeBuoy, KeyRound } from 'lucide-react';
import { api } from '@/lib/client';
import { AuthBrand, AuthFooter } from './LoginForm';
import Notice from './Notice';
import NewPasswordForm from './NewPasswordForm';

const ICON = { email: Mail, phone: Smartphone };
const fmt = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/* Alur pemulihan mandiri (blueprint IV.A):
   1 identitas → 2 pilih kanal → 3 OTP → 4 password baru */
export default function ForgotPassword() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [username, setUsername] = useState('');
  const [req, setReq] = useState(null);          // { requestId, channels }
  const [channel, setChannel] = useState(null);
  const [otp, setOtp] = useState('');
  const [token, setToken] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [left, setLeft] = useState(0);           // sisa masa berlaku OTP (detik)
  const [cooldown, setCooldown] = useState(0);   // jeda kirim ulang

  useEffect(() => {
    if (!left && !cooldown) return;
    const t = setInterval(() => { setLeft(v => Math.max(0, v - 1)); setCooldown(v => Math.max(0, v - 1)); }, 1000);
    return () => clearInterval(t);
  }, [left, cooldown]);

  const run = async fn => {
    setBusy(true); setNotice(null);
    try { await fn(); }
    catch (e) {
      setNotice({ type: 'error', title: 'Tidak dapat melanjutkan', message: e.message });
      if (e.data?.expired) { setStep(1); setReq(null); setOtp(''); setToken(null); }
    }
    setBusy(false);
  };

  const start = e => { e.preventDefault(); run(async () => { setReq(await api('/api/auth/recovery/start', 'POST', { username })); setStep(2); }); };
  const send = ch => run(async () => {
    const r = await api('/api/auth/recovery/send', 'POST', { requestId: req.requestId, channel: ch });
    setChannel(ch); setStep(3); setOtp(''); setLeft(r.expiresInMinutes * 60); setCooldown(60);
    setNotice(r.devEcho
      ? { type: 'warning', title: 'MODE UJI LOKAL', message: r.devEcho, code: 'DEV-ECHO' }
      : { type: 'info', title: 'Kode dikirim', message: 'Jika akun dan kanal terdaftar, kode 6 digit telah dikirim. Periksa pesan Anda.' });
  });
  const verify = e => { e.preventDefault(); run(async () => { const r = await api('/api/auth/recovery/verify', 'POST', { requestId: req.requestId, otp }); setToken(r.resetToken); setStep(4); }); };
  const save = pw => run(async () => { await api('/api/auth/recovery/reset', 'POST', { token, password: pw }); router.replace('/login?reason=reset'); });

  const sub = { 1: 'Masukkan username atau NIP akun Anda', 2: 'Pilih kanal untuk menerima kode verifikasi', 3: 'Masukkan kode verifikasi 6 digit', 4: 'Buat password baru untuk akun Anda' }[step];

  return (
    <main className="auth-wrap">
      <section className="auth-card">
        <AuthBrand title="Lupa Password" subtitle={sub} />
        <div className="steps" aria-label={`Langkah ${step} dari 4`}>{[1, 2, 3, 4].map(i => <span key={i} className={i <= step ? 'on' : ''} />)}</div>
        <div aria-live="polite" style={{ marginBottom: notice ? 14 : 0 }}>{notice && <Notice {...notice} />}</div>

        {step === 1 && (
          <form className="auth-form" onSubmit={start}>
            <div>
              <label htmlFor="fp-u">Username / NIP</label>
              <div className="field"><User size={19} aria-hidden="true" />
                <input id="fp-u" value={username} onChange={e => setUsername(e.target.value)} placeholder="Masukkan username atau NIP" autoComplete="username" autoCapitalize="none" autoFocus />
              </div>
            </div>
            <button className="btn-main" disabled={busy || !username.trim()}>{busy ? <Loader2 size={18} className="spin" /> : 'LANJUTKAN'}</button>
          </form>
        )}

        {step === 2 && req && (
          <div className="auth-form">
            {req.channels.map(c => {
              const Icon = ICON[c.id];
              return (
                <button key={c.id} type="button" className="channel" disabled={busy || !c.available} onClick={() => send(c.id)}>
                  <Icon size={22} aria-hidden="true" />
                  <div><b>{c.label}</b><span>{c.available ? c.hint : 'Layanan belum tersedia'}</span></div>
                </button>
              );
            })}
            {!req.channels.some(c => c.available) && (
              <Notice type="warning" title="Pengiriman kode belum tersedia" message="Layanan OTP belum dikonfigurasi. Silakan hubungi Helpdesk IT untuk pemulihan akun." code="REC-503" />
            )}
            <p className="small muted" style={{ margin: 0 }}>Kode hanya dikirim ke email/nomor HP yang sudah terverifikasi. Jika data Anda tidak sesuai, hubungi Helpdesk IT.</p>
          </div>
        )}

        {step === 3 && (
          <form className="auth-form" onSubmit={verify}>
            <div>
              <label htmlFor="fp-otp">Kode verifikasi</label>
              <div className="field"><KeyRound size={19} aria-hidden="true" />
                <input id="fp-otp" className="otp" value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  inputMode="numeric" autoComplete="one-time-code" placeholder="••••••" autoFocus />
              </div>
              <div className="row-between small muted" style={{ marginTop: 6 }}>
                <span>{left ? `Berlaku ${fmt(left)}` : 'Kode kedaluwarsa'}</span>
                <button type="button" className="btn-ghost" disabled={busy || cooldown > 0} onClick={() => send(channel)}>
                  {cooldown ? `Kirim ulang (${cooldown})` : 'Kirim ulang kode'}
                </button>
              </div>
            </div>
            <button className="btn-main" disabled={busy || otp.length !== 6 || !left}>{busy ? <Loader2 size={18} className="spin" /> : 'VERIFIKASI'}</button>
          </form>
        )}

        {step === 4 && <NewPasswordForm onSubmit={save} busy={busy} username={username} />}

        <div className="auth-note" style={{ marginTop: 18 }}>
          <LifeBuoy size={15} aria-hidden="true" />
          <span>Tidak dapat mengakses email/HP terdaftar atau perangkat hilang? Hubungi <b>Helpdesk IT</b> untuk pemulihan melalui verifikasi identitas. Petugas tidak akan pernah menanyakan password Anda.</span>
        </div>
        <div style={{ textAlign: 'center', marginTop: 14 }}>
          <Link href="/login" className="btn-ghost" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><ArrowLeft size={16} /> Kembali ke halaman masuk</Link>
        </div>
        <AuthFooter />
      </section>
    </main>
  );
}
