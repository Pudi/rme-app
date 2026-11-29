'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { KeyRound, ArrowLeft, Loader2 } from 'lucide-react';
import { api } from '@/lib/client';
import { AuthBrand, AuthFooter } from './LoginForm';
import Notice from './Notice';
import NewPasswordForm from './NewPasswordForm';

/* Aktivasi akun / pemulihan via Helpdesk: tautan (?token=) atau kode serah langsung.
   Pengguna membuat password sendiri — petugas tidak pernah mengetahuinya. */
export default function ResetPassword() {
  const router = useRouter();
  const params = useSearchParams();
  const [code, setCode] = useState('');
  const [token, setToken] = useState(null);
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  async function check(t) {
    setBusy(true); setNotice(null);
    try { setInfo(await api('/api/auth/recovery/token', 'POST', { token: t })); setToken(t); }
    catch (e) { setNotice({ type: 'error', title: 'Tautan/kode tidak berlaku', message: e.message, code: 'REC-401' }); }
    setBusy(false);
  }
  useEffect(() => {
    const t = params.get('token');
    if (t) { check(t); window.history.replaceState(null, '', '/reset-password'); } // hapus token dari address bar/riwayat
  }, [params]);

  async function save(pw) {
    setBusy(true); setNotice(null);
    try { await api('/api/auth/recovery/reset', 'POST', { token, password: pw }); router.replace('/login?reason=reset'); }
    catch (e) { setNotice({ type: 'error', title: 'Password belum tersimpan', message: e.message }); setBusy(false); }
  }

  return (
    <main className="auth-wrap">
      <section className="auth-card">
        <AuthBrand title={info?.activation ? 'Aktivasi Akun' : 'Pemulihan Akun'}
          subtitle={info ? `${info.nama} (${info.username})` : 'Masukkan kode dari Helpdesk IT atau buka tautan yang dikirim ke email/HP Anda'} />
        <div aria-live="polite" style={{ marginBottom: notice ? 14 : 0 }}>{notice && <Notice {...notice} />}</div>
        {!info ? (
          <form className="auth-form" onSubmit={e => { e.preventDefault(); check(code); }}>
            <div>
              <label htmlFor="rc">Kode aktivasi / pemulihan</label>
              <div className="field"><KeyRound size={19} aria-hidden="true" />
                <input id="rc" value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="XXXX-XXXX-XXXX" autoCapitalize="characters" autoComplete="off" spellCheck={false} />
              </div>
            </div>
            <button className="btn-main" disabled={busy || code.replace(/-/g, '').length < 12}>{busy ? <Loader2 size={18} className="spin" /> : 'LANJUTKAN'}</button>
          </form>
        ) : (
          <NewPasswordForm onSubmit={save} busy={busy} username={info.username} submitLabel={info.activation ? 'Aktifkan akun' : 'Simpan password'} />
        )}
        <div style={{ textAlign: 'center', marginTop: 16 }}>
          <Link href="/login" className="btn-ghost" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><ArrowLeft size={16} /> Kembali ke halaman masuk</Link>
        </div>
        <AuthFooter />
      </section>
    </main>
  );
}
