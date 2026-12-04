'use client';
import { useEffect, useState } from 'react';
import { CalendarCheck, CalendarClock, Camera, ChevronLeft, ClipboardCheck, Search, UserPlus, Users } from 'lucide-react';
import { api } from '@/lib/client';
import { GENDER_LABEL } from '@/lib/nik';
import { useToast } from '../ui';
import { PatientForm, fmtDob, openPrint, useRegMaster } from './common';
import KtpScanner from './KtpScanner';
import { rm7 } from '@/lib/mrn';

/* Pendaftaran Mandiri (kiosk/web): pasien lama = NIK/No.RM + tanggal lahir (dua faktor), data tersamarkan.
   Pasien baru tercatat "menunggu verifikasi loket". Layar kembali ke awal otomatis setelah selesai. */
export default function KioskView() {
  const toast = useToast();
  const master = useRegMaster();
  const [screen, setScreen] = useState('home');
  const [ident, setIdent] = useState({ id: '', birth_date: '' });
  const [found, setFound] = useState(null);
  const [newP, setNewP] = useState({ nik: '', full_name: '', birth_date: '', gender_code: '', phone: '', address: '', city: '' });
  const [consent, setConsent] = useState(false);
  const [visit, setVisit] = useState({ visit_type: 'outpatient', clinic_code: '', service_date: '', payer_code: 'UMUM' });
  const [busy, setBusy] = useState(false);
  const [ticket, setTicket] = useState(null);
  const [msg, setMsg] = useState('');
  const [scan, setScan] = useState(null);

  useEffect(() => { if (master && !visit.service_date) setVisit(v => ({ ...v, service_date: master.today })); }, [master, visit.service_date]);
  useEffect(() => { if (screen !== 'done') return; const t = setTimeout(reset, 90_000); return () => clearTimeout(t); }, [screen]);
  function reset() { setScreen('home'); setIdent({ id: '', birth_date: '' }); setFound(null); setTicket(null); setMsg(''); setConsent(false);
    setNewP({ nik: '', full_name: '', birth_date: '', gender_code: '', phone: '', address: '', city: '' }); setVisit({ visit_type: 'outpatient', clinic_code: '', service_date: master?.today || '', payer_code: 'UMUM' }); }

  async function identify(e) {
    e.preventDefault(); setBusy(true); setMsg('');
    try { setFound(await api('/api/reg/kiosk/identify', 'POST', ident)); setScreen('confirm'); }
    catch (err) { setMsg(err.message); }
    setBusy(false);
  }
  async function submit() {
    setBusy(true); setMsg('');
    try {
      const body = { channel: 'kiosk', ...visit, identity_method: found ? 'nik' : 'manual', ...(found ? { patient_id: found.patient_id, kiosk_token: found.token } : { patient: newP }) };
      const r = await api('/api/reg/register', 'POST', body);
      setTicket(r); setScreen('done');
    } catch (err) {
      const m = { DUP_NIK: 'NIK Anda sudah terdaftar. Silakan pilih "Pasien Lama".', POSSIBLE_DUP: 'Data Anda mirip pasien yang sudah terdaftar. Silakan ke loket pendaftaran untuk verifikasi.',
        DUP_REG: 'Anda sudah terdaftar di poliklinik ini pada tanggal tersebut.', NIK_MISMATCH: 'Tanggal lahir/jenis kelamin tidak sesuai NIK. Periksa kembali atau ke loket.', KIOSK_EXPIRED: 'Sesi habis. Silakan ulangi.' }[err.code];
      setMsg(m || err.message);
      if (err.code === 'KIOSK_EXPIRED') reset();
    }
    setBusy(false);
  }

  if (!master) return <p className="muted">Memuat…</p>;
  const clinics = master.clinics.filter(c => c.service_type === 'outpatient');
  const maxDate = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const back = to => <button className="kiosk-back" onClick={() => { setMsg(''); setScreen(to); }}><ChevronLeft size={22} /> Kembali</button>;

  return (
    <div className="kiosk">
      <header className="kiosk-top"><b>RSUD R.T. NOTOPURO SIDOARJO</b><span>Pendaftaran Mandiri</span></header>
      {msg && <div className="kiosk-msg" role="alert">{msg}</div>}

      {screen === 'home' && <div className="kiosk-body">
        <h1>Selamat Datang</h1><p className="kiosk-sub">Pendaftaran Pasien Mandiri</p>
        <div className="kiosk-tiles">
          <button className="kiosk-tile primary" onClick={() => setScreen('lama')}><Users size={44} aria-hidden="true" /><b>Pasien Lama</b><span>Pernah berobat</span></button>
          <button className="kiosk-tile" onClick={() => setScreen('baru')}><UserPlus size={44} aria-hidden="true" /><b>Pasien Baru</b><span>Belum pernah berobat</span></button>
        </div>
        <div className="kiosk-mini">
          <button onClick={() => { setVisit(v => ({ ...v, visit_type: 'outpatient' })); setScreen('lama'); }}><CalendarCheck size={26} aria-hidden="true" />Rawat Jalan</button>
          <button onClick={() => { setVisit(v => ({ ...v, visit_type: 'control' })); setScreen('lama'); }}><ClipboardCheck size={26} aria-hidden="true" />Kontrol</button>
          <button onClick={() => { setScreen('lama'); }}><CalendarClock size={26} aria-hidden="true" />Perjanjian Online</button>
        </div>
      </div>}

      {screen === 'lama' && <form className="kiosk-body" onSubmit={identify}>
        {back('home')}
        <h2>Identifikasi Pasien</h2>
        <label htmlFor="k-id">NIK atau Nomor Rekam Medis</label>
        <input id="k-id" className="kiosk-input" inputMode="text" autoComplete="off" value={ident.id} onChange={e => setIdent({ ...ident, id: e.target.value })} placeholder="16 digit NIK / RM-000123" autoFocus />
        <label htmlFor="k-dob">Tanggal lahir</label>
        <input id="k-dob" className="kiosk-input" type="date" value={ident.birth_date} onChange={e => setIdent({ ...ident, birth_date: e.target.value })} />
        <button type="button" className="kiosk-btn ghost" onClick={() => setScan('lama')}><Camera size={22} /> Scan KTP</button>
        <button className="kiosk-btn" disabled={busy || !ident.id || !ident.birth_date}><Search size={22} /> {busy ? 'Mencari…' : 'Cari Data Saya'}</button>
      </form>}

      {screen === 'confirm' && found && <div className="kiosk-body">
        {back('lama')}
        <h2>Konfirmasi Data</h2>
        <dl className="kiosk-kv">
          <dt>NIK</dt><dd>{found.display.nik_masked || '-'}</dd>
          <dt>Nama</dt><dd>{found.display.name}</dd>
          <dt>Tgl Lahir</dt><dd>{fmtDob(found.display.birth_date)}</dd>
          <dt>Jenis Kelamin</dt><dd>{GENDER_LABEL[found.display.gender_code]}</dd>
          <dt>No. RM</dt><dd>{rm7(found.display.mrn)}</dd>
        </dl>
        {found.display.ihs && <p className="kiosk-ok">✓ Data sesuai SATUSEHAT</p>}
        <div className="kiosk-row"><button className="kiosk-btn ghost" onClick={reset}>Bukan Saya</button><button className="kiosk-btn" onClick={() => setScreen('layanan')}>Data Benar</button></div>
      </div>}

      {screen === 'baru' && <div className="kiosk-body">
        {back('home')}
        <h2>Data Pasien Baru</h2>
        <button type="button" className="kiosk-btn ghost" style={{ marginTop: 0 }} onClick={() => setScan('baru')}><Camera size={22} /> Isi otomatis dari KTP</button>
        <PatientForm value={newP} onChange={setNewP} kiosk />
        <label className="rg-check"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /> Saya menyatakan data di atas benar dan setuju data digunakan untuk pelayanan kesehatan di RSUD R.T. Notopuro.</label>
        <p className="kiosk-hint">Data pasien baru akan diverifikasi petugas loket dengan KTP asli.</p>
        <button className="kiosk-btn" disabled={!consent || !newP.full_name || !newP.birth_date || !newP.gender_code || newP.nik.length !== 16} onClick={() => setScreen('layanan')}>Lanjut</button>
      </div>}

      {screen === 'layanan' && <div className="kiosk-body">
        {back(found ? 'confirm' : 'baru')}
        <h2>Pilih Layanan</h2>
        <label htmlFor="k-jenis">Jenis layanan</label>
        <select id="k-jenis" className="kiosk-input" value={visit.visit_type} onChange={e => setVisit({ ...visit, visit_type: e.target.value })}><option value="outpatient">Rawat Jalan</option><option value="control">Kontrol</option></select>
        <label htmlFor="k-poli">Poliklinik</label>
        <select id="k-poli" className="kiosk-input" value={visit.clinic_code} onChange={e => setVisit({ ...visit, clinic_code: e.target.value })}><option value="">— Pilih poliklinik —</option>{clinics.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}</select>
        <label htmlFor="k-tgl">Tanggal kunjungan</label>
        <input id="k-tgl" className="kiosk-input" type="date" min={master.today} max={maxDate} value={visit.service_date} onChange={e => setVisit({ ...visit, service_date: e.target.value })} />
        <label htmlFor="k-pj">Cara bayar</label>
        <select id="k-pj" className="kiosk-input" value={visit.payer_code} onChange={e => setVisit({ ...visit, payer_code: e.target.value })}>{master.payers.filter(p => !p.needs_referral).map(p => <option key={p.code} value={p.code}>{p.name}</option>)}</select>
        <p className="kiosk-hint">Pasien BPJS dengan rujukan silakan mendaftar di loket admisi.</p>
        <button className="kiosk-btn" disabled={busy || !visit.clinic_code} onClick={submit}>{busy ? 'Mendaftarkan…' : 'Daftar Sekarang'}</button>
      </div>}

      {scan && <KtpScanner title="Scan KTP Anda" confirmLabel="Data sudah benar" onClose={() => setScan(null)} onResult={f => {
        if (scan === 'lama') setIdent({ id: f.nik, birth_date: f.birth_date });
        else setNewP(x => ({ ...x, nik: f.nik, full_name: f.full_name, birth_date: f.birth_date, gender_code: f.gender_code, address: f.address, city: f.city }));
        setScan(null);
      }} />}
      {screen === 'done' && ticket && <div className="kiosk-body kiosk-done">
        <p>Nomor Antrean Anda</p>
        <div className="kiosk-num">{ticket.queue_number}</div>
        <p><b>{ticket.clinic}</b> · {fmtDob(ticket.service_date)}</p>
        <p className="kiosk-hint">No. RM {rm7(ticket.mrn)}{ticket.new_patient ? ' (baru — verifikasi identitas di loket)' : ''}</p>
        <div className="kiosk-row"><button className="kiosk-btn ghost" onClick={() => openPrint('bukti', ticket.registration_id)}>Cetak Bukti</button><button className="kiosk-btn" onClick={reset}>Selesai</button></div>
        <p className="kiosk-hint">Layar kembali ke awal otomatis.</p>
      </div>}
    </div>
  );
}
