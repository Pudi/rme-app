'use client';
import { useEffect, useState } from 'react';
import { BadgeCheck, CircleAlert, Clock, Fingerprint, IdCard, ShieldAlert } from 'lucide-react';
import { api } from '@/lib/client';
import { GENDER_LABEL, ageOf, parseNik } from '@/lib/nik';
import { Modal, useToast } from '../ui';
import { rm7 } from '@/lib/mrn';

export function useRegMaster() {
  const [m, setM] = useState(null);
  useEffect(() => { api('/api/reg/master').then(setM).catch(() => setM({ clinics: [], payers: [], today: new Date().toISOString().slice(0, 10), error: true })); }, []);
  return m;
}

export const fmtDob = d => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-') : '-');
export const dobAge = d => (d ? `${fmtDob(d)} (${ageOf(d)} th)` : '-');
const initials = n => String(n || '?').split(' ').filter(w => w.length > 1).slice(0, 2).map(w => w[0]).join('');

export const VERIF = {
  verified: ['ok', 'Terverifikasi'], unverified: ['warn', 'Belum diverifikasi'], pending: ['warn', 'Menunggu verifikasi loket'], needs_review: ['bad', 'Perlu ditinjau'],
};
export const SS_LABEL = { queued: 'Menunggu', processing: 'Diproses', succeeded: 'Terkirim', retry: 'Coba ulang', failed: 'Gagal', dead_letter: 'Perlu rekonsiliasi' };
export const SS_KIND = { queued: 'gray', processing: 'warn', succeeded: 'ok', retry: 'warn', failed: 'bad', dead_letter: 'bad' };

export function IhsChip({ p }) {
  if (p.ihs) return <span className="rg-chip ok"><BadgeCheck size={14} aria-hidden="true" /> Terhubung SATUSEHAT</span>;
  if (p.ihs_job_status) return <span className={`rg-chip ${SS_KIND[p.ihs_job_status] === 'bad' ? 'bad' : 'muted'}`}><Clock size={14} aria-hidden="true" /> IHS: {SS_LABEL[p.ihs_job_status]}</span>;
  return <span className="rg-chip muted"><Clock size={14} aria-hidden="true" /> Belum ada IHS</span>;
}

/* Kartu identitas pasien (data pembeda secukupnya, NIK tersamarkan) */
export function PatientCard({ p, actions, compact }) {
  const [vk, vl] = VERIF[p.verification_status] || ['gray', p.verification_status];
  const temp = p.patient_status === 'temporary';
  return (
    <div className={`rg-pcard${temp ? ' temp' : ''}${compact ? ' compact' : ''}`}>
      <div className={`rg-avatar ${p.gender_code}`} aria-hidden="true">{temp ? '?' : initials(p.full_name)}</div>
      <div className="rg-pbody">
        <div className="rg-pname">{p.full_name}</div>
        <dl className="rg-kv">
          <dt>RM</dt><dd><b>{rm7(p.mrn) || p.temp_id || '-'}</b></dd>
          <dt>Tgl Lahir</dt><dd>{dobAge(p.birth_date)}</dd>
          <dt>NIK</dt><dd className="mono">{p.nik_masked || '-'}</dd>
          <dt>JK</dt><dd>{GENDER_LABEL[p.gender_code] || '-'}</dd>
          {!compact && <><dt>IHS</dt><dd className="mono">{p.ihs || '-'}</dd>
            <dt>Alamat</dt><dd>{[p.address, p.city].filter(Boolean).join(', ') || '-'}</dd></>}
        </dl>
        <div className="rg-chips">
          <IhsChip p={p} />
          <span className={`rg-chip ${vk === 'ok' ? 'ok' : vk === 'bad' ? 'bad' : 'warn'}`}>{vl}</span>
          {temp && <span className="rg-chip bad"><ShieldAlert size={14} aria-hidden="true" /> Identitas sementara</span>}
          {p.patient_status === 'merged' && <span className="rg-chip bad">Sudah digabung</span>}
          {p.last_visit && <span className="rg-chip muted">Kunjungan terakhir {fmtDob(p.last_visit)}</span>}
        </div>
      </div>
      {actions && <div className="rg-pact">{actions}</div>}
    </div>
  );
}

/* Tiga metode identifikasi (Scan KTP / Biometrik / Cari) — Scan KTP & biometrik via adapter perangkat */
export function IdentifyMethods({ value, onChange, devices }) {
  const items = [
    ['ktp', IdCard, 'Scan KTP', devices?.ocr],
    ['bio', Fingerprint, 'Biometrik', devices?.biometric],
  ];
  return (
    <div className="rg-methods" role="tablist" aria-label="Metode identifikasi">
      {items.map(([k, I, label, ready]) => (
        <button key={k} type="button" role="tab" aria-selected={value === k} className={`rg-method${value === k ? ' on' : ''}`} onClick={() => onChange(value === k ? 'search' : k)}>
          <I size={26} aria-hidden="true" /><span>{label}</span>{k === 'ktp' && ready ? <small>kamera · OCR</small> : !ready && <small>perangkat belum terhubung</small>}
        </button>))}
    </div>
  );
}

export function DeviceNotice({ kind }) {
  return (
    <div className="rg-note">
      <CircleAlert size={18} aria-hidden="true" />
      <div>{kind === 'ktp'
        ? <><b>Adapter scanner/OCR KTP belum terhubung.</b> Sesuai blueprint (fase OCR), hasil OCR akan menjadi kandidat yang tetap diverifikasi petugas. Sementara ini ketik NIK pada pencarian — tanggal lahir & jenis kelamin dicek otomatis dari struktur NIK.</>
        : <><b>Perangkat & SDK biometrik belum terhubung.</b> Biometrik hanya dipakai dengan enrollment dan persetujuan (consent) yang sah, setelah DPIA. Gunakan NIK, No. RM, atau Nomor IHS.</>}</div>
    </div>
  );
}

/* Pencarian pasien untuk petugas */
export function PatientSearch({ onResult, autoFocus, placeholder = 'NIK, No. RM, No. IHS, No. BPJS, atau nama pasien' }) {
  const toast = useToast();
  const [qv, setQ] = useState('');
  const [birth, setBirth] = useState('');
  const [busy, setBusy] = useState(false);
  async function go(e) {
    e?.preventDefault();
    if (!qv.trim()) return;
    setBusy(true);
    try { onResult(await api(`/api/reg/patients?q=${encodeURIComponent(qv.trim())}&birth=${birth}`), qv.trim()); }
    catch (err) { toast('Pencarian gagal', err.message, 'danger'); }
    setBusy(false);
  }
  const isName = /[a-z]{3,}/i.test(qv) && !/^(RM-?|TMP-|P\d)/i.test(qv.trim());
  return (
    <form className="rg-search" onSubmit={go}>
      <div className="rg-search-in">
        <input value={qv} onChange={e => setQ(e.target.value)} placeholder={placeholder} aria-label="Cari pasien" autoFocus={autoFocus} /></div>
      {isName && <input type="date" value={birth} onChange={e => setBirth(e.target.value)} aria-label="Tanggal lahir (opsional)" title="Tanggal lahir (mempersempit kandidat)" className="rg-birth" />}
      <button className="btn primary" disabled={busy || !qv.trim()}>{busy ? 'Mencari…' : 'Cari'}</button>
    </form>
  );
}

const GENDERS = [['female', 'Perempuan'], ['male', 'Laki-laki']];

/* Form data pasien (baru / ubah). Mengisi otomatis tgl lahir & JK dari NIK bila kosong. */
export function PatientForm({ value, onChange, errors = {}, kiosk = false, editing = false }) {
  const v = value;
  const set = patch => onChange({ ...v, ...patch });
  const nik = parseNik(v.nik);
  function onNik(raw) {
    const n = raw.replace(/\D/g, '').slice(0, 16);
    const p = parseNik(n);
    set({ nik: n, ...(p.valid && !v.birth_date ? { birth_date: p.birthDate } : {}), ...(p.valid && !v.gender_code ? { gender_code: p.gender } : {}) });
  }
  const F = ({ id, label, req, children, err, wide }) => (
    <div className={`rg-field${wide ? ' wide' : ''}`}><label htmlFor={id}>{label}{req && <i className="req"> *</i>}</label>{children}{err && <p className="field-err">{err}</p>}</div>);
  return (
    <div className={`rg-form${kiosk ? ' kiosk' : ''}`}>
      {F({ id: 'pf-nik', label: 'NIK (sesuai KTP/KK)', err: errors.nik || (v.nik && v.nik.length === 16 && !nik.valid ? nik.errors[0] : ''), children:
        <input id="pf-nik" inputMode="numeric" autoComplete="off" value={v.nik || ''} onChange={e => onNik(e.target.value)} placeholder="16 digit" aria-invalid={!!errors.nik} /> })}
      {F({ id: 'pf-nama', label: 'Nama lengkap (sesuai KTP)', req: true, err: errors.full_name, children:
        <input id="pf-nama" value={v.full_name || ''} onChange={e => set({ full_name: e.target.value })} autoComplete="off" aria-invalid={!!errors.full_name} /> })}
      {F({ id: 'pf-tgl', label: 'Tanggal lahir', req: true, err: errors.birth_date, children:
        <input id="pf-tgl" type="date" value={v.birth_date || ''} onChange={e => set({ birth_date: e.target.value })} aria-invalid={!!errors.birth_date} /> })}
      {F({ id: 'pf-jk', label: 'Jenis kelamin', req: true, err: errors.gender_code, children:
        <div className="rg-seg" role="radiogroup" aria-label="Jenis kelamin">{GENDERS.map(([k, l]) => (
          <button key={k} type="button" role="radio" aria-checked={v.gender_code === k} className={v.gender_code === k ? 'on' : ''} onClick={() => set({ gender_code: k })}>{l}</button>))}</div> })}
      {!kiosk && F({ id: 'pf-tmp', label: 'Tempat lahir', children: <input id="pf-tmp" value={v.birth_place || ''} onChange={e => set({ birth_place: e.target.value })} /> })}
      {!kiosk && F({ id: 'pf-ibu', label: 'Nama ibu kandung', children: <input id="pf-ibu" value={v.mother_name || ''} onChange={e => set({ mother_name: e.target.value })} /> })}
      {F({ id: 'pf-hp', label: 'No. HP', err: errors.phone, children: <input id="pf-hp" inputMode="tel" value={v.phone || ''} onChange={e => set({ phone: e.target.value })} placeholder={editing ? 'Kosongkan bila tidak diubah' : '08…'} /> })}
      {!kiosk && F({ id: 'pf-bpjs', label: 'No. kartu BPJS', err: errors.bpjs, children: <input id="pf-bpjs" inputMode="numeric" value={v.bpjs || ''} onChange={e => set({ bpjs: e.target.value.replace(/\D/g, '').slice(0, 13) })} placeholder={editing ? 'Kosongkan bila tidak diubah' : '13 digit'} /> })}
      {F({ id: 'pf-alamat', label: 'Alamat', wide: true, children: <input id="pf-alamat" value={v.address || ''} onChange={e => set({ address: e.target.value })} /> })}
      {F({ id: 'pf-kota', label: 'Kab/Kota', children: <input id="pf-kota" value={v.city || ''} onChange={e => set({ city: e.target.value })} placeholder="mis. Sidoarjo" /> })}
      {nik.valid && v.birth_date && nik.birthDate && nik.birthDate.slice(5) !== v.birth_date.slice(5) && <p className="rg-warn wide">Tanggal lahir berbeda dengan NIK ({fmtDob(nik.birthDate)}). Periksa kembali KTP.</p>}
      {nik.valid && v.gender_code && nik.gender !== v.gender_code && <p className="rg-warn wide">Jenis kelamin berbeda dengan NIK ({GENDER_LABEL[nik.gender]}).</p>}
    </div>
  );
}

/* Dialog untuk respons 409 dari pendaftaran (duplikat / ketidaksesuaian) */
export function ConflictDialog({ conflict, onUse, onConfirm, onClose }) {
  const [reason, setReason] = useState('');
  if (!conflict) return null;
  const { code, message, data } = conflict;
  const confirmLabel = { NIK_MISMATCH: 'Data KTP memang demikian, lanjutkan', POSSIBLE_DUP: 'Bukan pasien yang sama, buat pasien baru', IDENTICAL_DUP: 'Orang berbeda, buat pasien baru', DUP_REG: 'Tetap daftarkan lagi' }[code];
  const needReason = code === 'IDENTICAL_DUP'; // v0.82.0: nama & tanggal lahir identik → alasan wajib, pasien baru ditandai "Perlu ditinjau"
  const list = data?.candidates || (data?.patient ? [data.patient] : data?.survivor ? [data.survivor] : []);
  return (
    <Modal title={code === 'DUP_NIK' ? 'NIK sudah terdaftar' : code === 'POSSIBLE_DUP' || needReason ? 'Kemungkinan pasien sama' : 'Perlu konfirmasi'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Kembali</button>{confirmLabel && <button className="btn primary" disabled={needReason && reason.trim().length < 10} onClick={() => onConfirm(needReason ? { dup_reason: reason.trim() } : {})}>{confirmLabel}</button>}</>}>
      <p>{message}</p>
      {list.map(p => <PatientCard key={p.patient_id} p={p} compact actions={onUse && <button className="btn primary sm" onClick={() => onUse(p)}>Gunakan pasien ini</button>} />)}
      {needReason && <label>Alasan bahwa ini orang berbeda (wajib, min. 10 karakter)<textarea rows={2} value={reason} onChange={e => setReason(e.target.value)} placeholder="mis. nama ibu kandung & alamat berbeda, sudah dicek KTP" /></label>}
      {needReason && <p className="muted small">Pasien baru akan ditandai "Perlu ditinjau" untuk telaah rekam medis (MPI).</p>}
    </Modal>
  );
}

export function Steps({ steps, current }) {
  return (
    <ol className="rg-steps">{steps.map((s, i) => (
      <li key={s} className={i === current ? 'on' : i < current ? 'done' : ''} aria-current={i === current ? 'step' : undefined}><span>{i + 1}</span>{s}</li>))}</ol>
  );
}

export const printUrl = (kind, id) => `/cetak/${kind}/${id}`;
export function openPrint(kind, id) { window.open(printUrl(kind, id), '_blank', 'noopener'); }
