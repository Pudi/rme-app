'use client';
import { useEffect, useState } from 'react';
import { Ambulance, Camera, CalendarClock, CheckCircle2, FileCheck2, FileSignature, Link2, Pencil, Printer, RotateCcw, Tag, UserPlus, X } from 'lucide-react';
import { api } from '@/lib/client';
import { parseNik } from '@/lib/nik';
import { Badge, useToast } from '../ui';
import { useCan, ReadOnlyBadge } from '../Shell';
import KtpScanner from './KtpScanner';
import IgdList from './IgdList';
import BedRequestInbox from './BedRequestInbox';
import { GuardPanel, LINE_LABEL, PrintSetupButton, SepDialog, SkdpDialog, SwitchIgdDialog, ackMissing, printWithNotice, useGuard } from './AdmissionTools';
import { ConflictDialog, DeviceNotice, IdentifyMethods, PatientCard, PatientForm, PatientSearch, SS_KIND, SS_LABEL, Steps, openPrint, useRegMaster } from './common';
import { rm7 } from '@/lib/mrn';

const CODE = 'svc.pendaftaran.loket';
const STEPS = ['Identifikasi Pasien', 'Data Pasien', 'Kunjungan', 'Selesai'];
const EMPTY_VISIT = { visit_type: 'outpatient', service_line: 'reguler', clinic_code: '', payer_code: 'UMUM', referral_number: '', referral_date: '', skdp_number: '', link_type: '', parent_registration_id: '', parent_label: '', service_date: '', notes: '', identity_verified: false };

/* Loket Admisi (petugas): identifikasi → data pasien → kunjungan → simpan & cetak bukti */
export default function LoketView() {
  const toast = useToast();
  const master = useRegMaster();
  const { write } = useCan(CODE);
  const [method, setMethod] = useState('search');
  const [scan, setScan] = useState(false);
  const [viaKtp, setViaKtp] = useState(false);
  const [scanned, setScanned] = useState(null); // data KTP terakhir (untuk daftar baru bila kandidat bukan orang yang sama)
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
  const [ack, setAck] = useState({});
  const guardBody = { channel: 'admission_desk', patient_id: patient?.patient_id || null, bpjs: newP?.bpjs || null, clinic_code: visit.clinic_code, payer_code: visit.payer_code, service_date: visit.service_date,
    visit_type: visit.visit_type, referral_number: visit.referral_number, referral_date: visit.referral_date, skdp_number: visit.skdp_number,
    link_type: visit.link_type || null, parent_registration_id: visit.parent_registration_id || null, online: true };
  const [guard, guardBusy, setGuard] = useGuard(guardBody, !!(patient || newP) && !!visit.clinic_code && !done);

  useEffect(() => { if (master && !visit.service_date) setVisit(v => ({ ...v, service_date: master.today })); }, [master, visit.service_date]);
  const step = done ? 3 : (patient || newP) ? (visit.clinic_code ? 2 : 1) : 0;

  function reset() { setViaKtp(false); setScanned(null); setResult(null); setPatient(null); setNewP(null); setEditing(null); setErrors({}); setVisit({ ...EMPTY_VISIT, service_date: master?.today || '' }); setFlags({}); setDone(null); setConflict(null); setAck({}); setGuard(null); }
  function choose(p) { setPatient(p); setNewP(null); setConflict(null); setFlags({}); setVisit(v => ({ ...v, identity_verified: p.verification_status === 'verified' })); }
  // Hasil OCR KTP: cari NIK di MPI lokal; ada → pilih pasien lama, tidak ada → form pasien baru terisi
  async function onKtp(f) {
    setScan(false); setViaKtp(true);
    try {
      const r = await api(`/api/reg/patients?q=${f.nik}`);
      if (r.candidates.length) { setResult({ ...r, q: f.nik }); toast('NIK ditemukan di MPI', 'Pasien lama — periksa lalu pilih.'); return; }
      // NIK tidak ditemukan (salah baca 1 digit / NIK belum tercatat) → cari kandidat nama + tanggal lahir yang sama
      if (f.full_name?.length >= 3 && f.birth_date) {
        const n = await api(`/api/reg/patients?q=${encodeURIComponent(f.full_name)}&birth=${f.birth_date}`);
        if (n.candidates.length) {
          setResult({ ...n, q: f.nik, hint: `NIK ${f.nik} tidak ditemukan. Ditemukan pasien dengan nama & tanggal lahir yang sama — cocokkan NIK pada KTP (mungkin salah baca, atau NIK pasien lama belum tercatat). Bila bukan orang yang sama, daftarkan sebagai pasien baru.` });
          setScanned(f); toast('Kandidat pasien ditemukan', 'Berdasarkan nama & tanggal lahir — konfirmasi identitas.', 'warn'); return;
        }
      }
    } catch { /* lanjut sebagai pasien baru */ }
    setResult(null); setPatient(null); setErrors({}); setScanned(null);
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
      const { parent_label: _pl, ...v } = visit;
      const body = { channel: 'admission_desk', ...v, link_type: v.link_type || null, parent_registration_id: v.parent_registration_id || null, guard_ack: ack, identity_method: viaKtp ? 'ktp_scan' : patient ? (result?.type === 'MRN' ? 'mrn' : result?.type === 'NIK' ? 'nik' : 'manual') : (newP?.nik ? 'nik' : 'manual'), ...f,
        ...(patient ? { patient_id: patient.patient_id } : { patient: newP }) };
      const r = await api('/api/reg/register', 'POST', body);
      setConflict(null); setDone(r); setTick(t => t + 1);
      toast('Pendaftaran tersimpan', `${r.registration_number} · Antrean ${r.queue_number || '-'}`);
    } catch (e) {
      if (e.code === 'JKN_BLOCK' || e.code === 'JKN_ACK') { if (e.data?.guard) setGuard(e.data.guard); toast(e.code === 'JKN_BLOCK' ? 'Diblokir proteksi klaim' : 'Perlu konfirmasi', e.message, e.code === 'JKN_BLOCK' ? 'danger' : 'warn'); }
      else if (e.status === 409) setConflict({ code: e.code, message: e.message, data: e.data });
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
  const jkn = payer?.payer_group === 'jkn';
  const outpatientClinics = master.clinics.filter(c => c.service_type === 'outpatient' && (c.service_line || 'reguler') === visit.service_line);
  const hasExec = master.clinics.some(c => c.service_line === 'eksekutif');
  const blocked = guard?.blocked; const pendingAck = ackMissing(guard, ack).length;
  return (
    <div className="rg rg-loket">
      <div className="rg-head">
        <div><h2>Pendaftaran Pasien</h2><p className="muted">Loket Admisi · identifikasi, verifikasi, dan registrasi kunjungan.</p></div>
        <div className="row"><PrintSetupButton /><ReadOnlyBadge code={CODE} />{(patient || newP || done) && <button className="btn" onClick={reset}><RotateCcw size={16} /> Pendaftaran baru</button>}</div>
      </div>
      <BedRequestInbox />
      <Steps steps={STEPS} current={step} />

      {done ? <Done r={done} onNew={reset} master={master} /> : <>
        <section className="rg-card">
          <IdentifyMethods value={method} onChange={setMethod} devices={master.devices} />
          {method === 'bio' && <DeviceNotice kind="bio" />}
          {method === 'ktp' && !patient && !newP && <div className="rg-scanbox">
            <p>Arahkan kamera ke e-KTP. Teks dibaca di perangkat ini (OCR), lalu NIK dicari di data pasien. Hasil OCR wajib dicocokkan dengan KTP asli.</p>
            <button className="btn rg-go" onClick={() => setScan(true)}><Camera size={18} /> Buka Kamera & Scan KTP</button></div>}
          {scan && <KtpScanner mpi onClose={() => setScan(false)} onResult={onKtp} />}
          {!patient && !newP && <>
            <PatientSearch autoFocus onResult={(r, qv) => { setResult({ ...r, q: qv }); }} />
            {result && <div className="rg-results">
              <h3>Hasil Pencarian {result.mode === 'candidates' && <span className="muted small">— kandidat berdasarkan nama, konfirmasi identitas sebelum memilih</span>}</h3>
              {result.hint && <p className={scanned ? 'rg-warn' : 'muted'}>{result.hint}</p>}
              {result.candidates.map(p => <PatientCard key={p.patient_id} p={p} actions={<button className="btn primary" onClick={() => choose(p)}>Pilih</button>} />)}
              {!result.candidates.length && !result.hint && <p className="muted">Tidak ditemukan pada MPI lokal.</p>}
              {write && <button className="btn" onClick={() => { if (scanned) { const f = scanned; setScanned(null); setResult(null); setNewP({ nik: f.nik, full_name: f.full_name, birth_date: f.birth_date, gender_code: f.gender_code, birth_place: f.birth_place, address: f.address, city: f.city }); } else startNew(result.q); }}><UserPlus size={16} /> Daftarkan sebagai pasien baru</button>}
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
            <div className="row between"><h3>Kunjungan</h3>
              {hasExec && <div className="seg ag-line" role="tablist" aria-label="Lini layanan">{[['reguler', 'Rawat Jalan Spesialis'], ['eksekutif', 'Rawat Jalan Eksekutif']].map(([k, l]) =>
                <button key={k} type="button" role="tab" aria-selected={visit.service_line === k} className={`${visit.service_line === k ? 'on' : ''} l-${k}`} onClick={() => setVisit({ ...visit, service_line: k, clinic_code: '' })}>{l}</button>)}</div>}</div>
            {visit.link_type === 'internal_referral' && <p className="ag-link"><Link2 size={15} /> Rujukan internal dari <b>{visit.parent_label}</b> — satu episode, tanpa SEP baru.
              <button type="button" className="icon-btn" aria-label="Batalkan rujukan internal" onClick={() => setVisit({ ...visit, link_type: '', parent_registration_id: '', parent_label: '' })}><X size={14} /></button></p>}
            <div className="rg-form">
              <div className="rg-field"><label htmlFor="v-jenis">Jenis kunjungan</label>
                <select id="v-jenis" value={visit.visit_type} onChange={e => setVisit({ ...visit, visit_type: e.target.value })}><option value="outpatient">Rawat Jalan</option><option value="control">Kontrol</option></select></div>
              <div className="rg-field"><label htmlFor="v-poli">Poliklinik <i className="req">*</i></label>
                <select id="v-poli" value={visit.clinic_code} onChange={e => setVisit({ ...visit, clinic_code: e.target.value })}><option value="">— Pilih poliklinik —</option>{outpatientClinics.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}</select></div>
              <div className="rg-field"><label htmlFor="v-penjamin">Penjamin</label>
                <select id="v-penjamin" value={visit.payer_code} onChange={e => setVisit({ ...visit, payer_code: e.target.value })}>{master.payers.map(p => <option key={p.code} value={p.code}>{p.name}</option>)}</select></div>
              <div className="rg-field"><label htmlFor="v-tgl">Tanggal</label>
                <input id="v-tgl" type="date" min={master.today} value={visit.service_date} onChange={e => setVisit({ ...visit, service_date: e.target.value })} /></div>
              {payer?.needs_referral && visit.link_type !== 'internal_referral' && <>
                <div className="rg-field"><label htmlFor="v-rujuk">No. rujukan FKTP {visit.visit_type === 'outpatient' && !visit.skdp_number && <i className="req">*</i>}</label>
                  <input id="v-rujuk" value={visit.referral_number} onChange={e => setVisit({ ...visit, referral_number: e.target.value })} /></div>
                {jkn && <div className="rg-field"><label htmlFor="v-rujuk-tgl">Tgl. rujukan</label>
                  <input id="v-rujuk-tgl" type="date" max={visit.service_date || master.today} value={visit.referral_date} onChange={e => setVisit({ ...visit, referral_date: e.target.value })} /></div>}
                {jkn && <div className="rg-field"><label htmlFor="v-skdp">No. SKDP / surat kontrol</label>
                  <input id="v-skdp" value={visit.skdp_number} onChange={e => setVisit({ ...visit, skdp_number: e.target.value.toUpperCase() })} placeholder="untuk kontrol lanjutan" /></div>}
              </>}
              <div className="rg-field wide"><label htmlFor="v-cat">Catatan</label><input id="v-cat" value={visit.notes} onChange={e => setVisit({ ...visit, notes: e.target.value })} /></div>
            </div>
            {visit.clinic_code && <GuardPanel g={guard} busy={guardBusy} ack={ack} setAck={setAck}
              onUseParent={p => { setVisit({ ...visit, link_type: 'internal_referral', parent_registration_id: p.registration_id, parent_label: `${p.registration_number} · ${p.clinic_name}` }); setAck({}); }}
              onUseLetter={l => setVisit({ ...visit, skdp_number: l.letter_number })} />}
            <label className="rg-check"><input type="checkbox" checked={visit.identity_verified} onChange={e => setVisit({ ...visit, identity_verified: e.target.checked })} /> Identitas telah diverifikasi dengan dokumen asli (KTP/KK/kartu)</label>
            <div className="rg-actions">
              <button className="btn" onClick={reset}>Batal</button>
              <button className="btn rg-go" disabled={!write || saving || !visit.clinic_code || blocked || pendingAck > 0} onClick={() => save()}><Printer size={18} /> {saving ? 'Menyimpan…' : 'Simpan & Cetak Bukti'}</button>
            </div>
            {(blocked || pendingAck > 0) && <p className="muted small ag-hint">{blocked ? 'Pendaftaran diblokir proteksi klaim — ikuti jalur yang disarankan pada panel di atas.' : `${pendingAck} pemeriksaan perlu dikonfirmasi sebelum menyimpan.`}</p>}
            {!write && <p className="muted small">Anda hanya memiliki akses baca.</p>}
          </section>)}
      </>}

      <IgdList tick={tick} canWrite={write} mode="loket" />
      <ConflictDialog conflict={conflict} onClose={() => setConflict(null)}
        onUse={['DUP_NIK', 'POSSIBLE_DUP', 'IDENTICAL_DUP', 'MERGED'].includes(conflict?.code) ? p => { choose(p); setNewP(null); } : null}
        onConfirm={(extra = {}) => save({ ...({ NIK_MISMATCH: { confirm_mismatch: true }, POSSIBLE_DUP: { confirm_new: true }, IDENTICAL_DUP: { confirm_new: true }, DUP_REG: { allow_same_day: true } }[conflict.code] || {}), ...extra })} />
    </div>
  );
}

function Done({ r, onNew, master }) {
  const toast = useToast();
  useEffect(() => { printWithNotice(toast, 'bukti', r.registration_id); }, [r.registration_id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [d, setD] = useState(r.detail);
  const [dlg, setDlg] = useState(null);
  const reload = () => api(`/api/reg/registrations/${r.registration_id}`).then(setD).catch(() => {});
  const jkn = d.payer_group === 'jkn';
  return (
    <section className="rg-card rg-done">
      <CheckCircle2 size={40} className="ok-ico" aria-hidden="true" />
      <div>
        <h3>Pendaftaran berhasil disimpan</h3>
        <div className="rg-done-grid">
          <div className="rg-queue"><small>No. Antrean</small><b>{r.queue_number}</b><span>{r.clinic}</span></div>
          <dl className="rg-kv">
            <dt>Pasien</dt><dd><b>{d.patient.full_name}</b></dd>
            <dt>No. RM</dt><dd>{rm7(r.mrn)}{r.new_patient && <Badge kind="ok">baru</Badge>}</dd>
            <dt>Registrasi</dt><dd className="mono">{r.registration_number}</dd>
            <dt>Kunjungan</dt><dd className="mono">{r.encounter_number}</dd>
            <dt>Tanggal</dt><dd>{r.service_date} · {d.payer_name} · {LINE_LABEL[d.service_line] || ''}</dd>
            {d.parent_number && <><dt>Episode</dt><dd><Link2 size={13} /> rujukan internal dari {d.parent_number}</dd></>}
            {jkn && <><dt>SEP</dt><dd>{d.sep_number ? <span className="mono">{d.sep_number}</span> : d.link_type === 'internal_referral' ? <span className="muted">memakai SEP induk</span> : <Badge kind="warn">belum</Badge>}</dd></>}
            <dt>SATUSEHAT</dt><dd><Badge kind={SS_KIND[d.ss_status] || 'gray'}>{SS_LABEL[d.ss_status] || 'Menunggu'}</Badge> <span className="muted small">diproses di latar belakang</span></dd>
          </dl>
        </div>
        {r.guard?.length > 0 && <ul className="ag-mini">{r.guard.map(c => <li key={c.code} className={`ag-${c.level}`}>{c.title}</li>)}</ul>}
        <div className="row wrap">
          {jkn && !d.sep_number && d.link_type !== 'internal_referral' && <button className="btn primary" onClick={() => setDlg('sep')}><FileCheck2 size={16} /> Buat / catat SEP</button>}
          {jkn && <button className="btn" onClick={() => openPrint('sep', r.registration_id)}><Printer size={16} /> Cetak SEP</button>}
          <button className="btn" onClick={() => printWithNotice(toast, 'gelang', r.registration_id)}><Tag size={16} /> Cetak gelang</button>
          <button className="btn" onClick={() => setDlg('skdp')}><CalendarClock size={16} /> Surat kontrol</button>
          <button className="btn" onClick={() => openPrint('bukti', r.registration_id)}><Printer size={16} /> Cetak ulang bukti</button>
          {r.encounter_id && <a className="btn" href={`/persetujuan/${r.encounter_id}`} target="_blank" rel="noreferrer"><FileSignature size={16} /> Persetujuan Umum</a>}
          <button className="btn danger-ghost" onClick={() => setDlg('igd')}><Ambulance size={16} /> Alih ke IGD</button>
          <button className="btn primary" onClick={onNew}>Pendaftaran berikutnya</button></div>
        {dlg === 'sep' && <SepDialog reg={{ ...d, full_name: d.patient.full_name }} vclaim={master.vclaim} onClose={() => setDlg(null)} onDone={reload} />}
        {dlg === 'skdp' && <SkdpDialog reg={d} master={master} onClose={() => setDlg(null)} />}
        {dlg === 'igd' && <SwitchIgdDialog reg={d} master={master} onClose={() => setDlg(null)} onDone={reload} />}
      </div>
    </section>
  );
}
