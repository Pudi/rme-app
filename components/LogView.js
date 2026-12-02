'use client';
import { useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, Ban, Fingerprint, Globe, KeyRound, LifeBuoy, LogIn, LogOut, Monitor, RefreshCw, ShieldAlert, ShieldCheck, Smartphone, UserCog, Users, XCircle } from 'lucide-react';
import { api } from '@/lib/client';
import { Chips, Pager, SearchBox, nf, usePaged } from './cts/hubkit';

/* Audit Login: ringkasan periode → sorotan risiko (akun/IP gagal terbanyak) → linimasa peristiwa per hari.
   Password, OTP, dan data biometrik tidak pernah dicatat. */
const PERIODS = [['1', '24 jam'], ['7', '7 hari'], ['30', '30 hari'], ['all', 'Semua']];
const CATS = [['', 'Semua peristiwa'], ['LOGIN', 'Login & sesi'], ['LOGOUT', 'Logout'], ['LOCKOUT', 'Pembatasan'], ['RECOVERY', 'Pemulihan akun'],
  ['PASSWORD', 'Password'], ['PASSKEY', 'Perangkat biometrik'], ['PPDS', 'PPDS'], ['ADMIN', 'Aksi admin'], ['USER', 'Data user']];
const STATUS = { SUCCESS: ['ok', 'Berhasil'], FAILED: ['bad', 'Gagal'], BLOCKED: ['warn', 'Diblokir'] };
const LABEL = {
  LOGIN: 'Masuk', REAUTH: 'Verifikasi ulang', SESSION_REPLACED: 'Sesi digantikan perangkat lain', LOGOUT: 'Keluar', LOCKOUT: 'Akun dibatasi sementara',
  RECOVERY_START: 'Mulai pemulihan akun', RECOVERY_OTP_SEND: 'Kirim OTP pemulihan', RECOVERY_OTP_VERIFY: 'Verifikasi OTP pemulihan', RECOVERY_CASE: 'Pengajuan pemulihan ke Helpdesk',
  RECOVERY_CASE_APPROVE: 'Pemulihan disetujui', RECOVERY_CASE_REJECT: 'Pemulihan ditolak', PASSWORD_CHANGE: 'Ganti password', PASSWORD_RESET: 'Reset password',
  PASSKEY_REGISTER: 'Daftarkan perangkat biometrik', PASSKEY_REVOKE: 'Cabut perangkat biometrik', CONTACT_VERIFY: 'Verifikasi kontak',
  PPDS_REGISTER: 'Registrasi PPDS', PPDS_ROTATION_ADD: 'Tambah rotasi PPDS', PPDS_STATUS: 'Ubah status PPDS',
  USER_CREATE: 'Tambah user', USER_UPDATE: 'Ubah user', USER_DELETE: 'Hapus user',
};
const METHOD = { PASSWORD: 'Password', PASSKEY: 'Biometrik', OTP: 'OTP', RECOVERY: 'Pemulihan', HELPDESK: 'Helpdesk', ADMIN: 'Admin', POST: 'Sistem' };
const humanize = e => LABEL[e] || e.toLowerCase().replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
function iconOf(e, status) {
  if (status === 'BLOCKED' || e === 'LOCKOUT') return Ban;
  if (e.startsWith('LOGOUT')) return LogOut;
  if (e.startsWith('RECOVERY')) return LifeBuoy;
  if (e.startsWith('PASSWORD')) return KeyRound;
  if (e.startsWith('PASSKEY')) return Fingerprint;
  if (/^(LOGIN|REAUTH|SESSION)/.test(e)) return status === 'FAILED' ? XCircle : LogIn;
  return UserCog;
}
// Ringkas user agent → "Chrome · Windows" (tanpa menyimpan apa pun)
function device(ua = '') {
  if (!ua) return null;
  const b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const o = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return { label: [b, o].filter(Boolean).join(' · '), mobile: /Android|iPhone|iPad|Mobile/.test(ua) };
}
const tz = { timeZone: 'Asia/Jakarta' };
const dayKey = s => new Date(s).toLocaleDateString('en-CA', tz);
function dayLabel(k) {
  const today = new Date().toLocaleDateString('en-CA', tz);
  const yest = new Date(Date.now() - 864e5).toLocaleDateString('en-CA', tz);
  if (k === today) return 'Hari ini';
  if (k === yest) return 'Kemarin';
  return new Date(`${k}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}
const hhmm = s => new Date(s).toLocaleTimeString('id-ID', { ...tz, hour: '2-digit', minute: '2-digit' });
const ago = s => { const m = Math.round((Date.now() - new Date(s)) / 6e4); return m < 1 ? 'baru saja' : m < 60 ? `${m} mnt lalu` : m < 1440 ? `${Math.floor(m / 60)} jam lalu` : `${Math.floor(m / 1440)} hari lalu`; };
const initials = (n, u) => String(n || u || '?').split(/\s+/).filter(w => /[A-Za-z]/.test(w[0])).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';

export default function LogView() {
  const [period, setPeriod] = useState('7');
  const [status, setStatus] = useState('');
  const [event, setEvent] = useState('');
  const [q, setQ] = useState('');
  const [tick, setTick] = useState(0);
  const [s, setS] = useState(null);
  const base = { period, event, q };
  useEffect(() => {
    let alive = true;
    api(`/api/login-log?${new URLSearchParams({ view: 'summary', ...base })}`, 'GET', undefined, { background: true }).then(x => alive && setS(x)).catch(() => alive && setS(null));
    return () => { alive = false; };
  }, [period, event, q, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const { d, setPage } = usePaged('/api/login-log', 'list', { ...base, status, t: tick });
  const groups = useMemo(() => {
    const m = new Map();
    for (const r of d?.rows || []) { const k = dayKey(r.created_at); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
    return [...m];
  }, [d]);
  const rate = s?.total ? Math.round((s.failed + s.blocked) / s.total * 100) : 0;
  const plabel = PERIODS.find(p => p[0] === period)[1].toLowerCase();

  return (
    <div className="al">
      <header className="al-head">
        <div><h2>Audit Login</h2><p className="muted small"><ShieldCheck size={14} aria-hidden="true" /> Jejak autentikasi &amp; pemulihan akun. Password, OTP, dan data biometrik tidak pernah dicatat.</p></div>
        <div className="al-head-act">
          <Chips items={PERIODS} value={period} onChange={setPeriod} />
          <button className="icon-btn" onClick={() => setTick(t => t + 1)} aria-label="Muat ulang" title="Muat ulang"><RefreshCw size={16} /></button>
        </div>
      </header>

      <section className="al-kpi" aria-label="Ringkasan">
        {[['all', Activity, 'Peristiwa', s?.total, s?.last_at ? `terakhir ${ago(s.last_at)}` : period === 'all' ? 'seluruh catatan' : plabel],
          ['ok', LogIn, 'Berhasil', s?.success, s?.total ? `${100 - rate}% dari total` : '—'],
          ['bad', XCircle, 'Gagal', s?.failed, s?.total ? `${rate}% gagal/diblokir` : '—'],
          ['warn', Ban, 'Diblokir', s?.blocked, 'pembatasan percobaan'],
          ['acc', Users, 'Akun', s?.accounts, `${nf(s?.ips)} alamat IP`]].map(([k, I, l, v, sub], i) => (
          <button key={k} type="button" className={`al-k k-${k}${(k === 'ok' && status === 'SUCCESS') || (k === 'bad' && status === 'FAILED') || (k === 'warn' && status === 'BLOCKED') ? ' on' : ''}`} style={{ '--i': i }}
            onClick={() => setStatus(k === 'ok' ? 'SUCCESS' : k === 'bad' ? 'FAILED' : k === 'warn' ? 'BLOCKED' : '')} aria-label={`${l}: ${v ?? 0}`}>
            <span className="al-k-ico"><I size={18} aria-hidden="true" /></span>
            <b>{s ? nf(v) : '…'}</b><span>{l}</span><small>{sub}</small>
          </button>))}
      </section>

      {(s?.accounts_top?.length > 0 || s?.ips_top?.length > 0) && (
        <section className="al-watch" aria-label="Perlu perhatian">
          <div className="al-watch-h"><AlertTriangle size={16} aria-hidden="true" /> <b>Perlu perhatian</b><span className="muted small">kegagalan terbanyak · {plabel}</span></div>
          <div className="al-watch-cols">
            {s.accounts_top.length > 0 && <div><h4>Akun</h4><ul>{s.accounts_top.map(a => (
              <li key={a.username}><button type="button" onClick={() => { setQ(a.username); setStatus(''); }} title="Tampilkan peristiwa akun ini">
                <span className="al-av sm">{initials(a.nama, a.username)}</span><span className="al-w-txt"><b>{a.nama || a.username}</b><small>{a.username} · {ago(a.last_at)}</small></span>
                <em className={a.n >= 5 ? 'hi' : ''}>{nf(a.n)}×</em></button></li>))}</ul></div>}
            {s.ips_top.length > 0 && <div><h4>Alamat IP</h4><ul>{s.ips_top.map(a => (
              <li key={a.ip}><button type="button" onClick={() => { setQ(a.ip); setStatus(''); }} title="Tampilkan peristiwa dari IP ini">
                <span className="al-av sm ip"><Globe size={14} /></span><span className="al-w-txt"><b className="mono">{a.ip}</b><small>{a.accounts} akun · {ago(a.last_at)}</small></span>
                <em className={a.accounts >= 3 || a.n >= 10 ? 'hi' : ''}>{nf(a.n)}×</em></button></li>))}</ul></div>}
          </div>
        </section>)}

      <div className="al-tools">
        <SearchBox value={q} onChange={setQ} placeholder="Cari akun, nama, IP, kode, atau keterangan…" />
        <div className="al-filters">
          <Chips items={[['', 'Semua', s?.total], ['SUCCESS', 'Berhasil', s?.success], ['FAILED', 'Gagal', s?.failed], ['BLOCKED', 'Diblokir', s?.blocked]]} value={status} onChange={setStatus} />
          <select value={event} onChange={e => setEvent(e.target.value)} aria-label="Kategori peristiwa">{CATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </div>
      </div>

      <section className="al-feed card" aria-live="polite">
        {!d && <p className="muted al-empty">Memuat…</p>}
        {d && !d.rows.length && <div className="al-empty"><ShieldCheck size={32} aria-hidden="true" /><b>Tidak ada peristiwa</b><span className="muted small">Ubah periode atau filter untuk melihat catatan lain.</span></div>}
        {groups.map(([k, rows]) => (
          <div key={k} className="al-day">
            <h3><span>{dayLabel(k)}</span><small>{rows.length} peristiwa</small></h3>
            <ol>
              {rows.map(r => {
                const [sk, sl] = STATUS[r.status] || ['gray', r.status];
                const I = iconOf(r.event_type, r.status);
                const dev = device(r.ua);
                return (
                  <li key={r.id} className={`al-row s-${sk}`}>
                    <span className="al-ico" aria-hidden="true"><I size={16} /></span>
                    <div className="al-main">
                      <div className="al-l1"><b>{humanize(r.event_type)}</b><span className={`al-st s-${sk}`}>{sl}</span>
                        {r.failure_code && r.failure_code !== 'AUTH-000' && <code className="al-code" title="Kode kegagalan">{r.failure_code}</code>}</div>
                      <div className="al-l2">
                        <span className="al-who"><span className="al-av">{initials(r.nama, r.username)}</span>{r.nama ? <><b>{r.nama}</b><span className="muted">{r.username}</span></> : <b>{r.username || 'Tanpa akun'}</b>}</span>
                        {r.method && <span className="al-tag">{METHOD[r.method] || r.method}</span>}
                      </div>
                      {r.reason && <p className="al-reason">{r.reason}</p>}
                      <div className="al-l3">
                        {r.ip && <span><Globe size={12} aria-hidden="true" /> <span className="mono">{r.ip}</span></span>}
                        {dev && <span title={r.ua}>{dev.mobile ? <Smartphone size={12} aria-hidden="true" /> : <Monitor size={12} aria-hidden="true" />} {dev.label}</span>}
                      </div>
                    </div>
                    <time className="al-time" dateTime={r.created_at} title={new Date(r.created_at).toLocaleString('id-ID', { ...tz, dateStyle: 'full', timeStyle: 'medium' })}>
                      {hhmm(r.created_at)}<small>{ago(r.created_at)}</small></time>
                  </li>);
              })}
            </ol>
          </div>))}
        {d?.rows.some(r => r.status !== 'SUCCESS') && status === '' && <p className="al-note muted small"><ShieldAlert size={13} aria-hidden="true" /> Kegagalan berulang dari satu IP ke banyak akun dapat menandakan percobaan tebak password — tinjau di panel "Perlu perhatian".</p>}
      </section>
      <Pager d={d} setPage={setPage} />
    </div>
  );
}
