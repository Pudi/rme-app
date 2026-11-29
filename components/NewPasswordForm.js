'use client';
import { useState } from 'react';
import { LockKeyhole, Eye, EyeOff, Check, X, Loader2 } from 'lucide-react';
import { PASSWORD_POLICY } from '@/lib/codes';

// Form password baru + indikator kebijakan password (dipakai lupa password, aktivasi, ganti password)
export default function NewPasswordForm({ onSubmit, busy, submitLabel = 'Simpan password', username = '' }) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [show, setShow] = useState(false);
  const checks = PASSWORD_POLICY.map(([k, label, ok]) => ({ k, label, ok: ok(pw) }));
  const notUser = !username || !pw.toLowerCase().includes(username.toLowerCase());
  const valid = checks.every(c => c.ok) && notUser && pw === pw2;

  return (
    <form className="auth-form" onSubmit={e => { e.preventDefault(); if (valid && !busy) onSubmit(pw); }}>
      <div>
        <label htmlFor="np1">Password baru</label>
        <div className="field">
          <LockKeyhole size={19} aria-hidden="true" />
          <input id="np1" className="has-eye" type={show ? 'text' : 'password'} value={pw} onChange={e => setPw(e.target.value)}
            autoComplete="new-password" placeholder="Buat password baru" aria-describedby="np-policy" />
          <button type="button" className="eye" onClick={() => setShow(v => !v)} aria-label={show ? 'Sembunyikan password' : 'Tampilkan password'}>
            {show ? <EyeOff size={19} /> : <Eye size={19} />}
          </button>
        </div>
        <ul className="policy" id="np-policy" aria-label="Kebijakan password">
          {checks.map(c => <li key={c.k} className={c.ok ? 'ok' : ''}>{c.ok ? <Check size={13} /> : <X size={13} />}{c.label}</li>)}
          {username && <li className={pw && notUser ? 'ok' : ''}>{pw && notUser ? <Check size={13} /> : <X size={13} />}Tidak memuat username</li>}
        </ul>
      </div>
      <div>
        <label htmlFor="np2">Ulangi password baru</label>
        <div className="field">
          <LockKeyhole size={19} aria-hidden="true" />
          <input id="np2" type={show ? 'text' : 'password'} value={pw2} onChange={e => setPw2(e.target.value)} autoComplete="new-password" placeholder="Ketik ulang password" />
        </div>
        {pw2 && pw !== pw2 && <p className="small" style={{ color: 'var(--danger)', margin: '6px 0 0' }}>Password tidak sama.</p>}
      </div>
      <p className="small muted" style={{ margin: 0 }}>Tidak boleh sama dengan 5 password terakhir. Jangan berikan password kepada siapa pun, termasuk petugas IT.</p>
      <button className="btn-main" disabled={!valid || busy}>{busy ? <><Loader2 size={18} className="spin" /> Menyimpan...</> : submitLabel}</button>
    </form>
  );
}
