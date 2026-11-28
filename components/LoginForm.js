'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from './ui';
import {
  api, failedLoginSignal, webauthnLogin, webauthnSupported,
  loadFaceApi, startCamera, stopCamera, captureDescriptor,
} from '@/lib/client';

const FingerprintIcon = () => (
  <svg width="72" height="72" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
    <path d="M12 11v4c0 2-.5 4-1.5 6M8.5 15c0-2 0-3 .5-4a3.5 3.5 0 0 1 6 0M5.5 18c.7-1.5 1-3 1-5a5.5 5.5 0 0 1 11 0c0 1.2-.1 2.3-.3 3.3M3 11a9 9 0 0 1 18 0c0 1.3-.1 2.4-.3 3.5M12 6.5V7" />
  </svg>
);

const TABS = [['password', 'Password'], ['fp', 'Sidik Jari'], ['face', 'Wajah']];

export default function LoginForm() {
  const router = useRouter();
  const toast = useToast();
  const [tab, setTab] = useState('password');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [camStatus, setCamStatus] = useState('');
  const [shaking, setShaking] = useState(false);
  const [fpSupported, setFpSupported] = useState(true);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  useEffect(() => setFpSupported(webauthnSupported()), []);
  // Matikan kamera saat pindah tab atau keluar halaman
  useEffect(() => () => { stopCamera(streamRef.current); streamRef.current = null; }, [tab]);

  const showError = (msg, notify = true) => {
    setError(msg);
    setShaking(false);
    requestAnimationFrame(() => setShaking(true));
    if (notify) {
      toast('Login gagal', msg, 'danger', 9000);
      failedLoginSignal(msg);
    }
  };
  const handle = e => {
    if (e.name === 'NotAllowedError' && tab === 'fp') return showError('Verifikasi biometrik dibatalkan atau ditolak oleh perangkat.', false);
    showError(e.message, !!e.data?.notify);
  };
  const done = () => { router.replace('/dashboard'); router.refresh(); };
  const askNotify = () => {
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  };

  async function loginPassword(e) {
    e.preventDefault();
    if (busy) return;
    setError(''); setBusy(true);
    try { await api('/api/auth/login', 'POST', { username, password }); done(); }
    catch (err) { handle(err); setPassword(''); setBusy(false); }
  }
  async function loginFingerprint() {
    setError(''); setBusy(true);
    try { await webauthnLogin(username.trim()); done(); }
    catch (err) { handle(err); setBusy(false); }
  }
  async function loginFace() {
    setError('');
    if (!username.trim()) return showError('Isi username terlebih dahulu untuk login wajah.', false);
    setBusy(true); setCamOn(true);
    try {
      await loadFaceApi(setCamStatus);
      setCamStatus('Mengaktifkan kamera…');
      streamRef.current = await startCamera(videoRef.current);
      const { mean } = await captureDescriptor(videoRef.current, 3, setCamStatus);
      setCamStatus('Memverifikasi…');
      await api('/api/auth/face', 'POST', { username: username.trim(), descriptor: mean });
      stopCamera(streamRef.current);
      done();
    } catch (err) {
      stopCamera(streamRef.current); streamRef.current = null;
      setCamOn(false); setCamStatus('');
      handle(err); setBusy(false);
    }
  }

  const switchTab = t => { if (!busy) { setTab(t); setError(''); setCamOn(false); } };

  return (
    <div className="login-wrap">
      <div className={`login-card ${shaking ? 'shake' : ''}`} onAnimationEnd={() => setShaking(false)}>
        <div className="logo"><i>RM</i><div><h2 style={{ margin: 0 }}>RME</h2><div className="muted small">Rekam Medis Elektronik</div></div></div>
        <div className="tabs" role="tablist">
          {TABS.map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => switchTab(k)} disabled={busy && tab !== k}>{l}</button>
          ))}
        </div>
        <form onSubmit={tab === 'password' ? loginPassword : e => e.preventDefault()}>
          <label htmlFor="u">Username</label>
          <input id="u" value={username} onChange={e => setUsername(e.target.value)} onFocus={askNotify}
            autoComplete="username webauthn" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            enterKeyHint={tab === 'password' ? 'next' : 'go'} disabled={busy} />

          {tab === 'password' && (<>
            <label htmlFor="p">Password</label>
            <input id="p" type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" enterKeyHint="go" />
            <button className="btn primary block" disabled={busy}>{busy ? 'Memeriksa…' : 'Masuk'}</button>
          </>)}

          {tab === 'fp' && (<>
            <div className="fp"><FingerprintIcon /></div>
            <p className="muted small center">
              Gunakan sensor sidik jari / Face ID / Windows Hello perangkat ini. Username boleh dikosongkan bila perangkat sudah terdaftar.
            </p>
            {!fpSupported && <div className="alert">Sidik jari memerlukan HTTPS/localhost dan browser yang mendukung WebAuthn.</div>}
            <button type="button" className="btn primary block" disabled={busy || !fpSupported} onClick={loginFingerprint}>
              {busy ? 'Menunggu sidik jari…' : 'Verifikasi Sidik Jari'}
            </button>
          </>)}

          {tab === 'face' && (<>
            <div className={`camera ${camOn ? '' : 'idle'}`}>
              <video ref={videoRef} playsInline muted autoPlay />
              {camOn ? <><div className="ring" /><div className="stat" aria-live="polite">{camStatus}</div></>
                : <div className="cam-hint">Kamera depan akan aktif saat pemindaian dimulai</div>}
            </div>
            <button type="button" className="btn primary block" disabled={busy} onClick={loginFace}>
              {busy ? 'Memindai…' : 'Mulai Pindai Wajah'}
            </button>
          </>)}
        </form>
        {error && <div className="alert" role="alert">{error}</div>}
      </div>
    </div>
  );
}
