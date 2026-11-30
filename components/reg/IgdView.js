'use client';
import { useState } from 'react';
import { Ambulance, CircleHelp, IdCard, Printer, RotateCcw, Siren } from 'lucide-react';
import { api } from '@/lib/client';
import { Badge, useToast } from '../ui';
import { useCan, ReadOnlyBadge } from '../Shell';
import { ConflictDialog, PatientCard, PatientSearch, SS_KIND, SS_LABEL, Steps, openPrint, useRegMaster } from './common';
import { TodayList } from './LoketView';

const CODE = 'svc.pendaftaran.igd';
const STEPS = ['Identifikasi', 'Data Minimal', 'Gelang Pasien', 'Selesai'];
const ARRIVAL = ['Datang sendiri / Keluarga', 'Rujukan Faskes', 'Ambulans 118 / PSC', 'Dibawa polisi / petugas', 'Lainnya'];

/* IGD local-first (Blueprint 2.3, FR-010/011): kunjungan & triase tidak menunggu administrasi atau SATUSEHAT */
export default function IgdView() {
  const toast = useToast();
  const master = useRegMaster();
  const { write } = useCan(CODE);
  const [mode, setMode] = useState('known');
  const [result, setResult] = useState(null);
  const [patient, setPatient] = useState(null);
  const [unknown, setUnknown] = useState({ gender_code: 'unknown', estimated_age: '', reason: '', notes: '' });
  const [arrival, setArrival] = useState(ARRIVAL[0]);
  const [payer, setPayer] = useState('UMUM');
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(null);
  const [conflict, setConflict] = useState(null);
  const [tick, setTick] = useState(0);

  const ready = mode === 'unknown' ? unknown.reason.trim().length >= 3 : !!patient;
  const step = done ? 3 : ready ? 1 : 0;
  function reset() { setResult(null); setPatient(null); setUnknown({ gender_code: 'unknown', estimated_age: '', reason: '', notes: '' }); setDone(null); setConflict(null); }

  async function create(extra = {}) {
    setSaving(true);
    try {
      const body = { channel: 'igd_desk', arrival_source: arrival, payer_code: payer, identity_method: mode === 'unknown' ? 'temporary' : 'manual', identity_verified: false, ...extra,
        ...(mode === 'unknown' ? { unknown, notes: unknown.notes } : { patient_id: patient.patient_id }) };
      const r = await api('/api/reg/register', 'POST', body);
      setDone(r); setTick(t => t + 1); setConflict(null);
      toast('Kunjungan IGD dibuat', `${r.encounter_number}${r.temp_id ? ` · ${r.temp_id}` : ''}`);
    } catch (e) {
      if (e.status === 409) setConflict({ code: e.code, message: e.message, data: e.data });
      else toast('Gagal membuat kunjungan', e.message, 'danger');
    }
    setSaving(false);
  }

  if (!master) return <p className="muted">Memuat…</p>;
  return (
    <div className="rg rg-igd">
      <div className="rg-head">
        <div><h2>Pendaftaran IGD</h2><p className="muted">Triase dan tindakan tidak boleh tertunda — data administratif dapat dilengkapi kemudian.</p></div>
        <div className="row"><span className="rg-emergency"><Siren size={16} aria-hidden="true" /> Mode Darurat</span><ReadOnlyBadge code={CODE} />{(done || patient) && <button className="btn" onClick={reset}><RotateCcw size={16} /> Pasien berikutnya</button>}</div>
      </div>
      <Steps steps={STEPS} current={step} />

      {done ? (
        <section className="rg-card rg-done">
          <div>
            <h3>Kunjungan IGD dibuat</h3>
            <div className="rg-done-grid">
              <div className="rg-queue igd"><small>Kunjungan</small><b className="mono">{done.encounter_number}</b><span>{done.temp_id || done.mrn}</span></div>
              <dl className="rg-kv">
                <dt>Pasien</dt><dd><b>{done.detail.patient.full_name}</b></dd>
                <dt>Identitas</dt><dd>{done.temp_id ? <Badge kind="bad">sementara · {done.temp_id}</Badge> : done.mrn}</dd>
                <dt>Asal</dt><dd>{done.detail.arrival_source}</dd>
                <dt>SATUSEHAT</dt><dd><Badge kind={SS_KIND[done.detail.ss_status] || 'gray'}>{SS_LABEL[done.detail.ss_status] || 'Pending'}</Badge> <span className="muted small">tidak memblokir pelayanan</span></dd>
              </dl>
            </div>
            <div className="row"><button className="btn rg-go" onClick={() => openPrint('gelang', done.registration_id)}><Printer size={18} /> Cetak Gelang</button><button className="btn primary" onClick={reset}>Pasien berikutnya</button></div>
          </div>
        </section>
      ) : <>
        <section className="rg-card">
          <div className="rg-modes">
            <button type="button" className={`rg-mode${mode === 'known' ? ' on' : ''}`} aria-pressed={mode === 'known'} onClick={() => setMode('known')}>
              <IdCard size={30} aria-hidden="true" /><b>Identitas Diketahui</b><small>Scan KTP / Biometrik / Cari</small></button>
            <button type="button" className={`rg-mode${mode === 'unknown' ? ' on' : ''}`} aria-pressed={mode === 'unknown'} onClick={() => { setMode('unknown'); setPatient(null); }}>
              <CircleHelp size={30} aria-hidden="true" /><b>Pasien Tidak Dikenal</b><small>Identitas sementara</small></button>
          </div>
          {mode === 'known' && !patient && <>
            <PatientSearch autoFocus onResult={setResult} />
            {result && <div className="rg-results">
              {result.candidates.map(p => <PatientCard key={p.patient_id} p={p} compact actions={<button className="btn primary" onClick={() => setPatient(p)}>Pilih</button>} />)}
              {!result.candidates.length && <p className="muted">Tidak ditemukan. Jika kondisi darurat, gunakan <b>Pasien Tidak Dikenal</b> — rekonsiliasi identitas dilakukan kemudian.</p>}
            </div>}
          </>}
          {mode === 'known' && patient && <>
            <h3>Data Pasien</h3><PatientCard p={patient} compact actions={<button className="btn sm" onClick={() => setPatient(null)}>Ganti</button>} />
          </>}
          {mode === 'unknown' && (
            <div className="rg-form">
              <div className="rg-field"><label>Perkiraan jenis kelamin</label>
                <div className="rg-seg">{[['male', 'Laki-laki'], ['female', 'Perempuan'], ['unknown', 'Tidak tahu']].map(([k, l]) => (
                  <button key={k} type="button" className={unknown.gender_code === k ? 'on' : ''} aria-pressed={unknown.gender_code === k} onClick={() => setUnknown({ ...unknown, gender_code: k })}>{l}</button>))}</div></div>
              <div className="rg-field"><label htmlFor="u-age">Perkiraan usia (tahun)</label><input id="u-age" type="number" min="0" max="120" value={unknown.estimated_age} onChange={e => setUnknown({ ...unknown, estimated_age: e.target.value })} /></div>
              <div className="rg-field wide"><label htmlFor="u-reason">Alasan identitas sementara <i className="req">*</i></label>
                <input id="u-reason" value={unknown.reason} onChange={e => setUnknown({ ...unknown, reason: e.target.value })} placeholder="mis. tidak sadar, tanpa dokumen identitas" /></div>
              <div className="rg-field wide"><label htmlFor="u-ciri">Ciri-ciri / catatan</label>
                <input id="u-ciri" value={unknown.notes} onChange={e => setUnknown({ ...unknown, notes: e.target.value })} placeholder="mis. pakaian, tanda lahir, barang bawaan" /></div>
              <p className="muted small wide">Nomor identitas sementara (TMP-…) dibuat unik oleh sistem dan dicetak pada gelang. Jangan memakai identitas orang lain.</p>
            </div>)}
        </section>

        <section className="rg-card">
          <h3>Asal Kedatangan</h3>
          <div className="rg-form">
            <div className="rg-field"><label htmlFor="igd-asal">Asal kedatangan</label><select id="igd-asal" value={arrival} onChange={e => setArrival(e.target.value)}>{ARRIVAL.map(a => <option key={a}>{a}</option>)}</select></div>
            <div className="rg-field"><label htmlFor="igd-pj">Penjamin (dapat dilengkapi kemudian)</label><select id="igd-pj" value={payer} onChange={e => setPayer(e.target.value)}>{master.payers.map(p => <option key={p.code} value={p.code}>{p.name}</option>)}</select></div>
          </div>
          <div className="rg-actions">
            <button className="btn" disabled title="Gelang dicetak setelah kunjungan dibuat"><Printer size={18} /> Cetak Gelang</button>
            <button className="btn rg-go" disabled={!write || !ready || saving} onClick={() => create()}><Ambulance size={18} /> {saving ? 'Membuat…' : 'Buat Kunjungan IGD'}</button>
          </div>
        </section>
      </>}

      <TodayList tick={tick} channel="igd_desk" canWrite={write} title="Kunjungan IGD hari ini" />
      <ConflictDialog conflict={conflict} onClose={() => setConflict(null)} onUse={conflict?.code === 'MERGED' ? p => { setPatient(p); setConflict(null); } : null}
        onConfirm={() => create({ allow_same_day: true })} />
    </div>
  );
}
