'use client';
import { useCallback, useEffect, useState } from 'react';
import { Bell, Camera, CheckCircle2, Pencil, Printer, RotateCcw, UserPlus, XCircle } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { parseNik } from '@/lib/nik';
import { Badge, Modal, useToast } from '../ui';
import { useCan, ReadOnlyBadge } from '../Shell';
import KtpScanner from './KtpScanner';
import { ConflictDialog, DeviceNotice, IdentifyMethods, PatientCard, PatientForm, PatientSearch, SS_KIND, SS_LABEL, Steps, openPrint, useRegMaster } from './common';

const CODE = 'svc.pendaftaran.loket';
const STEPS = ['Identifikasi Pasien', 'Data Pasien', 'Kunjungan', 'Selesai'];
const EMPTY_VISIT = { visit_type: 'outpatient', clinic_code: '', payer_code: 'UMUM', referral_number: '', service_date: '', notes: '', identity_verified: false };

/* Loket Admisi (petugas): identifikasi → data pasien → kunjungan → simpan & cetak bukti */
export default function LoketView() {
  const toast = useToast();
  const master = useRegMaster();
  const { write } = useCan(CODE);
  const [method, setMethod] = useState('search');
  const [scan, setScan] = useState(false);
  const [viaKtp, setViaKtp] = useState(false);
  const [result, setResult] = useState(null);
  const [patient, setPatient] = useState(null);     // pasien lama terpilih
  const [newP, setNewP] = useState(null);           // data pasien baru (form)
  const [editing, setEditing] = useState(null);
  const [errors, setErrors] = useState({});
  const [visit, setVisit] = useState(EMPTY_VISIT);
  const [conflict, setConflict] = useState(null);
  const [flags, setFlags] = useState({});
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(null);
  const [tick, setTick] = useState(0);

  useEffect(() => { if (master && !visit.service_date) setVisit(v => ({ ...v, service_date: master.today })); }, [master, visit.service_date]);
  const step = done ? 3 : (patient || newP) ? (visit.clinic_code ? 2 : 1) : 0;

  function reset() { setViaKtp(false); setResult(null); setPatient(null); setNewP(null); setEditing(null); setErrors({}); setVisit({ ...EMPTY_VISIT, service_date: master?.today || '' }); setFlags({}); setDone(null); setConflict(null); }
  function choose(p) { setPatient(p); setNewP(null); setConflict(null); setFlags({}); setVisit(v => ({ ...v, identity_verified: p.verification_status === 'verified' })); }
  // Hasil OCR KTP: cari NIK di MPI lokal; ada → pilih pasien lama, tidak ada → form pasien baru terisi
  async function onKtp(f) {
    setScan(false); setViaKtp(true);
    try {
      const r = await api(`/api/reg/patients?q=${f.nik}`);
      if (r.candidates.length) { setResult({ ...r, q: f.nik }); toast('NIK ditemukan di MPI', 'Pasien lama — periksa lalu pilih.'); return; }
    } catch { /* lanjut sebagai pasien baru */ }
    setResult(null); setPatient(null); setErrors({});
    setNewP({ nik: f.nik, full_name: f.full_name, birth_date: f.birth_date, gender_code: f.gender_code, birth_place: f.birth_place, address: f.address, city: f.city });
    toast('Data KTP terbaca', 'NIK belum terdaftar — lengkapi data pasien baru.');
  }
  function startNew(seed = '') {
    const n = parseNik(seed);
    setPatient(null); setErrors({});
    setNewP({ nik: n.nik.length === 16 ? n.nik : '', full_name: n.nik.length === 16 || /\d/.test(seed) ? '' : seed.toUpperCase(), birth_date: n.valid ? n.birthDate : '', gender_code: n.valid ? n.gender : '' });
  }

  async function save(extra = {}) {
    const f = { ...flags, ...extra };
    setFlags(f); setSaving(true); setErrors({});
    try {
      const body = { channel: 'admission_desk', ...visit, identity_method: viaKtp ? 'ktp_scan' : patient ? (result?.type === 'MRN' ? 'mrn' : result?.type === 'NIK' ? 'nik' : 'manual') : (newP?.nik ? 'nik' : 'manual'), ...f,
        ...(patient ? { patient_id: patient.patient_id } : { patient: newP }) };
      const r = await api('/api/reg/register', 'POST', body);
      setConflict(null); setDone(r); setTick(t => t + 1);
      toast('Pendaftaran tersimpan', `${r.registration_number} · Antrean ${r.queue_number || '-'}`);
    } catch (e) {
      if (e.status === 409) setConflict({ code: e.code, message: e.message, data: e.data });
      else { if (e.data?.fields) setErrors(e.data.fields); toast('Belum bisa disimpan', e.message, 'danger'); }
    }
    setSaving(false);
  }
  async function saveEdit() {
    try { const r = await api(`/api/reg/patients/${patient.patient_id}`, 'PUT', editing); setPatient(r.patient); setEditing(null); toast('Data pasien diperbarui'); }
    catch (e) { if (e.data?.fields) setErrors(e.data.fields); toast('Gagal memperbarui', e.message, 'danger'); }
  }

  if (!master) return <p className="muted">Memuat…</p>;
  const payer = master.payers.find(p => p.code === visit.payer_code);
  const outpatientClinics = master.clinics.filter(c => c.service_type === 'outpatient');
  return (
    <div className="rg rg-loket">
      <div className="rg-head">
        <div><h2>Pendaftaran Pasien</h2><p className="muted">Loket Admisi · identifikasi, verifikasi, dan registrasi kunjungan.</p></div>
        <div className="row"><ReadOnlyBadge code={CODE} />{(patient || newP || done) && <button className="btn" onClick={reset}><RotateCcw size={16} /> Pendaftaran baru</button>}</div>
      </div>
      <Steps steps={STEPS} current={step} />

      {done ? <Done r={done} onNew={reset} /> : <>
        <section className="rg-card">
          <IdentifyMethods value={method} onChange={setMethod} devices={master.devices} />
          {method === 'bio' && <DeviceNotice kind="bio" />}
          {method === 'ktp' && !patient && !newP && <div className="rg-scanbox">
            <p>Arahkan kamera ke e-KTP. Teks dibaca di perangkat ini (OCR), lalu NIK dicari di data pasien. Hasil OCR wajib dicocokkan dengan KTP asli.</p>
            <button className="btn rg-go" onClick={() => setScan(true)}><Camera size={18} /> Buka Kamera & Scan KTP</button></div>}
          {scan && <KtpScanner onClose={() => setScan(false)} onResult={onKtp} />}
          {!patient && !newP && <>
            <PatientSearch autoFocus onResult={(r, qv) => { setResult({ ...r, q: qv }); }} />
            {result && <div className="rg-results">
              <h3>Hasil Pencarian {result.mode === 'candidates' && <span className="muted small">— kandidat berdasarkan nama, konfirmasi identitas sebelum memilih</span>}</h3>
              {result.hint && <p className="muted">{result.hint}</p>}
              {result.candidates.map(p => <PatientCard key={p.patient_id} p={p} actions={<button className="btn primary" onClick={() => choose(p)}>Pilih</button>} />)}
              {!result.candidates.length && !result.hint && <p className="muted">Tidak ditemukan pada MPI lokal.</p>}
              {write && <button className="btn" onClick={() => startNew(result.q)}><UserPlus size={16} /> Daftarkan sebagai pasien baru</button>}
            </div>}
            {!result && write && <button className="btn-ghost rg-link" onClick={() => startNew('')}><UserPlus size={16} /> Pasien baru (belum pernah berobat)</button>}
          </>}
        </section>

        {patient && (
          <section className="rg-card">
            <div className="row between"><h3>Data Pasien</h3>
              <div className="row">{write && !editing && <button className="btn sm" onClick={() => setEditing({ full_name: patient.full_name, birth_date: patient.birth_date, gender_code: patient.gender_code, address: patient.address || '', city: patient.city || '' })}><Pencil size={14} /> Ubah data</button>}
                <button className="btn sm" onClick={() => { setPatient(null); }}>Ganti pasien</button></div></div>
            {editing ? <>
              <PatientForm value={editing} onChange={setEditing} errors={errors} editing />
              <p className="muted small">NIK/No. BPJS/No. HP hanya dikirim bila diisi. Nomor IHS tidak dapat diubah manual (diperoleh dari MPI SATUSEHAT).</p>
              <div className="row end"><button className="btn" onClick={() => setEditing(null)}>Batal</button><button className="btn primary" onClick={saveEdit}>Simpan data pasien</button></div>
            </> : <PatientCard p={patient} />}
          </section>)}
        {newP && (
          <section className="rg-card">
            <div className="row between"><h3>Pasien Baru</h3><button className="btn sm" onClick={() => setNewP(null)}>Batal</button></div>
            <PatientForm value={newP} onChange={setNewP} errors={errors} />
            <p className="muted small">No. RM dibuat otomatis saat disimpan. Nomor IHS dicari ke MPI SATUSEHAT di latar belakang — pendaftaran tidak menunggu.</p>
          </section>)}

        {(patient || newP) && (
          <section className="rg-card">
            <h3>Kunjungan</h3>
            <div className="rg-form">
              <div className="rg-field"><label htmlFor="v-jenis">Jenis kunjungan</label>
                <select id="v-jenis" value={visit.visit_type} onChange={e => setVisit({ ...visit, visit_type: e.target.value })}><option value="outpatient">Rawat Jalan</option><option value="control">Kontrol</option></select></div>
              <div className="rg-field"><label htmlFor="v-poli">Poliklinik <i className="req">*</i></label>
                <select id="v-poli" value={visit.clinic_code} onChange={e => setVisit({ ...visit, clinic_code: e.target.value })}><option value="">— Pilih poliklinik —</option>{outpatientClinics.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}</select></div>
              <div className="rg-field"><label htmlFor="v-penjamin">Penjamin</label>
                <select id="v-penjamin" value={visit.payer_code} onChange={e => setVisit({ ...visit, payer_code: e.target.value })}>{master.payers.map(p => <option key={p.code} value={p.code}>{p.name}</option>)}</select></div>
              <div className="rg-field"><label htmlFor="v-tgl">Tanggal</label>
                <input id="v-tgl" type="date" min={master.today} value={visit.service_date} onChange={e => setVisit({ ...visit, service_date: e.target.value })} /></div>
              {payer?.needs_referral && <div className="rg-field"><label htmlFor="v-rujuk">No. rujukan {visit.visit_type === 'outpatient' && <i className="req">*</i>}</label>
                <input id="v-rujuk" value={visit.referral_number} onChange={e => setVisit({ ...visit, referral_number: e.target.value })} /></div>}
              <div className="rg-field wide"><label htmlFor="v-cat">Catatan</label><input id="v-cat" value={visit.notes} onChange={e => setVisit({ ...visit, notes: e.target.value })} /></div>
            </div>
            <label className="rg-check"><input type="checkbox" checked={visit.identity_verified} onChange={e => setVisit({ ...visit, identity_verified: e.target.checked })} /> Identitas telah diverifikasi dengan dokumen asli (KTP/KK/kartu)</label>
            <div className="rg-actions">
              <button className="btn" onClick={reset}>Batal</button>
              <button className="btn rg-go" disabled={!write || saving || !visit.clinic_code} onClick={() => save()}><Printer size={18} /> {saving ? 'Menyimpan…' : 'Simpan & Cetak Bukti'}</button>
            </div>
            {!write && <p className="muted small">Anda hanya memiliki akses baca.</p>}
          </section>)}
      </>}

      <TodayList tick={tick} channel="admission_desk" canWrite={write} />
      <ConflictDialog conflict={conflict} onClose={() => setConflict(null)}
        onUse={conflict?.code === 'DUP_NIK' || conflict?.code === 'POSSIBLE_DUP' || conflict?.code === 'MERGED' ? p => { choose(p); setNewP(null); } : null}
        onConfirm={() => save({ NIK_MISMATCH: { confirm_mismatch: true }, POSSIBLE_DUP: { confirm_new: true }, DUP_REG: { allow_same_day: true } }[conflict.code] || {})} />
    </div>
  );
}

function Done({ r, onNew }) {
  useEffect(() => { openPrint('bukti', r.registration_id); }, [r.registration_id]);
  const d = r.detail;
  return (
    <section className="rg-card rg-done">
      <CheckCircle2 size={40} className="ok-ico" aria-hidden="true" />
      <div>
        <h3>Pendaftaran berhasil disimpan</h3>
        <div className="rg-done-grid">
          <div className="rg-queue"><small>No. Antrean</small><b>{r.queue_number}</b><span>{r.clinic}</span></div>
          <dl className="rg-kv">
            <dt>Pasien</dt><dd><b>{d.patient.full_name}</b></dd>
            <dt>No. RM</dt><dd>{r.mrn}{r.new_patient && <Badge kind="ok">baru</Badge>}</dd>
            <dt>Registrasi</dt><dd className="mono">{r.registration_number}</dd>
            <dt>Kunjungan</dt><dd className="mono">{r.encounter_number}</dd>
            <dt>Tanggal</dt><dd>{r.service_date} · {d.payer_name}</dd>
            <dt>SATUSEHAT</dt><dd><Badge kind={SS_KIND[d.ss_status] || 'gray'}>{SS_LABEL[d.ss_status] || 'Menunggu'}</Badge> <span className="muted small">diproses di latar belakang</span></dd>
          </dl>
        </div>
        <div className="row"><button className="btn" onClick={() => openPrint('bukti', r.registration_id)}><Printer size={16} /> Cetak ulang bukti</button><button className="btn primary" onClick={onNew}>Pendaftaran berikutnya</button></div>
      </div>
    </section>
  );
}

/* Riwayat pendaftaran hari ini (kanal tertentu) + pembatalan */
export function TodayList({ tick, channel, canWrite, title = 'Riwayat pendaftaran hari ini' }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [cancel, setCancel] = useState(null);
  const [reason, setReason] = useState('');
  const load = useCallback(() => api(`/api/reg/registrations?channel=${channel}`, 'GET', undefined, { background: true }).then(setD).catch(() => {}), [channel]);
  useEffect(() => { load(); }, [load, tick]);
  async function doCancel() {
    try { await api(`/api/reg/registrations/${cancel.registration_id}`, 'POST', { action: 'cancel', reason }); toast('Registrasi dibatalkan', cancel.registration_number); setCancel(null); setReason(''); load(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  if (!d) return null;
  return (
    <section className="rg-card">
      <div className="row between"><h3>{title} <span className="muted small">({d.rows.length})</span></h3><button className="btn sm" onClick={load}><Bell size={14} /> Muat ulang</button></div>
      <div className="tbl-wrap cards">
        <table>
          <thead><tr><th>Waktu</th><th>Pasien</th><th>Registrasi</th><th>Layanan</th><th>Antrean</th><th>SATUSEHAT</th><th /></tr></thead>
          <tbody>
            {!d.rows.length && <tr><td colSpan={7} className="muted">Belum ada pendaftaran.</td></tr>}
            {d.rows.map(r => (
              <tr key={r.registration_id} className={r.registration_status === 'cancelled' ? 'rg-cancelled' : ''}>
                <td data-label="Waktu">{fmtTime(r.created_at).split(', ').pop()}</td>
                <td className="main-cell"><b>{r.full_name}</b><div className="muted small">{r.mrn || 'identitas sementara'}</div></td>
                <td data-label="Registrasi" className="mono small">{r.registration_number}<div className="muted">{r.encounter_number}</div></td>
                <td data-label="Layanan">{r.clinic_name}<div className="muted small">{r.payer_name}</div></td>
                <td data-label="Antrean"><b>{r.queue_number || '-'}</b>{r.registration_status === 'cancelled' && <Badge kind="gray">batal</Badge>}</td>
                <td data-label="SATUSEHAT"><Badge kind={SS_KIND[r.ss_status] || 'gray'}>{SS_LABEL[r.ss_status] || '-'}</Badge></td>
                <td className="row" style={{ flexWrap: 'nowrap' }}>
                  <button className="btn sm" onClick={() => openPrint(r.visit_type === 'emergency' ? 'gelang' : 'bukti', r.registration_id)} aria-label={`Cetak ${r.registration_number}`}><Printer size={14} /></button>
                  {canWrite && r.registration_status !== 'cancelled' && <button className="btn sm danger" onClick={() => setCancel(r)} aria-label={`Batalkan ${r.registration_number}`}><XCircle size={14} /></button>}
                </td>
              </tr>))}
          </tbody>
        </table>
      </div>
      {cancel && <Modal title={`Batalkan ${cancel.registration_number}?`} onClose={() => setCancel(null)}
        footer={<><button className="btn" onClick={() => setCancel(null)}>Kembali</button><button className="btn danger" disabled={reason.trim().length < 5} onClick={doCancel}>Batalkan registrasi</button></>}>
        <p>{cancel.full_name} · {cancel.clinic_name}. Registrasi, kunjungan, dan antrean akan berstatus batal (tidak dihapus).</p>
        <label htmlFor="cx-r">Alasan pembatalan</label><input id="cx-r" value={reason} onChange={e => setReason(e.target.value)} />
      </Modal>}
    </section>
  );
}
