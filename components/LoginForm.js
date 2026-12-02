'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Fingerprint, ScanFace, LockKeyhole, User, Eye, EyeOff, ShieldCheck, Loader2, Info, ArrowRight } from 'lucide-react';
import BrandLoader from './BrandLoader';
import { api, failedLoginSignal, passkeyLogin, passkeySupport } from '@/lib/client';
import { AUTH } from '@/lib/codes';
import Notice from './Notice';

export function AuthBrand({ title = 'Selamat Datang', subtitle = 'Silakan masuk ke akun Anda' }) {
  return (
    <div className="auth-brand">
      <div className="auth-logo"><img src="/brand/logo-rsud.png" alt="Logo RSUD R.T. Notopuro Sidoarjo" width="84" height="84" /></div>
      <h1>RME NOTOPURO</h1>
      <div className="sub">RSUD R.T. Notopuro Sidoarjo</div>
      <h2>{title}</h2>
      <p>{subtitle}</p>
    </div>
  );
}
export const AuthFooter = () => (
  <div className="auth-foot"><ShieldCheck size={15} aria-hidden="true" /> RSUD R.T. Notopuro Sidoarjo</div>
);

const fromError = e => (e?.data?.code
  ? { type: e.data.type || 'error', title: e.data.title || 'Login gagal', message: e.data.error, code: e.data.code }
  : { ...AUTH.SERVER, message: e?.message || AUTH.SERVER.message });

export default function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(null); // null | 'password' | 'passkey'
  const [notice, setNotice] = useState(null);
  const [bio, setBio] = useState({ supported: true, platform: true });
  const [entering, setEntering] = useState(false);
  const pwRef = useRef(null);

  useEffect(() => { passkeySupport().then(setBio); }, []);
  useEffect(() => {
    const reason = params.get('reason');
    if (reason === 'idle') setNotice(AUTH.SESSION_IDLE);
    if (reason === 'replaced') {
      let info = {};
      try { info = JSON.parse(sessionStorage.getItem('rme.replaced') || '{}'); } catch {}
      const device = params.get('device') || info.device;
      const at = info.at ? new Date(info.at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : null;
      setNotice({ ...AUTH.SESSION_REPLACED, message: `Akun Anda baru saja masuk di ${device || 'perangkat lain'}${at ? ` pada ${at}` : ''}, sehingga sesi di perangkat ini diakhiri otomatis (kebijakan 1 akun 1 perangkat). Jika bukan Anda, masuk kembali lalu segera ganti password, atau hubungi Helpdesk IT.` });
    }
    if (reason === 'reset') setNotice({ type: 'success', title: 'Password tersimpan', message: 'Silakan masuk dengan password baru Anda.', code: 'REC-000' });
  }, [params]);

  function fail(n) {
    setNotice(n);
    if (n.type !== 'success') failedLoginSignal(n.title, n.message);
  }
  function success(res) {
    setNotice({ type: 'success', title: res.title, message: res.message, code: res.code });
    setEntering(true);
    setTimeout(() => { router.replace(res.redirect || '/dashboard'); router.refresh(); }, 600);
  }

  async function handleLogin(e) {
    e.preventDefault();
    if (loading) return;
    setLoading('password'); setNotice(null);
    try { success(await api('/api/auth/login', 'POST', { username, password })); }
    catch (err) {
      fail(fromError(err));
      setPassword('');               // username yang benar tidak dihapus
      setTimeout(() => pwRef.current?.focus(), 0);
      setLoading(null);
    }
  }

  async function biometricLogin() {
    if (loading) return;
    if (!bio.supported) return fail(AUTH.BIO_UNSUPPORTED);
    setLoading('passkey'); setNotice(null);
    try { success(await passkeyLogin(username.trim())); }
    catch (err) {
      if (err?.name === 'NotAllowedError' || err?.name === 'AbortError') fail(AUTH.BIO_CANCELLED);
      else if (err?.data?.code) fail(fromError(err));
      else fail(AUTH.BIO_FAILED);
      setLoading(null);
    }
  }

  const busy = !!loading;
  const bioTip = bio.supported ? null : 'Perangkat/browser ini tidak mendukung passkey';

  return (
    <main className="auth-wrap">
      {entering && <BrandLoader text="Menyiapkan ruang kerja.." />}
      <section className="auth-card" aria-labelledby="judul-login">
        <AuthBrand />
        <form onSubmit={handleLogin} className="auth-form" noValidate>
          <div aria-live="polite">{notice && <Notice {...notice} onClose={() => setNotice(null)} />}</div>

          <div>
            <label htmlFor="username" id="judul-login">Username / NIP</label>
            <div className="field">
              <User size={19} aria-hidden="true" />
              <input id="username" value={username} onChange={e => setUsername(e.target.value)} placeholder="Masukkan username atau NIP"
                required autoComplete="username webauthn" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" />
            </div>
          </div>

          <div>
            <label htmlFor="password">Password</label>
            <div className="field">
              <LockKeyhole size={19} aria-hidden="true" />
              <input id="password" ref={pwRef} className="has-eye" type={showPassword ? 'text' : 'password'} value={password}
                onChange={e => setPassword(e.target.value)} placeholder="Masukkan password" required autoComplete="current-password" enterKeyHint="go" />
              <button type="button" className="eye" onClick={() => setShowPassword(v => !v)}
                aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'} aria-pressed={showPassword}>
                {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
              </button>
            </div>
          </div>

          <div className="row-between" style={{ marginTop: -4 }}>
            <span />
            <Link href="/forgot-password" className="btn-ghost">Lupa password?</Link>
          </div>

          <button type="submit" className="btn-main" disabled={busy || !username.trim() || !password}>
            {loading === 'password' ? <><Loader2 size={18} className="spin" aria-hidden="true" /> Memproses...</> : <>Masuk <ArrowRight size={18} aria-hidden="true" /></>}
          </button>
        </form>

        <div className="divider" role="separator">ATAU LOGIN BIOMETRIK</div>

        <div className="bio-row">
          <button type="button" className="bio-btn" onClick={biometricLogin} disabled={busy}
            data-tip={bioTip || 'Login dengan sidik jari'} aria-label="Login biometrik sidik jari">
            {loading === 'passkey' ? <Loader2 size={36} className="spin" aria-hidden="true" /> : <Fingerprint size={38} aria-hidden="true" />}
          </button>
          <button type="button" className="bio-btn" onClick={biometricLogin} disabled={busy}
            data-tip={bioTip || 'Login dengan pengenalan wajah'} aria-label="Login biometrik pengenalan wajah">
            {loading === 'passkey' ? <Loader2 size={36} className="spin" aria-hidden="true" /> : <ScanFace size={38} aria-hidden="true" />}
          </button>
        </div>
        <p className="bio-hint">Gunakan autentikator yang tersedia pada perangkat Anda.</p>

        <div className="auth-note" style={{ marginTop: 18 }}>
          <Info size={15} aria-hidden="true" />
          <span><b>Peserta PPDS</b>: gunakan akun pribadi Anda. Akun DPJP tidak boleh dipinjamkan atau digunakan bersama.</span>
        </div>

        <AuthFooter />
      </section>
    </main>
  );
}
