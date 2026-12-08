'use client';
import { useCallback, useEffect, useState } from 'react';
import { Plus, GraduationCap, CheckCircle2, XCircle, LogIn, Unlock } from 'lucide-react';
import { api, fmtDate, fmtTime } from '@/lib/client';
import { Badge, Modal, useToast } from './ui';
import Notice from './Notice';
import RecoveryCaseModal from './RecoveryCaseModal';
import ActivateDefaultModal from './ActivateDefaultModal';
import { useCan, ReadOnlyBadge } from './Shell';

const STATUS = { PENDING: ['warn', 'Pending'], ACTIVE: ['ok', 'Aktif'], SUSPENDED: ['bad', 'Ditangguhkan'], EXPIRED: ['gray', 'Berakhir'], REVOKED: ['bad', 'Dicabut'] };
// tanggal hari ini menurut WIB (bukan UTC) agar sama dengan aturan login
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });

/* Kesiapan login PPDS: semua syarat yang diperiksa server saat login, dalam satu daftar */
export function readiness(t) {
  const d = t.today || today();
  const act = (t.rotations || []).filter(r => r.status === 'ACTIVE');
  const cur = act.find(r => r.berlaku);
  const next = act.filter(r => String(r.start_date).slice(0, 10) > d).sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)))[0];
  const tempExpired = t.must_change && t.temp_password_expires && new Date(t.temp_password_expires) < new Date();
  const checks = [
    { ok: t.active !== false, short: 'Akun nonaktif', label: 'Akun pengguna aktif', fail: 'Akun pengguna dinonaktifkan — aktifkan di Master User.' },
    { ok: !!t.activated, short: 'Password belum diaktivasi', label: 'Password sudah diaktivasi', fail: 'Password belum diaktivasi — gunakan "Aktivasi (password default)" atau tautan/kode.', fix: 'activate' },
    { ok: !tempExpired, short: 'Password default kedaluwarsa', label: 'Password default masih berlaku', fail: 'Password default sudah kedaluwarsa — reset ke password default lagi.', fix: 'activate' },
    { ok: t.status === 'ACTIVE', short: `Status ${STATUS[t.status]?.[1] || t.status}`, label: 'Status peserta Aktif', fail: `Status peserta ${STATUS[t.status]?.[1] || t.status} — ubah ke Aktif di bawah.` },
    { ok: !!cur, short: next ? `Rotasi mulai ${fmtDate(next.start_date)}` : 'Tidak ada rotasi berlaku', label: 'Rotasi berlaku hari ini', fail: next ? `Rotasi baru mulai ${fmtDate(next.start_date)} — login bisa sejak tanggal itu (atau majukan tanggal mulai).` : 'Tidak ada rotasi yang berlaku hari ini — tambahkan rotasi.' },
    { ok: !t.locked_until, short: 'Diblokir sementara', label: 'Tidak sedang diblokir', fail: `Login diblokir sementara (salah password berulang) s/d ${fmtTime(t.locked_until)}.`, fix: 'unlock' },
  ];
  return { checks, ready: checks.every(c => c.ok), first: checks.find(c => !c.ok) };
}

/* Clinical Education Access Management (blueprint PPDS bab VII):
   registrasi peserta, institusi, rotasi & unit, supervisor, aktivasi/penonaktifan. */
export default function PpdsView() {
  const toast = useToast();
  const { write: canWrite } = useCan('master.iam.ppds');
  const [data, setData] = useState(null);
  const [adding, setAdding] = useState(false);
  const [detail, setDetail] = useState(null);
  const [recovering, setRecovering] = useState(null);
  const [activating, setActivating] = useState(null);

  const load = useCallback(() => api('/api/ppds').then(d => { setData(d); setDetail(x => x && d.trainees.find(t => t.id === x.id)); })
    .catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);

  if (!data) return <p className="muted">Memuat…</p>;
  const active = data.trainees.filter(t => t.status === 'ACTIVE' && t.rotations?.some(r => r.berlaku)).length;

  return (
    <>
      <div className="top">
        <div><h2 style={{ margin: 0 }}>Akses PPDS</h2><div className="muted small">Akun individual peserta PPDS — akses berbatas waktu sesuai rotasi dan supervisor.</div></div>
        <div className="row"><ReadOnlyBadge code="master.iam.ppds" />{canWrite && <button className="btn primary" onClick={() => setAdding(true)}><Plus size={16} /> Registrasi Peserta</button>}</div>
      </div>
      <div className="grid stats" style={{ marginBottom: 14 }}>
        {[['Peserta terdaftar', data.trainees.length], ['Aktif & dalam rotasi', active], ['Menunggu aktivasi', data.trainees.filter(t => t.status === 'PENDING').length], ['Institusi', data.institutions.length]].map(([l, v]) => (
          <div key={l} className="card stat-box"><span className="muted small">{l}</span><b>{v}</b></div>
        ))}
      </div>
      <div className="card tbl-wrap cards">
        <table>
          <thead><tr><th>Peserta</th><th>Program</th><th>Rotasi berlaku</th><th>Status</th><th>Login</th><th></th></tr></thead>
          <tbody>
            {data.trainees.length === 0 && <tr><td colSpan={6} className="muted">Belum ada peserta.</td></tr>}
            {data.trainees.map(t => {
              const cur = t.rotations?.find(r => r.berlaku);
              const [k, l] = STATUS[t.status] || ['gray', t.status];
              return (
                <tr key={t.id}>
                  <td className="main-cell"><b>{t.nama}</b> <span className="muted small">{t.username} · {t.institusi}</span></td>
                  <td data-label="Program">{t.program}{t.tingkat ? ` · ${t.tingkat}` : ''}</td>
                  <td data-label="Rotasi" className="small wrap">{cur ? `${cur.unit} · s/d ${fmtDate(cur.end_date)} · ${cur.supervisor}` : (() => { const nx = (t.rotations || []).filter(r => r.status === 'ACTIVE' && String(r.start_date).slice(0, 10) > today()).sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)))[0];
                    return nx ? <><Badge kind="warn">Akan datang</Badge> {nx.unit} · mulai {fmtDate(nx.start_date)}</> : <Badge kind="gray">Tidak ada</Badge>; })()}</td>
                  <td data-label="Status"><Badge kind={k}>{l}</Badge></td>
                  <td data-label="Login">{(() => { const r = readiness(t); return r.ready ? <Badge kind="ok">Siap login</Badge> : <span className="pp-why"><Badge kind="bad">Tidak bisa login</Badge><small>{r.first.short}</small></span>; })()}</td>
                  <td className="actions"><button className="btn sm" onClick={() => setDetail(t)}>{canWrite ? 'Kelola' : 'Detail'}</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {adding && <RegisterModal data={data} onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(); }} />}
      {detail && <DetailModal t={detail} data={data} canWrite={canWrite} onClose={() => setDetail(null)} onChanged={load}
        onRecover={() => setRecovering({ ...detail, activated: detail.activated })} onActivate={() => setActivating(detail)} />}
      {activating && <ActivateDefaultModal user={{ ...activating, active: true }} onClose={() => setActivating(null)} onDone={load} />}
      {recovering && <RecoveryCaseModal user={recovering} onClose={() => setRecovering(null)} onDone={load} />}
    </>
  );
}

function RegisterModal({ data, onClose, onDone }) {
  const toast = useToast();
  const [f, setF] = useState({ username: '', nama: '', nip: '', email: '', phone: '', institution_id: data.institutions[0]?.id || '', program: '', tingkat: '', contact_verified: false });
  const set = k => e => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  async function save() {
    try { await api('/api/ppds', 'POST', f); toast('Peserta terdaftar', 'Tambahkan rotasi lalu aktifkan peserta.'); onDone(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  return (
    <Modal title="Registrasi Peserta PPDS" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <Notice type="info" title="Akun individual" message="Setiap PPDS wajib memiliki akun sendiri. Data peserta harus sesuai daftar resmi dari institusi pendidikan." />
      <div className="form-grid">
        <div><label htmlFor="p-u">Username</label><input id="p-u" value={f.username} onChange={set('username')} autoComplete="off" /></div>
        <div><label htmlFor="p-n">Nama lengkap</label><input id="p-n" value={f.nama} onChange={set('nama')} /></div>
        <div><label htmlFor="p-i">Institusi pendidikan</label>
          <select id="p-i" value={f.institution_id} onChange={set('institution_id')}>{data.institutions.map(i => <option key={i.id} value={i.id}>{i.nama}</option>)}</select></div>
        <div><label htmlFor="p-nim">No. identitas peserta / NIM</label><input id="p-nim" value={f.nip} onChange={set('nip')} /></div>
        <div><label htmlFor="p-pr">Program / spesialisasi</label><input id="p-pr" value={f.program} onChange={set('program')} placeholder="mis. Ilmu Penyakit Dalam" /></div>
        <div><label htmlFor="p-t">Tingkat / semester</label><input id="p-t" value={f.tingkat} onChange={set('tingkat')} /></div>
        <div><label htmlFor="p-e">Email</label><input id="p-e" type="email" value={f.email} onChange={set('email')} /></div>
        <div><label htmlFor="p-h">No. HP</label><input id="p-h" type="tel" value={f.phone} onChange={set('phone')} /></div>
      </div>
      <label className="row" style={{ fontWeight: 400, marginTop: 14 }}>
        <input type="checkbox" checked={f.contact_verified} onChange={set('contact_verified')} /> Kontak sudah dicocokkan dengan data resmi institusi/koordinator
      </label>
    </Modal>
  );
}

function DetailModal({ t, data, canWrite, onClose, onChanged, onRecover, onActivate }) {
  const toast = useToast();
  const [rot, setRot] = useState({ unit_id: data.units[0]?.id || '', supervisor_user_id: data.supervisors[0]?.id || '', start_date: today(), end_date: '' });
  const [status, setStatus] = useState({ status: t.status, status_note: '' });
  const [ending, setEnding] = useState(null);

  // Berhasil simpan → daftar dimuat ulang dan form otomatis tertutup; gagal → form tetap terbuka agar bisa diperbaiki
  const call = async (fn, msg) => { try { await fn(); toast(msg); onChanged(); onClose(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const addRotation = () => call(() => api(`/api/ppds/${t.id}/rotations`, 'POST', rot), 'Rotasi ditambahkan');
  const saveStatus = () => call(async () => { const r = await api(`/api/ppds/${t.id}`, 'PUT', status); if (r.warn) toast('Perhatian', r.warn, 'warn'); }, 'Status diperbarui');

  return (
    <Modal title={t.nama} onClose={onClose} footer={canWrite
      ? <><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={status.status === t.status} onClick={saveStatus}>Simpan status</button></>
      : <button className="btn" onClick={onClose}>Tutup</button>}>
      <dl className="kv">
        <dt>Username</dt><dd>{t.username}</dd><dt>Institusi</dt><dd>{t.institusi}</dd>
        <dt>Program</dt><dd>{t.program}{t.tingkat ? ` · ${t.tingkat}` : ''}</dd>
        <dt>Akun</dt><dd>{t.activated ? `Teraktivasi · login terakhir ${fmtTime(t.last_login)}` : 'Belum aktivasi'}</dd>
      </dl>
      <Readiness t={t} canWrite={canWrite} onActivate={onActivate} onChanged={onChanged} />
      {canWrite && <div className="row" style={{ marginTop: 10 }}><button className="btn sm primary" onClick={onActivate}>{t.activated ? 'Reset ke password default' : 'Aktivasi (password default)'}</button><button className="btn sm" onClick={onRecover}>{t.activated ? 'Pemulihan via tautan/kode' : 'Aktivasi via tautan/kode'}</button></div>}

      <h3 style={{ marginTop: 18 }} className="row"><GraduationCap size={18} /> Rotasi & supervisor</h3>
      {!(t.rotations || []).length && <p className="muted small">Belum ada rotasi.</p>}
      {(t.rotations || []).map(r => (
        <div key={r.id} className="row between" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
          <div className="small"><b>{r.unit}</b> · {fmtDate(r.start_date)} – {fmtDate(r.end_date)} · {r.supervisor}<br />
            {r.berlaku ? <Badge kind="ok">Berlaku</Badge> : <Badge kind="gray">{r.status === 'ACTIVE' ? (String(r.start_date).slice(0, 10) > today() ? 'Akan datang' : 'Lewat') : r.status}</Badge>}</div>
          {canWrite && r.status === 'ACTIVE' && <button className="btn sm" onClick={() => setEnding(r)}>Akhiri</button>}
        </div>
      ))}
      {canWrite && <>
      <div className="form-grid" style={{ marginTop: 8 }}>
        <div><label htmlFor="r-u">Unit</label><select id="r-u" value={rot.unit_id} onChange={e => setRot({ ...rot, unit_id: e.target.value })}>{data.units.map(u => <option key={u.id} value={u.id}>{u.nama}</option>)}</select></div>
        <div><label htmlFor="r-s">Supervisor (dokter)</label><select id="r-s" value={rot.supervisor_user_id} onChange={e => setRot({ ...rot, supervisor_user_id: e.target.value })}>
          {data.supervisors.length ? data.supervisors.map(s => <option key={s.id} value={s.id}>{s.nama}</option>) : <option value="">Belum ada akun dokter</option>}</select></div>
        <div><label htmlFor="r-a">Mulai</label><input id="r-a" type="date" value={rot.start_date} onChange={e => setRot({ ...rot, start_date: e.target.value })} /></div>
        <div><label htmlFor="r-b">Selesai</label><input id="r-b" type="date" value={rot.end_date} min={rot.start_date} onChange={e => setRot({ ...rot, end_date: e.target.value })} /></div>
      </div>
      <button className="btn" style={{ marginTop: 10 }} disabled={!rot.end_date || !rot.supervisor_user_id} onClick={addRotation}><Plus size={15} /> Tambah rotasi</button>

      <h3 style={{ marginTop: 18 }}>Status akses</h3>
      <div className="form-grid">
        <div><label htmlFor="s-s">Status</label><select id="s-s" value={status.status} onChange={e => setStatus({ ...status, status: e.target.value })}>
          {Object.entries(STATUS).map(([k, [, l]]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label htmlFor="s-n">Alasan perubahan</label><input id="s-n" value={status.status_note} onChange={e => setStatus({ ...status, status_note: e.target.value })} placeholder="Wajib bila menonaktifkan" /></div>
      </div>
      </>}
      <p className="muted small">Login PPDS hanya diizinkan bila status Aktif dan ada rotasi yang berlaku hari ini. Menangguhkan/mencabut langsung mengakhiri sesi.</p>

      {ending && <EndRotation r={ending} onClose={() => setEnding(null)} onDone={() => { setEnding(null); onChanged(); onClose(); }} />}
    </Modal>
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
      <label htmlFor="en">Alasan</label>
      <input id="en" value={note} onChange={e => setNote(e.target.value)} placeholder="mis. Rotasi selesai lebih awal" autoFocus />
    </Modal>
  );
}

function Readiness({ t, canWrite, onActivate, onChanged }) {
  const toast = useToast();
  const { checks, ready } = readiness(t);
  const unlock = async () => { try { await api(`/api/ppds/${t.id}`, 'POST', { action: 'unlock' }); toast('Blokir login dibuka'); onChanged(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  return (
    <section className={`pp-ready ${ready ? 'ok' : 'bad'}`} aria-label="Kesiapan login">
      <header><LogIn size={16} aria-hidden="true" /><b>{ready ? 'Siap login' : 'Belum bisa login'}</b><small>{checks.filter(c => c.ok).length}/{checks.length} syarat terpenuhi</small></header>
      <ul>{checks.map(c => <li key={c.label} className={c.ok ? 'ok' : 'bad'}>{c.ok ? <CheckCircle2 size={15} aria-hidden="true" /> : <XCircle size={15} aria-hidden="true" />}
        <span><b>{c.label}</b>{!c.ok && <small>{c.fail}</small>}</span>
        {!c.ok && canWrite && c.fix === 'unlock' && <button type="button" className="btn sm" onClick={unlock}><Unlock size={14} aria-hidden="true" /> Buka blokir</button>}
        {!c.ok && canWrite && c.fix === 'activate' && <button type="button" className="btn sm primary" onClick={onActivate}>{t.activated ? 'Reset password' : 'Aktivasi'}</button>}</li>)}</ul>
    </section>
  );
}
