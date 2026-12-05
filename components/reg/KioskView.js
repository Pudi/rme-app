'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Accessibility, Activity, Baby, BadgeCheck, Bone, Brain, CalendarCheck, CalendarClock, Camera, ChevronLeft, ChevronRight, ClipboardCheck, Crown, Droplet, Ear, Eye, Heart, Printer, Scissors, Search, ShieldCheck, Smile, Stethoscope, UserPlus, UserRound, Users, Wind } from 'lucide-react';
import { api } from '@/lib/client';
import { GENDER_LABEL } from '@/lib/nik';
import { PatientForm, fmtDob, openPrint, useRegMaster } from './common';
import KtpScanner from './KtpScanner';
import { rm7 } from '@/lib/mrn';

/* Pendaftaran Mandiri (kiosk/web): pasien lama = NIK/No.RM + tanggal lahir (dua faktor), data tersamarkan.
   Pasien baru tercatat "menunggu verifikasi loket". Layar kembali ke awal otomatis setelah selesai / tidak ada aktivitas. */
const DONE_SEC = 90;      // layar nomor antrean
const IDLE_SEC = 180;     // tanpa aktivitas di tengah alur → kembali ke awal (privasi)
const EMPTY_P = { nik: '', full_name: '', birth_date: '', gender_code: '', phone: '', address: '', city: '' };
const STEPS = { lama: ['Identitas', 'Konfirmasi', 'Layanan', 'Selesai'], baru: ['Data diri', 'Layanan', 'Selesai'] };
const STEP_OF = { lama: { lama: 0, confirm: 1, layanan: 2, done: 3 }, baru: { baru: 0, layanan: 1, done: 2 } };
const POLI_ICON = [[/jantung/i, Heart], [/anak/i, Baby], [/mata/i, Eye], [/saraf|jiwa/i, Brain], [/ortho/i, Bone], [/tht/i, Ear], [/gigi/i, Smile], [/paru/i, Wind], [/bedah|urolog/i, Scissors], [/kandungan|kebidanan/i, Droplet], [/rehab/i, Accessibility], [/kulit/i, Activity]];
const poliIcon = n => POLI_ICON.find(([r]) => r.test(n))?.[1] || Stethoscope;
const greet = h => (h < 11 ? 'Selamat Pagi' : h < 15 ? 'Selamat Siang' : h < 18 ? 'Selamat Sore' : 'Selamat Malam');
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const idKind = v => { const d = v.replace(/\D/g, ''); if (!v) return null; if (/^\d+$/.test(v) && d.length === 16) return ['ok', 'Format NIK sesuai (16 digit)']; if (/^\d+$/.test(v) && d.length > 7) return ['warn', `NIK ${d.length}/16 digit`]; return ['info', 'Dibaca sebagai Nomor Rekam Medis']; };

function Clock() {
  const [now, setNow] = useState(null);
  useEffect(() => { setNow(new Date()); const t = setInterval(() => setNow(new Date()), 15_000); return () => clearInterval(t); }, []);
  if (!now) return null;
  return <span className="kq-clock"><b>{now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</b><small>{now.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</small></span>;
}

export default function KioskView() {
  const master = useRegMaster();
  const [screen, setScreen] = useState('home');
  const [flow, setFlow] = useState(null);       // 'lama' | 'baru'
  const [dir, setDir] = useState('fwd');
  const [ident, setIdent] = useState({ id: '', birth_date: '' });
  const [found, setFound] = useState(null);
  const [newP, setNewP] = useState(EMPTY_P);
  const [consent, setConsent] = useState(false);
  const [visit, setVisit] = useState({ visit_type: 'outpatient', clinic_code: '', service_date: '', payer_code: 'UMUM' });
  const [busy, setBusy] = useState(false);
  const [ticket, setTicket] = useState(null);
  const [msg, setMsg] = useState('');
  const [msgKey, setMsgKey] = useState(0);
  const [scan, setScan] = useState(null);
  const [poliQ, setPoliQ] = useState('');
  const [poliKind, setPoliKind] = useState('reg');
  const [left, setLeft] = useState(DONE_SEC);
  const [hour, setHour] = useState(8);
  const last = useRef(0);

  useEffect(() => { setHour(new Date().getHours()); }, []);
  useEffect(() => { if (master && !visit.service_date) setVisit(v => ({ ...v, service_date: master.today })); }, [master, visit.service_date]);
  // Hitung mundur layar selesai
  useEffect(() => {
    if (screen !== 'done') return;
    setLeft(DONE_SEC);
    const t = setInterval(() => setLeft(s => { if (s <= 1) { clearInterval(t); reset(); return DONE_SEC; } return s - 1; }), 1000);
    return () => clearInterval(t);
  }, [screen]); // eslint-disable-line react-hooks/exhaustive-deps
  // Tanpa aktivitas di tengah alur → kembali ke awal
  useEffect(() => {
    if (screen === 'home' || screen === 'done') return;
    last.current = Date.now();
    const touch = () => { last.current = Date.now(); };
    const ev = ['pointerdown', 'keydown'];
    ev.forEach(e => window.addEventListener(e, touch));
    const t = setInterval(() => { if (!scan && Date.now() - last.current > IDLE_SEC * 1000) reset(); }, 5000);
    return () => { ev.forEach(e => window.removeEventListener(e, touch)); clearInterval(t); };
  }, [screen, scan]); // eslint-disable-line react-hooks/exhaustive-deps

  function go(to, d = 'fwd') { setDir(d); setMsg(''); setScreen(to); if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' }); }
  function fail(m) { setMsg(m); setMsgKey(k => k + 1); }
  function reset() {
    setDir('back'); setScreen('home'); setFlow(null); setIdent({ id: '', birth_date: '' }); setFound(null); setTicket(null); setMsg(''); setConsent(false); setPoliQ('');
    setNewP(EMPTY_P); setVisit({ visit_type: 'outpatient', clinic_code: '', service_date: master?.today || '', payer_code: 'UMUM' });
  }
  const start = (f, vt) => { setFlow(f); if (vt) setVisit(v => ({ ...v, visit_type: vt })); go(f); };

  async function identify(e) {
    e.preventDefault(); setBusy(true); setMsg('');
    try { setFound(await api('/api/reg/kiosk/identify', 'POST', ident)); go('confirm'); }
    catch (err) { fail(err.message); }
    setBusy(false);
  }
  async function submit() {
    setBusy(true); setMsg('');
    try {
      const body = { channel: 'kiosk', ...visit, identity_method: found ? 'nik' : 'manual', ...(found ? { patient_id: found.patient_id, kiosk_token: found.token } : { patient: newP }) };
      const r = await api('/api/reg/register', 'POST', body);
      setTicket(r); go('done');
    } catch (err) {
      const m = { DUP_NIK: 'NIK Anda sudah terdaftar. Silakan pilih "Pasien Lama".', POSSIBLE_DUP: 'Data Anda mirip pasien yang sudah terdaftar. Silakan ke loket pendaftaran untuk verifikasi.',
        DUP_REG: 'Anda sudah terdaftar di poliklinik ini pada tanggal tersebut.', NIK_MISMATCH: 'Tanggal lahir/jenis kelamin tidak sesuai NIK. Periksa kembali atau ke loket.', KIOSK_EXPIRED: 'Sesi habis. Silakan ulangi.' }[err.code];
      fail(m || err.message);
      if (err.code === 'KIOSK_EXPIRED') reset();
    }
    setBusy(false);
  }

  const clinics = useMemo(() => (master?.clinics || []).filter(c => c.service_type === 'outpatient'), [master]);
  const hasExec = clinics.some(c => /eksekutif/i.test(c.name));
  const poliList = clinics.filter(c => (!hasExec || (poliKind === 'exec') === /eksekutif/i.test(c.name)) && (!poliQ || c.name.toLowerCase().includes(poliQ.toLowerCase())));
  if (!master) return <div className="kq kq-loading"><span className="kq-spin" /> Memuat…</div>;

  const today = master.today;
  const maxDate = addDays(today, 30);
  const steps = flow ? STEPS[flow] : null;
  const stepIdx = flow ? STEP_OF[flow][screen] ?? -1 : -1;
  const back = to => <button type="button" className="kq-back" onClick={() => go(to, 'back')}><ChevronLeft size={22} /> Kembali</button>;
  const kind = idKind(ident.id);
  const clinicName = clinics.find(c => c.code === visit.clinic_code)?.name;
  const dateChips = [[today, 'Hari ini'], [addDays(today, 1), 'Besok'], [addDays(today, 2), 'Lusa']];

  return (
    <div className="kq">
      <header className="kq-top">
        <i className="kq-blob b1" /><i className="kq-blob b2" /><i className="kq-blob b3" />
        <div className="kq-brand"><span className="kq-logo"><Heart size={20} /></span><span><b>RSUD R.T. NOTOPURO</b><small>Pendaftaran Mandiri</small></span></div>
        <Clock />
      </header>

      {steps && stepIdx >= 0 && <nav className="kq-steps" aria-label="Langkah pendaftaran">
        <div className="kq-bar"><i style={{ width: `${(stepIdx / (steps.length - 1)) * 100}%` }} /></div>
        <ol>{steps.map((s, i) => <li key={s} className={i < stepIdx || screen === 'done' ? 'done' : i === stepIdx ? 'on' : ''}><span>{i < stepIdx || screen === 'done' ? '✓' : i + 1}</span><small>{s}</small></li>)}</ol>
      </nav>}

      {msg && <div key={msgKey} className="kq-msg" role="alert">{msg}</div>}

      <div key={screen} className={`kq-body kq-${dir}`}>
        {screen === 'home' && <>
          <div className="kq-hero"><span className="kq-wave" aria-hidden="true">👋</span><h1>{greet(hour)}</h1><p>Silakan pilih jenis pasien untuk mulai mendaftar</p></div>
          <div className="kq-tiles">
            <button className="kq-tile primary" style={{ '--d': 0 }} onClick={() => start('lama')}>
              <span className="kq-ico"><Users size={40} aria-hidden="true" /></span><b>Pasien Lama</b><span>Sudah pernah berobat di sini</span><ChevronRight className="kq-go" size={26} aria-hidden="true" /></button>
            <button className="kq-tile" style={{ '--d': 1 }} onClick={() => start('baru')}>
              <span className="kq-ico"><UserPlus size={40} aria-hidden="true" /></span><b>Pasien Baru</b><span>Pertama kali berobat</span><ChevronRight className="kq-go" size={26} aria-hidden="true" /></button>
          </div>
          <p className="kq-or"><span>atau langsung pilih</span></p>
          <div className="kq-mini">
            {[[CalendarCheck, 'Rawat Jalan', 'outpatient'], [ClipboardCheck, 'Kontrol', 'control'], [CalendarClock, 'Perjanjian Online', null]].map(([I, l, vt], i) =>
              <button key={l} style={{ '--d': i + 2 }} onClick={() => start('lama', vt)}><span><I size={24} aria-hidden="true" /></span>{l}</button>)}
          </div>
          <p className="kq-note"><ShieldCheck size={15} /> Data Anda dilindungi & hanya ditampilkan tersamar</p>
        </>}

        {screen === 'lama' && <form className="kq-form" onSubmit={identify}>
          {back('home')}
          <h2>Identifikasi Pasien</h2><p className="kq-lead">Masukkan NIK atau No. RM beserta tanggal lahir Anda.</p>
          <button type="button" className="kq-scan" onClick={() => setScan('lama')}><span><Camera size={26} /></span><b>Scan KTP</b><small>Lebih cepat — arahkan KTP ke kamera</small><ChevronRight size={22} /></button>
          <p className="kq-or"><span>atau ketik manual</span></p>
          <label htmlFor="k-id">NIK atau Nomor Rekam Medis</label>
          <div className={`kq-field ${kind ? `k-${kind[0]}` : ''}`}><UserRound size={20} aria-hidden="true" />
            <input id="k-id" className="kiosk-input" inputMode="numeric" autoComplete="off" value={ident.id} onChange={e => setIdent({ ...ident, id: e.target.value.trim() })} placeholder="16 digit NIK / 7 digit No. RM" autoFocus /></div>
          {kind && <small className={`kq-hint k-${kind[0]}`}>{kind[1]}</small>}
          <label htmlFor="k-dob">Tanggal lahir</label>
          <div className="kq-field"><CalendarCheck size={20} aria-hidden="true" /><input id="k-dob" className="kiosk-input" type="date" max={today} value={ident.birth_date} onChange={e => setIdent({ ...ident, birth_date: e.target.value })} /></div>
          <button className="kq-btn" disabled={busy || !ident.id || !ident.birth_date}>{busy ? <><span className="kq-spin" /> Mencari data…</> : <><Search size={22} /> Cari Data Saya</>}</button>
        </form>}

        {screen === 'confirm' && found && <>
          {back('lama')}
          <h2>Apakah ini data Anda?</h2>
          <div className="kq-card">
            <div className="kq-card-h"><span className={`kq-av g-${found.display.gender_code}`}><UserRound size={30} /></span>
              <div><b>{found.display.name}</b><small>No. RM <span className="kq-rm">{rm7(found.display.mrn)}</span></small></div>
              {found.display.ihs && <span className="kq-badge"><BadgeCheck size={16} /> SATUSEHAT</span>}</div>
            <dl className="kq-kv">
              <div><dt>NIK</dt><dd>{found.display.nik_masked || '-'}</dd></div>
              <div><dt>Tanggal lahir</dt><dd>{fmtDob(found.display.birth_date)}</dd></div>
              <div><dt>Jenis kelamin</dt><dd>{GENDER_LABEL[found.display.gender_code]}</dd></div>
            </dl>
          </div>
          <div className="kq-row"><button className="kq-btn ghost" onClick={reset}>Bukan Saya</button><button className="kq-btn" onClick={() => go('layanan')}><BadgeCheck size={22} /> Ya, Data Benar</button></div>
        </>}

        {screen === 'baru' && <>
          {back('home')}
          <h2>Data Pasien Baru</h2><p className="kq-lead">Isi sesuai KTP. Data akan diverifikasi petugas loket.</p>
          <button type="button" className="kq-scan" onClick={() => setScan('baru')}><span><Camera size={26} /></span><b>Isi otomatis dari KTP</b><small>Foto KTP, data terisi sendiri</small><ChevronRight size={22} /></button>
          <div className="kq-panel"><PatientForm value={newP} onChange={setNewP} kiosk /></div>
          <label className={`kq-consent ${consent ? 'on' : ''}`}><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} />
            <span>Saya menyatakan data di atas benar dan setuju data digunakan untuk pelayanan kesehatan di RSUD R.T. Notopuro.</span></label>
          <button className="kq-btn" disabled={!consent || !newP.full_name || !newP.birth_date || !newP.gender_code || newP.nik.length !== 16} onClick={() => go('layanan')}>Lanjut <ChevronRight size={22} /></button>
        </>}

        {screen === 'layanan' && <>
          {back(found ? 'confirm' : 'baru')}
          <h2>Pilih Layanan</h2>
          <div className="kq-group"><span className="kq-gl">Jenis layanan</span>
            <div className="kq-choice c2">{[['outpatient', 'Rawat Jalan', CalendarCheck], ['control', 'Kontrol', ClipboardCheck]].map(([k, l, I]) =>
              <button key={k} type="button" className={visit.visit_type === k ? 'on' : ''} aria-pressed={visit.visit_type === k} onClick={() => setVisit({ ...visit, visit_type: k })}><I size={22} /> {l}</button>)}</div></div>

          <div className="kq-group"><span className="kq-gl">Poliklinik {clinicName && <em>· {clinicName}</em>}</span>
            <div className="kq-poli-tools">
              <div className="kq-field sm"><Search size={18} aria-hidden="true" /><input value={poliQ} onChange={e => setPoliQ(e.target.value)} placeholder="Cari poliklinik…" aria-label="Cari poliklinik" /></div>
              {hasExec && <div className="kq-choice c2 sm">{[['reg', 'Reguler', Stethoscope], ['exec', 'Eksekutif', Crown]].map(([k, l, I]) => <button key={k} type="button" className={poliKind === k ? 'on' : ''} onClick={() => setPoliKind(k)}><I size={16} /> {l}</button>)}</div>}
            </div>
            <div className="kq-poli">{poliList.map((c, i) => { const I = poliIcon(c.name); return (
              <button key={c.code} type="button" style={{ '--d': Math.min(i, 14) }} className={visit.clinic_code === c.code ? 'on' : ''} aria-pressed={visit.clinic_code === c.code} onClick={() => setVisit({ ...visit, clinic_code: c.code })}>
                <span><I size={22} /></span>{c.name.replace(/^Eksekutif\s+/i, '')}</button>); })}
              {!poliList.length && <p className="kq-lead">Poliklinik tidak ditemukan.</p>}</div></div>

          <div className="kq-group"><span className="kq-gl">Tanggal kunjungan</span>
            <div className="kq-choice c4">{dateChips.map(([d, l]) => <button key={d} type="button" className={visit.service_date === d ? 'on' : ''} onClick={() => setVisit({ ...visit, service_date: d })}><b>{l}</b><small>{new Date(`${d}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' })}</small></button>)}
              <label className={`kq-date ${dateChips.some(([d]) => d === visit.service_date) ? '' : 'on'}`}><b>Tanggal lain</b><input type="date" min={today} max={maxDate} value={visit.service_date} onChange={e => setVisit({ ...visit, service_date: e.target.value })} aria-label="Pilih tanggal lain" /></label></div></div>

          <div className="kq-group"><span className="kq-gl">Cara bayar</span>
            <div className="kq-choice wrap">{master.payers.filter(p => !p.needs_referral).map(p => <button key={p.code} type="button" className={visit.payer_code === p.code ? 'on' : ''} onClick={() => setVisit({ ...visit, payer_code: p.code })}>{p.name}</button>)}</div>
            <small className="kq-hint">Pasien BPJS dengan rujukan silakan mendaftar di loket admisi.</small></div>

          <div className="kq-sticky"><button className="kq-btn" disabled={busy || !visit.clinic_code} onClick={submit}>{busy ? <><span className="kq-spin" /> Mendaftarkan…</> : !visit.clinic_code ? 'Pilih poliklinik dulu' : <>Daftar Sekarang <ChevronRight size={22} /></>}</button></div>
        </>}

        {screen === 'done' && ticket && <div className="kq-done">
          <div className="kq-confetti" aria-hidden="true">{Array.from({ length: 18 }, (_, i) => <i key={i} style={{ '--i': i }} />)}</div>
          <svg className="kq-check" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24" /><path d="M15 27l7 7 15-15" /></svg>
          <h2>Pendaftaran Berhasil</h2>
          <div className="kq-ticket"><small>Nomor Antrean Anda</small><div className="kq-num">{ticket.queue_number}</div>
            <p><b>{ticket.clinic}</b></p><p>{fmtDob(ticket.service_date)}</p>
            <p className="kq-rmline">No. RM <span className="kq-rm">{rm7(ticket.mrn)}</span>{ticket.new_patient && <em> · pasien baru, verifikasi KTP di loket</em>}</p></div>
          <div className="kq-row"><button className="kq-btn ghost" onClick={() => openPrint('bukti', ticket.registration_id)}><Printer size={22} /> Cetak Bukti</button><button className="kq-btn" onClick={reset}>Selesai</button></div>
          <div className="kq-timer"><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="16" /><circle cx="18" cy="18" r="16" pathLength="100" style={{ strokeDashoffset: 100 - (left / DONE_SEC) * 100 }} /></svg><span>Layar kembali ke awal dalam <b>{left}</b> detik</span></div>
        </div>}
      </div>

      {scan && <KtpScanner title="Scan KTP Anda" confirmLabel="Data sudah benar" onClose={() => setScan(null)} onResult={f => {
        if (scan === 'lama') setIdent({ id: f.nik, birth_date: f.birth_date });
        else setNewP(x => ({ ...x, nik: f.nik, full_name: f.full_name, birth_date: f.birth_date, gender_code: f.gender_code, address: f.address, city: f.city }));
        setScan(null);
      }} />}
    </div>
  );
}
