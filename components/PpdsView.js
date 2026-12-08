'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, CalendarRange, CheckCircle2, ChevronRight, Clock, GraduationCap, KeyRound, Loader2, LogIn, Plus, Search, ShieldCheck, ShieldOff, Stethoscope, Unlock, UserPlus, Users, XCircle } from 'lucide-react';
import { api, fmtDate, fmtTime } from '@/lib/client';
import { Modal, useToast } from './ui';
import Notice from './Notice';
import RecoveryCaseModal from './RecoveryCaseModal';
import ActivateDefaultModal from './ActivateDefaultModal';
import { useCan, ReadOnlyBadge } from './Shell';

/* Akses PPDS (blueprint PPDS bab VII) — v0.66.5: kartu peserta dengan kesiapan login & progres rotasi,
   KPI yang dapat difilter, pencarian, dialog Kelola bertab (Ringkasan · Rotasi · Status). Prefix CSS: pp- */
const STATUS = {
  PENDING: ['warn', 'Pending', 'Terdaftar, menunggu verifikasi & rotasi.'],
  ACTIVE: ['ok', 'Aktif', 'Boleh login selama ada rotasi yang berlaku.'],
  SUSPENDED: ['bad', 'Ditangguhkan', 'Akses dihentikan sementara; sesi diakhiri.'],
  EXPIRED: ['gray', 'Berakhir', 'Masa pendidikan/rotasi selesai.'],
  REVOKED: ['bad', 'Dicabut', 'Akses dicabut permanen; sesi diakhiri.'],
};
// tanggal hari ini menurut WIB (bukan UTC) agar sama dengan aturan login
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
const ymd = d => String(d || '').slice(0, 10);
const dayDiff = (a, b) => Math.round((new Date(`${ymd(b)}T00:00:00Z`) - new Date(`${ymd(a)}T00:00:00Z`)) / 864e5);
const addMonths = (d, m) => { const x = new Date(`${ymd(d)}T00:00:00Z`); x.setUTCMonth(x.getUTCMonth() + m); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); };
const initials = n => String(n || '?').replace(/^dr\.?\s*/i, '').replace(/\([^)]*\)/g, '').replace(/[^\p{L}\s]/gu, '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();

/* Kesiapan login PPDS: semua syarat yang diperiksa server saat login, dalam satu daftar */
export function readiness(t) {
  const d = t.today || today();
  const act = (t.rotations || []).filter(r => r.status === 'ACTIVE');
  const cur = act.find(r => r.berlaku);
  const next = act.filter(r => ymd(r.start_date) > d).sort((a, b) => ymd(a.start_date).localeCompare(ymd(b.start_date)))[0];
  const tempExpired = t.must_change && t.temp_password_expires && new Date(t.temp_password_expires) < new Date();
  const checks = [
    { ok: t.active !== false, short: 'Akun nonaktif', label: 'Akun pengguna aktif', fail: 'Akun pengguna dinonaktifkan — aktifkan di Master User.' },
    { ok: !!t.activated, short: 'Password belum diaktivasi', label: 'Password sudah diaktivasi', fail: 'Password belum diaktivasi — gunakan Aktivasi (password default) atau tautan/kode.', fix: 'activate' },
    { ok: !tempExpired, short: 'Password default kedaluwarsa', label: 'Password default masih berlaku', fail: 'Password default sudah kedaluwarsa — reset ke password default lagi.', fix: 'activate' },
    { ok: t.status === 'ACTIVE', short: `Status ${STATUS[t.status]?.[1] || t.status}`, label: 'Status peserta Aktif', fail: `Status peserta ${STATUS[t.status]?.[1] || t.status} — ubah ke Aktif di tab Status.`, fix: 'status' },
    { ok: !!cur, short: next ? `Rotasi mulai ${fmtDate(next.start_date)}` : 'Tidak ada rotasi berlaku', label: 'Rotasi berlaku hari ini', fail: next ? `Rotasi baru mulai ${fmtDate(next.start_date)} — login bisa sejak tanggal itu (atau majukan tanggal mulai).` : 'Tidak ada rotasi yang berlaku hari ini — tambahkan rotasi.', fix: 'rotasi' },
    { ok: !t.locked_until, short: 'Diblokir sementara', label: 'Tidak sedang diblokir', fail: `Login diblokir sementara (salah password berulang) s/d ${fmtTime(t.locked_until)}.`, fix: 'unlock' },
  ];
  return { checks, ready: checks.every(c => c.ok), first: checks.find(c => !c.ok), cur, next };
}
const rotState = (r, d) => r.status !== 'ACTIVE' ? (r.status === 'REVOKED' ? ['bad', 'Dicabut'] : ['gray', 'Diakhiri']) : r.berlaku ? ['ok', 'Berlaku'] : ymd(r.start_date) > d ? ['warn', 'Akan datang'] : ['gray', 'Lewat'];

function RotBar({ r, d }) {
  const total = dayDiff(r.start_date, r.end_date) + 1; const done = Math.min(total, Math.max(0, dayDiff(r.start_date, d) + 1));
  const left = dayDiff(d, r.end_date);
  return <div className="pp-rbar" title={`Hari ke-${done} dari ${total}`}><i style={{ '--p': `${(done / total) * 100}%` }} className={left <= 7 ? 'end' : ''} />
    <small>{left <= 0 ? 'Berakhir hari ini' : `Sisa ${left} hari`} · s/d {fmtDate(r.end_date)}</small></div>;
}

export default function PpdsView() {
  const toast = useToast();
  const { write: canWrite } = useCan('master.iam.ppds');
  const [data, setData] = useState(null);
  const [adding, setAdding] = useState(false);
  const [detail, setDetail] = useState(null);
  const [recovering, setRecovering] = useState(null);
  const [activating, setActivating] = useState(null);
  const [q, setQ] = useState('');
  const [f, setF] = useState('');

  const load = useCallback(() => api('/api/ppds').then(d => { setData(d); setDetail(x => x && { ...x, t: d.trainees.find(t => t.id === x.t.id) || x.t }); })
    .catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);

  const d = data?.trainees?.[0]?.today || today();
  const rows = useMemo(() => (data?.trainees || []).map(t => ({ t, r: readiness(t) })), [data]);
  const kind = ({ t, r }) => ({ ready: r.ready, todo: !r.ready && t.status === 'ACTIVE', pending: t.status === 'PENDING', ending: r.cur && dayDiff(d, r.cur.end_date) <= 7, off: ['SUSPENDED', 'EXPIRED', 'REVOKED'].includes(t.status) });
  const stats = useMemo(() => { const s = { all: rows.length, ready: 0, todo: 0, pending: 0, ending: 0, off: 0 }; rows.forEach(x => { const k = kind(x); for (const key in k) if (k[key]) s[key]++; }); return s; }, [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter(x => (!f || kind(x)[f]) && (!s || [x.t.nama, x.t.username, x.t.program, x.t.institusi, x.t.nip].some(v => String(v || '').toLowerCase().includes(s))))
      .sort((a, b) => (a.r.ready - b.r.ready) || String(a.t.nama).localeCompare(String(b.t.nama)));
  }, [rows, q, f]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = (t, tab = 'sum') => setDetail({ t, tab });

  return (
    <div className="um pp">
      <header className="um-head">
        <div><h2>Akses PPDS</h2><p className="muted small">Akun individual peserta PPDS — akses berbatas waktu sesuai rotasi dan supervisor.</p></div>
        <div className="row"><ReadOnlyBadge code="master.iam.ppds" />{canWrite && <button className="btn primary" onClick={() => setAdding(true)}><UserPlus size={16} aria-hidden="true" /> Registrasi Peserta</button>}</div>
      </header>

      <section className="um-kpi" aria-label="Ringkasan PPDS">
        {[['', Users, 'Peserta terdaftar', stats.all, `${data?.institutions.length ?? 0} institusi pendidikan`, 'all'],
          ['ready', LogIn, 'Siap login', stats.ready, 'aktif & dalam rotasi', 'ok'],
          ['todo', AlertTriangle, 'Perlu tindakan', stats.todo, 'aktif tetapi belum bisa login', 'bad'],
          ['ending', CalendarClock, 'Rotasi segera berakhir', stats.ending, '≤ 7 hari lagi', 'warn'],
          ['pending', Clock, 'Menunggu aktivasi', stats.pending, `${stats.off} nonaktif/berakhir`, 'gray']].map(([k, I, l, v, sub, tone], i) => (
          <button key={l} type="button" className={`um-k t-${tone}${f === k ? ' on' : ''}`} style={{ '--i': i }} onClick={() => setF(f === k ? '' : k)} aria-pressed={f === k}>
            <span className="um-k-ico"><I size={18} aria-hidden="true" /></span><b>{data ? v : '…'}</b><span>{l}</span><small>{sub}</small>
          </button>))}
      </section>

      <div className="um-tools">
        <div className="field kp-search"><Search size={18} aria-hidden="true" /><input placeholder="Cari nama, username, program, atau institusi…" value={q} onChange={e => setQ(e.target.value)} aria-label="Cari peserta" /></div>
        <div className="um-filters"><div className="seg" role="tablist" aria-label="Filter">{[['', 'Semua', stats.all], ['ready', 'Siap login', stats.ready], ['todo', 'Perlu tindakan', stats.todo], ['pending', 'Pending', stats.pending], ['off', 'Nonaktif', stats.off]].map(([k, l, n]) => (
          <button key={k} role="tab" aria-selected={f === k} className={f === k ? 'on' : ''} onClick={() => setF(k)}>{l}<em> {n}</em></button>))}</div></div>
      </div>

      {!data ? <div className="pp-grid">{[0, 1, 2].map(i => <div key={i} className="pp-card skl" />)}</div>
        : !shown.length ? <div className="um-empty card"><GraduationCap size={30} aria-hidden="true" /><b>{rows.length ? 'Tidak ada peserta yang cocok' : 'Belum ada peserta PPDS'}</b>
          <span className="muted small">{rows.length ? 'Ubah kata kunci atau filter.' : 'Daftarkan peserta, tambahkan rotasi, lalu aktifkan.'}</span>
          {!rows.length && canWrite && <button className="btn primary" onClick={() => setAdding(true)}><UserPlus size={15} aria-hidden="true" /> Registrasi Peserta</button>}</div>
          : <section className="pp-grid" aria-live="polite">{shown.map(({ t, r }, i) => {
            const [sk, sl] = STATUS[t.status] || ['gray', t.status];
            return (
              <article key={t.id} className={`pp-card ${r.ready ? 'ok' : t.status === 'ACTIVE' ? 'bad' : 'idle'}`} style={{ '--i': i }}>
                <button type="button" className="pp-card-main" onClick={() => open(t)} aria-label={`Kelola ${t.nama}`}>
                  <span className="pp-av" aria-hidden="true">{initials(t.nama)}</span>
                  <span className="pp-id"><b>{t.nama}</b><small>{t.username} · {t.institusi}</small><small className="pp-prog">{t.program}{t.tingkat ? ` · ${t.tingkat}` : ''}</small></span>
                  <ChevronRight size={18} className="pp-go" aria-hidden="true" />
                </button>
                <div className="pp-rot">
                  {r.cur ? <><span className="pp-rot-h"><Stethoscope size={14} aria-hidden="true" /><b>{r.cur.unit}</b><small>{r.cur.supervisor}</small></span><RotBar r={r.cur} d={d} /></>
                    : r.next ? <span className="pp-rot-h warn"><CalendarRange size={14} aria-hidden="true" /><b>{r.next.unit}</b><small>mulai {fmtDate(r.next.start_date)} · {dayDiff(d, r.next.start_date)} hari lagi</small></span>
                      : <span className="pp-rot-h none"><CalendarRange size={14} aria-hidden="true" /><small>Belum ada rotasi berlaku</small></span>}
                </div>
                <footer className="pp-foot">
                  <span className={`pp-pill ${sk}`}>{sl}</span>
                  {r.ready ? <span className="pp-login ok"><CheckCircle2 size={14} aria-hidden="true" /> Siap login</span>
                    : <span className="pp-login bad"><XCircle size={14} aria-hidden="true" /> {r.first.short}</span>}
                  {canWrite && !r.ready && r.first.fix && <button type="button" className="btn sm pp-fix" onClick={() => open(t, r.first.fix === 'rotasi' ? 'rot' : r.first.fix === 'status' ? 'status' : 'sum')}>Perbaiki</button>}
                </footer>
              </article>);
          })}</section>}

      {adding && <RegisterModal data={data} onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(); }} />}
      {detail && <DetailModal t={detail.t} tab0={detail.tab} data={data} canWrite={canWrite} onClose={() => setDetail(null)} onChanged={load}
        onRecover={() => setRecovering({ ...detail.t })} onActivate={() => setActivating(detail.t)} />}
      {activating && <ActivateDefaultModal user={{ ...activating, active: true }} onClose={() => setActivating(null)} onDone={load} />}
      {recovering && <RecoveryCaseModal user={recovering} onClose={() => setRecovering(null)} onDone={load} />}
    </div>
  );
}

function RegisterModal({ data, onClose, onDone }) {
  const toast = useToast();
  const [f, setF] = useState({ username: '', nama: '', nip: '', email: '', phone: '', institution_id: data.institutions[0]?.id || '', program: '', tingkat: '', contact_verified: false });
  const [busy, setBusy] = useState(false);
  const set = k => e => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const uOk = /^[a-zA-Z0-9._-]{3,30}$/.test(f.username);
  const valid = uOk && f.nama.trim() && f.program.trim() && f.institution_id;
  async function save() {
    setBusy(true);
    try { await api('/api/ppds', 'POST', f); toast('Peserta terdaftar', 'Lanjutkan: tambahkan rotasi, aktivasi password, lalu ubah status ke Aktif.'); onDone(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  }
  return (
    <Modal title={<span className="pp-mt"><UserPlus size={18} aria-hidden="true" /> Registrasi Peserta PPDS</span>} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={!valid || busy} onClick={save}>{busy ? <><Loader2 size={15} className="spin" aria-hidden="true" /> Menyimpan…</> : 'Daftarkan'}</button></>}>
      <ol className="pp-flow" aria-label="Alur aktivasi"><li className="on">Registrasi</li><li>Rotasi</li><li>Aktivasi password</li><li>Status Aktif</li></ol>
      <h4 className="pp-h">Identitas akun</h4>
      <div className="pp-form">
        <label>Nama lengkap<input value={f.nama} onChange={set('nama')} placeholder="sesuai daftar resmi institusi" /></label>
        <label>Username<input value={f.username} onChange={set('username')} autoComplete="off" placeholder="mis. ppds.nama" aria-invalid={!!f.username && !uOk} />
          <small className={f.username && !uOk ? 'bad' : ''}>3–30 karakter: huruf, angka, titik, garis bawah, strip.</small></label>
        <label>No. identitas peserta / NIM<input value={f.nip} onChange={set('nip')} /></label>
      </div>
      <h4 className="pp-h">Program pendidikan</h4>
      <div className="pp-form">
        <label>Institusi pendidikan<select value={f.institution_id} onChange={set('institution_id')}>{data.institutions.map(i => <option key={i.id} value={i.id}>{i.nama}</option>)}</select></label>
        <label>Program / spesialisasi<input value={f.program} onChange={set('program')} placeholder="mis. Ilmu Penyakit Dalam" /></label>
        <label>Tingkat / semester<input value={f.tingkat} onChange={set('tingkat')} placeholder="mis. Semester 3" /></label>
      </div>
      <h4 className="pp-h">Kontak (untuk aktivasi & pemulihan)</h4>
      <div className="pp-form">
        <label>Email<input type="email" value={f.email} onChange={set('email')} /></label>
        <label>No. HP<input type="tel" value={f.phone} onChange={set('phone')} /></label>
      </div>
      <label className="pp-check"><input type="checkbox" checked={f.contact_verified} onChange={set('contact_verified')} /><span>Kontak sudah dicocokkan dengan data resmi institusi/koordinator</span></label>
      <Notice type="info" title="Akun individual" message="Setiap PPDS wajib memiliki akun sendiri. Data peserta harus sesuai daftar resmi dari institusi pendidikan." />
    </Modal>
  );
}

function DetailModal({ t, tab0, data, canWrite, onClose, onChanged, onRecover, onActivate }) {
  const [tab, setTab] = useState(tab0 || 'sum');
  const r = readiness(t);
  const [sk, sl] = STATUS[t.status] || ['gray', t.status];
  const TABS = [['sum', 'Ringkasan', ShieldCheck], ['rot', `Rotasi (${(t.rotations || []).length})`, CalendarRange], ['status', 'Status', KeyRound]];
  return (
    <Modal wide title={<span className="pp-mh"><span className="pp-av" aria-hidden="true">{initials(t.nama)}</span><span><b>{t.nama}</b><small>{t.username} · {t.program}</small></span></span>} onClose={onClose}>
      <div className="pp-mbadges"><span className={`pp-pill ${sk}`}>{sl}</span>{r.ready ? <span className="pp-login ok"><CheckCircle2 size={14} aria-hidden="true" /> Siap login</span> : <span className="pp-login bad"><XCircle size={14} aria-hidden="true" /> {r.first.short}</span>}</div>
      <div className="seg pp-tabs" role="tablist">{TABS.map(([k, l, I]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><I size={15} aria-hidden="true" /> {l}</button>)}</div>
      <div className="pp-pane" key={tab}>
        {tab === 'sum' && <>
          <Readiness t={t} canWrite={canWrite} onActivate={onActivate} onChanged={onChanged} goTab={setTab} />
          <dl className="pp-kv">
            <div><dt>Institusi</dt><dd>{t.institusi}</dd></div>
            <div><dt>Program</dt><dd>{t.program}{t.tingkat ? ` · ${t.tingkat}` : ''}</dd></div>
            <div><dt>Akun</dt><dd>{t.activated ? 'Teraktivasi' : 'Belum aktivasi'}{t.must_change ? ' · wajib ganti password' : ''}</dd></div>
            <div><dt>Login terakhir</dt><dd>{t.last_login ? fmtTime(t.last_login) : 'Belum pernah'}</dd></div>
            <div><dt>Kontak</dt><dd>{[t.email_verified && 'email ✓', t.phone_verified && 'HP ✓'].filter(Boolean).join(' · ') || 'belum terverifikasi'}</dd></div>
          </dl>
          {canWrite && <div className="pp-acts"><button className="btn primary" onClick={onActivate}><KeyRound size={15} aria-hidden="true" /> {t.activated ? 'Reset ke password default' : 'Aktivasi (password default)'}</button>
            <button className="btn" onClick={onRecover}>{t.activated ? 'Pemulihan via tautan/kode' : 'Aktivasi via tautan/kode'}</button></div>}
        </>}
        {tab === 'rot' && <Rotations t={t} data={data} canWrite={canWrite} onChanged={onChanged} />}
        {tab === 'status' && <StatusPane t={t} r={r} canWrite={canWrite} onChanged={onChanged} goTab={setTab} />}
      </div>
    </Modal>
  );
}

function Readiness({ t, canWrite, onActivate, onChanged, goTab }) {
  const toast = useToast();
  const { checks, ready } = readiness(t);
  const n = checks.filter(c => c.ok).length;
  const unlock = async () => { try { await api(`/api/ppds/${t.id}`, 'POST', { action: 'unlock' }); toast('Blokir login dibuka'); onChanged(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  return (
    <section className={`pp-ready ${ready ? 'ok' : 'bad'}`} aria-label="Kesiapan login">
      <header><LogIn size={16} aria-hidden="true" /><b>{ready ? 'Siap login' : 'Belum bisa login'}</b><span className="pp-meter" aria-hidden="true"><i style={{ '--p': `${(n / checks.length) * 100}%` }} /></span><small>{n}/{checks.length} syarat</small></header>
      <ul>{checks.map(c => <li key={c.label} className={c.ok ? 'ok' : 'bad'}>{c.ok ? <CheckCircle2 size={15} aria-hidden="true" /> : <XCircle size={15} aria-hidden="true" />}
        <span><b>{c.label}</b>{!c.ok && <small>{c.fail}</small>}</span>
        {!c.ok && canWrite && c.fix === 'unlock' && <button type="button" className="btn sm" onClick={unlock}><Unlock size={14} aria-hidden="true" /> Buka blokir</button>}
        {!c.ok && canWrite && c.fix === 'activate' && <button type="button" className="btn sm primary" onClick={onActivate}>{t.activated ? 'Reset password' : 'Aktivasi'}</button>}
        {!c.ok && canWrite && c.fix === 'rotasi' && <button type="button" className="btn sm" onClick={() => goTab('rot')}>Atur rotasi</button>}
        {!c.ok && canWrite && c.fix === 'status' && <button type="button" className="btn sm" onClick={() => goTab('status')}>Ubah status</button>}</li>)}</ul>
    </section>
  );
}

function Rotations({ t, data, canWrite, onChanged }) {
  const toast = useToast();
  const d = t.today || today();
  const [rot, setRot] = useState({ unit_id: data.units[0]?.id || '', supervisor_user_id: data.supervisors[0]?.id || '', start_date: d, end_date: addMonths(d, 1) });
  const [busy, setBusy] = useState(false);
  const [ending, setEnding] = useState(null);
  const list = [...(t.rotations || [])].sort((a, b) => ymd(b.start_date).localeCompare(ymd(a.start_date)));
  const overlap = rot.start_date && rot.end_date && list.some(r => r.status === 'ACTIVE' && ymd(r.start_date) <= rot.end_date && ymd(r.end_date) >= rot.start_date);
  const bad = !rot.end_date || rot.end_date < rot.start_date;
  const len = !bad ? dayDiff(rot.start_date, rot.end_date) + 1 : 0;
  async function add() {
    setBusy(true);
    try { await api(`/api/ppds/${t.id}/rotations`, 'POST', rot); toast('Rotasi ditambahkan', rot.start_date > d ? `Login baru bisa mulai ${fmtDate(rot.start_date)}.` : 'Berlaku mulai hari ini.'); onChanged(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  }
  return (
    <>
      {!list.length ? <div className="pp-none"><CalendarRange size={22} aria-hidden="true" /><span>Belum ada rotasi. PPDS hanya bisa login selama rotasi berlaku.</span></div>
        : <ol className="pp-tl">{list.map(r => { const [k, l] = rotState(r, d); return (
          <li key={r.id} className={k}>
            <span className="pp-tl-dot" aria-hidden="true" />
            <div className="pp-tl-b">
              <div className="pp-tl-h"><b>{r.unit}</b><span className={`pp-pill ${k}`}>{l}</span></div>
              <small>{fmtDate(r.start_date)} – {fmtDate(r.end_date)} · {dayDiff(r.start_date, r.end_date) + 1} hari · supervisor {r.supervisor}</small>
              {r.berlaku && <RotBar r={r} d={d} />}
              {k === 'warn' && <small className="pp-warn"><Clock size={12} aria-hidden="true" /> Dimulai {dayDiff(d, r.start_date)} hari lagi — login belum bisa sebelum tanggal ini.</small>}
            </div>
            {canWrite && r.status === 'ACTIVE' && ymd(r.end_date) >= d && <button className="btn sm" onClick={() => setEnding(r)}>Akhiri</button>}
          </li>); })}</ol>}
      {canWrite && <section className="pp-add">
        <h4 className="pp-h"><Plus size={15} aria-hidden="true" /> Tambah rotasi</h4>
        <div className="pp-form">
          <label>Unit<select value={rot.unit_id} onChange={e => setRot({ ...rot, unit_id: e.target.value })}>{data.units.map(u => <option key={u.id} value={u.id}>{u.nama}</option>)}</select></label>
          <label>Supervisor (dokter)<select value={rot.supervisor_user_id} onChange={e => setRot({ ...rot, supervisor_user_id: e.target.value })}>
            {data.supervisors.length ? data.supervisors.map(s => <option key={s.id} value={s.id}>{s.nama}</option>) : <option value="">Belum ada akun dokter</option>}</select></label>
          <label>Mulai<input type="date" value={rot.start_date} onChange={e => setRot({ ...rot, start_date: e.target.value })} /></label>
          <label>Selesai<input type="date" value={rot.end_date} min={rot.start_date} onChange={e => setRot({ ...rot, end_date: e.target.value })} /></label>
        </div>
        <div className="pp-presets"><small>Durasi cepat:</small>{[1, 2, 3, 6].map(m => <button key={m} type="button" className={rot.end_date === addMonths(rot.start_date, m) ? 'on' : ''} onClick={() => setRot({ ...rot, end_date: addMonths(rot.start_date, m) })}>{m} bulan</button>)}
          {rot.start_date !== d && <button type="button" onClick={() => setRot({ ...rot, start_date: d })}>Mulai hari ini</button>}</div>
        {!bad && <p className="pp-sum"><CalendarRange size={14} aria-hidden="true" /> {len} hari · {fmtDate(rot.start_date)} – {fmtDate(rot.end_date)}</p>}
        {overlap && <p className="pp-msg bad"><AlertTriangle size={14} aria-hidden="true" /> Periode tumpang tindih dengan rotasi aktif lain.</p>}
        {rot.start_date > d && !overlap && <p className="pp-msg warn"><Clock size={14} aria-hidden="true" /> Mulai di masa depan: peserta belum bisa login sampai {fmtDate(rot.start_date)}.</p>}
        <div className="pp-acts"><button className="btn primary" disabled={bad || overlap || !rot.supervisor_user_id || busy} onClick={add}>{busy ? <><Loader2 size={15} className="spin" aria-hidden="true" /> Menyimpan…</> : <><Plus size={15} aria-hidden="true" /> Tambah rotasi</>}</button></div>
      </section>}
      {ending && <EndRotation r={ending} onClose={() => setEnding(null)} onDone={() => { setEnding(null); onChanged(); }} />}
    </>
  );
}

function StatusPane({ t, r, canWrite, onChanged, goTab }) {
  const toast = useToast();
  const [s, setS] = useState(t.status);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const needNote = s !== t.status && s !== 'ACTIVE';
  const noRot = s === 'ACTIVE' && !(t.rotations || []).some(x => x.status === 'ACTIVE' && ymd(x.end_date) >= (t.today || today()));
  async function save() {
    setBusy(true);
    try { const res = await api(`/api/ppds/${t.id}`, 'PUT', { status: s, status_note: note }); toast('Status diperbarui', `${STATUS[s][1]}`); if (res.warn) toast('Perhatian', res.warn, 'warn'); setNote(''); onChanged(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  }
  return (
    <>
      <div className="pp-st" role="radiogroup" aria-label="Status peserta">{Object.entries(STATUS).map(([k, [tone, l, desc]]) => (
        <button key={k} type="button" role="radio" aria-checked={s === k} disabled={!canWrite} className={`${tone}${s === k ? ' on' : ''}`} onClick={() => setS(k)}>
          {k === 'ACTIVE' ? <ShieldCheck size={17} aria-hidden="true" /> : k === 'PENDING' ? <Clock size={17} aria-hidden="true" /> : <ShieldOff size={17} aria-hidden="true" />}
          <span><b>{l}{t.status === k && <em> · saat ini</em>}</b><small>{desc}</small></span></button>))}</div>
      {noRot && <p className="pp-msg bad"><AlertTriangle size={14} aria-hidden="true" /> Belum ada rotasi aktif. <button type="button" className="vx-link" onClick={() => goTab('rot')}>Tambah rotasi dulu</button></p>}
      {s === 'ACTIVE' && !noRot && !r.cur && <p className="pp-msg warn"><Clock size={14} aria-hidden="true" /> Rotasi belum dimulai — login baru bisa sejak {r.next ? fmtDate(r.next.start_date) : 'tanggal mulai rotasi'}.</p>}
      {['SUSPENDED', 'REVOKED', 'EXPIRED'].includes(s) && s !== t.status && <p className="pp-msg bad"><ShieldOff size={14} aria-hidden="true" /> Semua sesi peserta akan langsung diakhiri.</p>}
      {canWrite && s !== t.status && <label className="pp-note">Alasan perubahan{needNote ? ' (wajib)' : ' (opsional)'}<input value={note} onChange={e => setNote(e.target.value)} placeholder={needNote ? 'mis. cuti akademik, pelanggaran, rotasi selesai' : 'mis. verifikasi dokumen lengkap'} /></label>}
      {canWrite && <div className="pp-acts"><button className="btn primary" disabled={s === t.status || (needNote && note.trim().length < 5) || noRot || busy} onClick={save}>{busy ? <><Loader2 size={15} className="spin" aria-hidden="true" /> Menyimpan…</> : 'Simpan status'}</button></div>}
      <p className="muted small">Login PPDS hanya diizinkan bila status Aktif dan ada rotasi yang berlaku hari ini (WIB). Menangguhkan/mencabut langsung mengakhiri sesi.</p>
    </>
  );
}

function EndRotation({ r, onClose, onDone }) {
  const toast = useToast();
  const [note, setNote] = useState('');
  async function go(action) {
    try { await api(`/api/ppds/rotations/${r.id}`, 'POST', { action, note }); toast(action === 'end' ? 'Rotasi diakhiri' : 'Rotasi dicabut'); onDone(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  return (
    <Modal title={`Akhiri rotasi ${r.unit}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn danger" disabled={note.trim().length < 5} onClick={() => go('revoke')}>Cabut</button><button className="btn primary" disabled={note.trim().length < 5} onClick={() => go('end')}>Akhiri</button></>}>
      <p className="muted small">Akhiri = rotasi selesai hari ini. Cabut = rotasi dibatalkan (mis. pelanggaran). Peserta tidak bisa login tanpa rotasi berlaku.</p>
      <label className="pp-note">Alasan<input value={note} onChange={e => setNote(e.target.value)} placeholder="mis. Rotasi selesai lebih awal" autoFocus /></label>
    </Modal>
  );
}
