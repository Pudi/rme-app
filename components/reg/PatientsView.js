'use client';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Eye, GitMerge, Pencil, Printer } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Badge, Modal, useToast } from '../ui';
import { useCan, ReadOnlyBadge } from '../Shell';
import { PatientCard, PatientForm, PatientSearch, VERIF, fmtDob, openPrint } from './common';
import { rm7 } from '@/lib/mrn';

const CHANNEL = { admission_desk: 'Loket', igd_desk: 'IGD', kiosk: 'Mandiri', web: 'Web', mobile: 'Mobile', integration: 'Integrasi' };
const ENC_ST = { planned: 'Direncanakan', arrived: 'Hadir', 'in-progress': 'Dilayani', finished: 'Selesai', cancelled: 'Batal' };

/* Data Pasien (MPI lokal): cari, detail, identifier, riwayat, ubah, rekonsiliasi & merge terkontrol */
export default function PatientsView({ embedded = false }) {
  const params = useSearchParams();
  const { write } = useCan('master.mdi.mpi');
  const { write: canMerge } = useCan('master.mdi.mpi.merge');
  const [result, setResult] = useState(null);
  const [open, setOpen] = useState(null);
  const [merge, setMerge] = useState(params.get('merge') ? {} : null);

  return (
    <div className="rg">
      {!embedded && <div className="rg-head"><div><h2>MPI — Identitas Pasien</h2><p className="muted">Satu identitas pasien lokal untuk seluruh kanal. Pencarian nama hanya menghasilkan kandidat — tidak ada penggabungan otomatis.</p></div>
        <div className="row"><ReadOnlyBadge code="master.mdi.mpi" />{canMerge && <a className="btn" href="/master/mpi?tab=rekonsiliasi"><GitMerge size={16} /> Rekonsiliasi & Merge</a>}</div></div>}
      <section className="rg-card"><PatientSearch autoFocus onResult={setResult} /></section>
      {result && <section className="rg-card">
        <h3>{result.mode === 'exact' ? 'Hasil pencarian identitas' : 'Kandidat'} <span className="muted small">({result.candidates.length})</span></h3>
        {result.hint && <p className="muted">{result.hint}</p>}
        {result.candidates.map(p => <PatientCard key={p.patient_id} p={p} actions={<button className="btn primary" onClick={() => setOpen(p.patient_id)}>Detail</button>} />)}
        {!result.candidates.length && !result.hint && <p className="muted">Tidak ditemukan.</p>}
      </section>}
      {open && <PatientDetail id={open} canWrite={write} onClose={() => setOpen(null)} onMerge={canMerge ? p => { setOpen(null); setMerge({ merged: p }); } : null} />}
      {merge && <MergeDialog init={merge} onClose={() => setMerge(null)} />}
    </div>
  );
}

/* Rekonsiliasi & Merge: daftar identitas sementara (IGD) yang belum direkonsiliasi + merge terkontrol */
export function ReconcileView({ embedded = false }) {
  const { write } = useCan('master.mdi.mpi.merge');
  const [temps, setTemps] = useState(null);
  const [merge, setMerge] = useState(null);
  const [open, setOpen] = useState(null);
  const load = () => api('/api/reg/patients?status=temporary').then(r => setTemps(r.candidates)).catch(() => setTemps([]));
  useEffect(() => { load(); }, []);
  return (
    <div className="rg">
      <div className={`rg-head${embedded ? ' rg-head-min' : ''}`}>{embedded ? <p className="muted small" style={{ margin: 0 }}>Wajib alasan, pratinjau dampak, dan tercatat di audit; histori tidak dihapus.</p>
        : <div><h2>Rekonsiliasi & Merge Pasien</h2><p className="muted">Gabungkan identitas sementara IGD ke rekam medis definitif, atau rekam medis ganda. Wajib alasan, pratinjau dampak, dan tercatat di audit; histori tidak dihapus.</p></div>}
        <div className="row">{!embedded && <ReadOnlyBadge code="master.mdi.mpi.merge" />}{write && <button className="btn primary" onClick={() => setMerge({})}><GitMerge size={16} /> Merge rekam medis</button>}</div></div>
      <section className="rg-card">
        <h3>Identitas sementara belum direkonsiliasi <span className="muted small">({temps?.length ?? '…'})</span></h3>
        {temps?.map(p => <PatientCard key={p.patient_id} p={p} compact actions={<div className="row" style={{ flexWrap: 'nowrap' }}>
          <button className="btn sm" onClick={() => setOpen(p.patient_id)}>Detail</button>
          {write && <button className="btn sm primary" onClick={() => setMerge({ merged: p })}><GitMerge size={14} /> Rekonsiliasi</button>}</div>} />)}
        {temps && !temps.length && <p className="muted">Tidak ada identitas sementara yang menunggu rekonsiliasi.</p>}
      </section>
      {open && <PatientDetail id={open} canWrite={false} onClose={() => setOpen(null)} onMerge={write ? p => { setOpen(null); setMerge({ merged: p }); } : null} />}
      {merge && <MergeDialog init={merge} onClose={() => { setMerge(null); load(); }} />}
    </div>
  );
}

function PatientDetail({ id, canWrite, onClose, onMerge }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [edit, setEdit] = useState(null);
  const [errors, setErrors] = useState({});
  const [revealed, setRevealed] = useState({});
  const load = () => api(`/api/reg/patients/${id}`).then(setD).catch(e => { toast('Gagal', e.message, 'danger'); onClose(); });
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function reveal(type) {
    const purpose = prompt(`Keperluan menampilkan ${type} (dicatat di audit):`);
    if (!purpose) return;
    try { const r = await api(`/api/reg/patients/${id}/reveal`, 'POST', { type, purpose }); setRevealed(x => ({ ...x, [type]: r.value })); }
    catch (e) { toast('Tidak dapat menampilkan', e.message, 'danger'); }
  }
  async function save(extra = {}) {
    try {
      const body = Object.fromEntries(Object.entries({ ...edit, ...extra }).filter(([k, v]) => !(['nik', 'bpjs', 'phone'].includes(k) && !v)));
      await api(`/api/reg/patients/${id}`, 'PUT', body); toast('Data pasien diperbarui'); setEdit(null); setErrors({}); load();
    } catch (e) {
      if (e.code === 'NIK_MISMATCH' && confirm(`${e.message}\n\nLanjutkan karena data KTP memang demikian?`)) return save({ confirm_mismatch: true });
      setErrors(e.data?.fields || {}); toast('Gagal', e.message, 'danger');
    }
  }
  if (!d) return <Modal title="Data pasien" onClose={onClose}><p className="muted">Memuat…</p></Modal>;
  return (
    <Modal title={`${d.full_name}`} onClose={onClose} footer={<>
      {onMerge && d.patient_status !== 'merged' && <button className="btn" onClick={() => onMerge(d)}><GitMerge size={16} /> Gabungkan…</button>}
      {canWrite && !edit && d.patient_status !== 'merged' && <button className="btn" onClick={() => setEdit({ full_name: d.full_name, birth_date: d.birth_date, gender_code: d.gender_code, birth_place: d.birth_place || '', mother_name: d.mother_name || '', address: d.address || '', city: d.city || '', nik: '', bpjs: '', phone: '', identity_verified: false })}><Pencil size={16} /> Ubah</button>}
      <button className="btn" onClick={onClose}>Tutup</button></>}>
      {edit ? <>
        <PatientForm value={edit} onChange={setEdit} errors={errors} editing />
        <p className="muted small">NIK/BPJS/HP hanya diganti bila diisi. Nomor IHS tidak dapat diubah manual.</p>
        <label className="rg-check"><input type="checkbox" checked={edit.identity_verified} onChange={e => setEdit({ ...edit, identity_verified: e.target.checked })} /> Identitas diverifikasi dengan dokumen asli</label>
        <div className="row end"><button className="btn" onClick={() => setEdit(null)}>Batal</button><button className="btn primary" onClick={() => save()}>Simpan</button></div>
      </> : <PatientCard p={d} />}
      <h4>Identifier</h4>
      <ul className="concept-list">{d.identifiers.map((i, k) => (
        <li key={k} className="row between" style={{ flexWrap: 'nowrap' }}>
          <span><b>{i.identifier_type}</b> <span className="mono">{revealed[i.identifier_type] && i.is_active ? revealed[i.identifier_type] : i.display_masked}</span>
            {' '}<Badge kind={i.verification_status === 'verified' ? 'ok' : 'gray'}>{i.verification_status}</Badge> <span className="muted small">{i.source_system}{!i.is_active && ' · tidak aktif'}</span></span>
          {i.is_active && ['NIK', 'BPJS'].includes(i.identifier_type) && canWrite && !revealed[i.identifier_type] && <button className="btn sm" onClick={() => reveal(i.identifier_type)}><Eye size={14} /> Tampilkan</button>}
        </li>))}</ul>
      <h4>Riwayat kunjungan ({d.history.length})</h4>
      <ul className="concept-list">{d.history.map(h => (
        <li key={h.registration_id} className="row between" style={{ flexWrap: 'nowrap' }}>
          <span>{fmtDob(h.service_date)} · <b>{h.clinic_name}</b> · {CHANNEL[h.registration_channel]} · <span className="mono small">{h.encounter_number}</span>
            {' '}<Badge kind={h.registration_status === 'cancelled' ? 'gray' : 'ok'}>{h.registration_status === 'cancelled' ? 'batal' : ENC_ST[h.encounter_status] || h.encounter_status}</Badge>{h.from_merged && <Badge kind="warn">dari data tergabung</Badge>}</span>
          <button className="btn sm" onClick={() => openPrint(h.visit_type === 'emergency' ? 'gelang' : 'bukti', h.registration_id)} aria-label="Cetak"><Printer size={14} /></button>
        </li>))}
        {!d.history.length && <li className="muted small">Belum ada kunjungan.</li>}</ul>
      {d.merges.length > 0 && <><h4>Riwayat penggabungan</h4>
        <ul className="concept-list">{d.merges.map(m => <li key={m.merge_id} className="small">{fmtTime(m.merged_at)} · {m.merged_name} → <b>{m.survivor_name}</b> ({rm7(m.survivor_mrn)}) · {m.reason_code} · oleh {m.approved_by_nama}<div className="muted">{m.reason_text}</div></li>)}</ul></>}
    </Modal>
  );
}

const REASONS = [['TEMP_RESOLVED', 'Identitas sementara IGD telah diketahui'], ['DUPLICATE', 'Rekam medis ganda (pasien sama)'], ['DATA_ENTRY', 'Kesalahan input data']];

/* Merge terkontrol: pilih survivor & data yang digabung → pratinjau dampak → alasan → eksekusi (diaudit) */
function MergeDialog({ init, onClose }) {
  const toast = useToast();
  const [merged, setMerged] = useState(init.merged || null);
  const [survivor, setSurvivor] = useState(null);
  const [rs, setRs] = useState({});
  const [pv, setPv] = useState(null);
  const [reason, setReason] = useState({ reason_code: init.merged?.patient_status === 'temporary' ? 'TEMP_RESOLVED' : 'DUPLICATE', reason_text: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (merged) setReason(r => ({ ...r, reason_code: merged.patient_status === 'temporary' ? 'TEMP_RESOLVED' : r.reason_code === 'TEMP_RESOLVED' ? 'DUPLICATE' : r.reason_code })); }, [merged]);
  useEffect(() => {
    setPv(null);
    if (survivor && merged) api(`/api/reg/merge?survivor=${survivor.patient_id}&merged=${merged.patient_id}`).then(setPv).catch(e => setPv({ error: e.message }));
  }, [survivor, merged]);
  async function run() {
    if (!confirm(`Gabungkan "${merged.full_name}" ke "${survivor.full_name}" (${rm7(survivor.mrn)})? Tindakan ini diaudit.`)) return;
    setBusy(true);
    try { await api('/api/reg/merge', 'POST', { survivor_id: survivor.patient_id, merged_id: merged.patient_id, ...reason }); toast('Data pasien digabung', `${merged.full_name} → ${rm7(survivor.mrn)}`); onClose(); }
    catch (e) { toast('Gagal menggabungkan', e.message, 'danger'); }
    setBusy(false);
  }
  const Pick = ({ label, value, set, k }) => (
    <div className="rg-merge-col">
      <h4>{label}</h4>
      {value ? <PatientCard p={value} compact actions={<button className="btn sm" onClick={() => set(null)}>Ganti</button>} /> : <>
        <PatientSearch onResult={r => setRs(x => ({ ...x, [k]: r }))} />
        {rs[k]?.candidates.map(p => <PatientCard key={p.patient_id} p={p} compact actions={<button className="btn sm primary" onClick={() => set(p)}>Pilih</button>} />)}
      </>}
    </div>);
  return (
    <Modal title="Rekonsiliasi & Merge Pasien" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button>
      <button className="btn danger" disabled={busy || !pv || pv.error || pv.conflicts?.length || reason.reason_text.trim().length < 10} onClick={run}><GitMerge size={16} /> Gabungkan</button></>}>
      <div className="rg-merge">
        {Pick({ label: 'Data yang digabung (mis. identitas sementara)', value: merged, set: setMerged, k: 'm' })}
        {Pick({ label: 'Survivor (rekam medis yang dipertahankan)', value: survivor, set: setSurvivor, k: 's' })}
      </div>
      {pv?.error && <p className="field-err">{pv.error}</p>}
      {pv && !pv.error && <div className="rg-note">
        <div><b>Pratinjau dampak:</b> {pv.impact.registrations} registrasi dan {pv.impact.encounters} kunjungan tetap tercatat dan akan tampil di riwayat {rm7(pv.survivor.mrn)}.
          {pv.impact.identifiers > 0 && ` ${pv.impact.identifiers} identifier (NIK/IHS/BPJS) dipindahkan bila survivor belum memilikinya.`} Data yang digabung berstatus “merged” (tidak dihapus).
          {pv.conflicts.length > 0 && <p className="field-err">Konflik identitas: {pv.conflicts.join(', ')} berbeda — tidak dapat digabung.</p>}</div></div>}
      <div className="rg-form">
        <div className="rg-field"><label htmlFor="mg-c">Alasan</label><select id="mg-c" value={reason.reason_code} onChange={e => setReason({ ...reason, reason_code: e.target.value })}>{REASONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div className="rg-field wide"><label htmlFor="mg-t">Uraian & dasar verifikasi <i className="req">*</i></label><input id="mg-t" value={reason.reason_text} onChange={e => setReason({ ...reason, reason_text: e.target.value })} placeholder="mis. dikonfirmasi keluarga dengan KTP asli pukul 10.15" /></div>
      </div>
      <p className="muted small">Status verifikasi survivor: {VERIF[pv?.survivor?.verification_status]?.[1] || '-'}</p>
    </Modal>
  );
}
