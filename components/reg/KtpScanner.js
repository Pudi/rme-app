'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera, CheckCircle2, ImageUp, RefreshCw, ScanLine, SwitchCamera, UserCheck, X } from 'lucide-react';
import { api } from '@/lib/client';
import { LOW_CONF } from '@/lib/ktp-parse';
import { scanKtp } from '@/lib/ktp-ocr';
import { parseNik, GENDER_LABEL } from '@/lib/nik';
import { Modal } from '../ui';
import { rm7 } from '@/lib/mrn';

/* Scan e-KTP dengan kamera (FR-002): kamera → potong area kartu → OCR di browser (Tesseract, bahasa Indonesia)
   → kandidat data + confidence → dikoreksi & dikonfirmasi petugas/pasien. Foto tidak diunggah/disimpan. */

let workerP = null;
async function getWorker(onProgress) {
  if (!workerP) {
    workerP = (async () => {
      const { createWorker } = await import('tesseract.js');
      const w = await createWorker('ind', 1, {
        workerPath: '/ocr/worker.min.js', corePath: '/ocr', langPath: '/ocr', gzip: true, workerBlobURL: false,
        logger: m => workerP?.log?.(m),
      });
      await w.setParameters({ tessedit_pageseg_mode: '4', preserve_interword_spaces: '1' });
      return w;
    })();
    workerP.catch(() => { workerP = null; });
  }
  workerP.log = onProgress;
  return workerP;
}

// hentikan OCR yang sedang berjalan (tombol Batal) — worker dibuat ulang saat scan berikutnya
function killWorker() { const p = workerP; workerP = null; p?.then(w => w.terminate()).catch(() => {}); }

const CARD = 85.6 / 54; // rasio kartu ID-1 (KTP)

/* Pratinjau (JPEG kecil) dari area yang dipindai — hanya ditampilkan, tidak diunggah/disimpan */
function previewOf(src, r) {
  const c = document.createElement('canvas'); const k = Math.min(1, 900 / r.w);
  c.width = Math.round(r.w * k); c.height = Math.round(r.h * k);
  c.getContext('2d').drawImage(src, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

const CAM_ERR = {
  NotAllowedError: 'Izin kamera ditolak. Izinkan akses kamera untuk situs ini di pengaturan browser, lalu coba lagi.',
  NotFoundError: 'Kamera tidak ditemukan di perangkat ini. Gunakan ikon Unggah untuk memakai foto KTP.',
  NotReadableError: 'Kamera sedang dipakai aplikasi lain. Tutup aplikasi tersebut lalu coba lagi.',
  OverconstrainedError: 'Kamera tidak mendukung resolusi yang diminta.',
  SecurityError: 'Browser memblokir kamera pada halaman ini.',
};

const MPI_KEYS = ['nik', 'full_name', 'birth_date', 'gender_code', 'birth_place', 'address', 'city'];
// data pasien terdaftar menggantikan hasil OCR (isian kosong di MPI tetap memakai hasil scan)
const fromMpi = (f, c) => ({ ...f, nik: c.nik || f.nik, full_name: c.full_name || f.full_name, birth_date: c.birth_date || f.birth_date, gender_code: ['male', 'female'].includes(c.gender_code) ? c.gender_code : f.gender_code,
  birth_place: c.birth_place || f.birth_place, address: c.address || f.address, city: c.city || f.city });
const FIELDS = [['nik', 'NIK'], ['full_name', 'Nama'], ['birth_place', 'Tempat lahir'], ['birth_date', 'Tanggal lahir'], ['gender_code', 'Jenis kelamin'], ['address', 'Alamat'], ['city', 'Kab/Kota']];

/* mpi=true (petugas loket/IGD): hasil OCR dicocokkan ke data pasien terdaftar — NIK & nama menjadi acuan utama.
   Di anjungan mandiri tidak dipakai agar data pasien lain tidak tampil. */
export default function KtpScanner({ onClose, onResult, title = 'Scan KTP', confirmLabel = 'Gunakan data ini', mpi = false }) {
  const video = useRef(null);
  const stream = useRef(null);
  const fileRef = useRef(null);
  const frameRef = useRef(null);
  const [phase, setPhase] = useState('camera'); // camera | ocr | result
  const [camErr, setCamErr] = useState('');
  const [camReady, setCamReady] = useState(false);
  const [devices, setDevices] = useState([]);
  const [devIdx, setDevIdx] = useState(0);
  const [progress, setProgress] = useState({ status: '', p: 0 });
  const [shot, setShot] = useState(null);
  const [res, setRes] = useState(null);
  const [form, setForm] = useState(null);
  const [checked, setChecked] = useState(false);
  const [match, setMatch] = useState(null); // hasil pencocokan MPI
  const [from, setFrom] = useState(null);   // kandidat MPI yang datanya dipakai
  const runId = useRef(0);

  const stop = useCallback(() => { stream.current?.getTracks().forEach(t => t.stop()); stream.current = null; setCamReady(false); }, []);
  const start = useCallback(async (deviceId) => {
    stop(); setCamErr('');
    if (!window.isSecureContext) return setCamErr('Kamera hanya dapat dipakai pada koneksi aman (HTTPS).');
    if (!navigator.mediaDevices?.getUserMedia) return setCamErr('Browser ini tidak mendukung akses kamera. Gunakan ikon Unggah untuk memakai foto KTP.');
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: deviceId ? { deviceId: { exact: deviceId }, width: { ideal: 2560 }, height: { ideal: 1440 } } : { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } } });
      // fokus otomatis kontinu bila didukung (kamera HP sering terkunci fokus jauh)
      const track = s.getVideoTracks()[0]; const caps = track?.getCapabilities?.() || {};
      if (caps.focusMode?.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
      stream.current = s;
      if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => {}); }
      const list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
      setDevices(list); setCamReady(true);
    } catch (e) { setCamErr(CAM_ERR[e.name] || `Kamera tidak dapat dibuka (${e.name || e.message}).`); }
  }, [stop]);
  useEffect(() => { start(); getWorker(() => {}).catch(() => {}); return stop; }, [start, stop]);

  async function runOcr(src, cardRect, textRect, isUpload) {
    const my = ++runId.current;
    setShot(previewOf(src, cardRect)); setPhase('ocr'); setProgress({ status: 'Menyiapkan OCR…', p: 0 });
    setMatch(null); setFrom(null);
    stop();
    try {
      const stage = { text: 'Membaca teks KTP…', i: 1, n: 4 };
      const worker = await getWorker(m => setProgress(m.status === 'recognizing text'
        ? { status: stage.text, p: ((stage.i - 1) + (m.progress || 0)) / stage.n } : { status: 'Memuat mesin OCR (sekali per sesi)…', p: m.progress || 0 }));
      const r = await scanKtp(worker, src, textRect, { isUpload, onStage: (text, i, n) => Object.assign(stage, { text, i, n }) });
      if (my !== runId.current) return; // dibatalkan
      let fields = { ...r.fields }; let m = null;
      if (mpi && (fields.nik || fields.full_name)) {
        setProgress({ status: 'Mencocokkan dengan data pasien terdaftar…', p: 1 });
        m = await api('/api/reg/patients/ktp-match', 'POST', { nik: fields.nik, full_name: fields.full_name, birth_date: fields.birth_date }, { background: true }).catch(() => null);
        if (my !== runId.current) return;
        // NIK sama persis → data terdaftar menjadi acuan utama
        if (m?.match === 'nik' && m.candidates.length === 1) { fields = fromMpi(fields, m.candidates[0]); setFrom(m.candidates[0]); }
      }
      setMatch(m);
      try { if (localStorage.getItem('ktp-debug') === '1') window.__ktp = { passes: r.passes, rows: r.rows?.map(x => x.text), fields: r.fields }; } catch { /* abaikan */ }
      setRes(r); setForm(fields); setChecked(false); setPhase('result');
    } catch (e) {
      if (my !== runId.current) return;
      setPhase('camera'); setCamErr(`OCR gagal dijalankan: ${e.message || e}. Coba lagi atau ketik data manual.`); start(devices[devIdx]?.deviceId);
    }
  }
  function capture() {
    const v = video.current; if (!v?.videoWidth) return;
    const vw = v.videoWidth; const vh = v.videoHeight;
    // Petakan bingkai panduan (yang dilihat petugas) ke koordinat piksel video — pratinjau memakai object-fit: cover
    const box = v.getBoundingClientRect(); const fr = frameRef.current?.getBoundingClientRect();
    let card;
    if (fr && box.width) {
      const sc = Math.max(box.width / vw, box.height / vh); const ox = (box.width - vw * sc) / 2; const oy = (box.height - vh * sc) / 2;
      card = { x: (fr.left - box.left - ox) / sc, y: (fr.top - box.top - oy) / sc, w: fr.width / sc, h: fr.height / sc };
    } else { const w = vw * 0.88; card = { x: (vw - w) / 2, y: (vh - w / CARD) / 2, w, h: w / CARD }; }
    // longgarkan 6% (KTP jarang pas bingkai), jepit ke batas video; area teks = 78% kiri kartu (foto di kanan dibuang)
    const mx = card.w * 0.06, my = card.h * 0.06;
    const x0 = Math.max(0, card.x - mx), y0 = Math.max(0, card.y - my), x1 = Math.min(vw, card.x + card.w + mx), y1 = Math.min(vh, card.y + card.h + my);
    const cardRect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    const frozen = document.createElement('canvas'); frozen.width = vw; frozen.height = vh; frozen.getContext('2d').drawImage(v, 0, 0);
    runOcr(frozen, cardRect, { ...cardRect, w: Math.min(cardRect.w, (card.x + card.w * 0.78) - x0) }, false);
  }
  function onFile(e) {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(img.src); const r = { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight }; runOcr(img, r, r, true); };
    img.onerror = () => setCamErr('Berkas bukan gambar yang dapat dibaca.');
    img.src = URL.createObjectURL(f);
  }
  function cancelOcr() { runId.current++; killWorker(); setShot(null); setPhase('camera'); setCamErr(''); start(devices[devIdx]?.deviceId); getWorker(() => {}).catch(() => {}); }
  function applyMpi(c) { setForm(f => fromMpi(f, c)); setFrom(c); setChecked(false); }
  function retry() { setRes(null); setShot(null); setPhase('camera'); start(devices[devIdx]?.deviceId); }
  function switchCam() { const n = (devIdx + 1) % devices.length; setDevIdx(n); start(devices[n].deviceId); }

  const nik = form ? parseNik(form.nik) : null;
  const isMpi = k => from && MPI_KEYS.includes(k) && form[k] && form[k] === fromMpi({}, from)[k];
  const low = res ? FIELDS.filter(([k]) => form[k] && !isMpi(k) && res.confidence[k] < LOW_CONF).map(([, l]) => l) : [];
  const needsManual = res && (low.length > 0 || res.warnings.length > 0);

  return (
    <Modal title={title} onClose={() => { stop(); onClose(); }} footer={phase === 'result' ? <>
      <button className="btn" onClick={retry}><RefreshCw size={16} /> Scan ulang</button>
      <button className="btn primary" disabled={!nik?.valid || !form.full_name || !checked} onClick={() => { stop(); onResult(form, { confidence: res.confidence, lowFields: low, patient_id: from?.patient_id || null }); }}><CheckCircle2 size={16} /> {confirmLabel}</button>
    </> : phase === 'ocr' ? <button className="btn" onClick={cancelOcr}><X size={16} /> Batalkan pembacaan</button>
      : <button className="btn" onClick={() => { stop(); onClose(); }}>Batal</button>}>
      <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={onFile} />
      <div className="ktp-cam" hidden={phase !== 'camera'}>
        <video ref={video} playsInline muted autoPlay aria-label="Pratinjau kamera" />
        {camReady && <div ref={frameRef} className="ktp-frame" aria-hidden="true"><span>Posisikan KTP di dalam bingkai</span></div>}
        {!camReady && !camErr && <div className="ktp-cam-msg">Membuka kamera…</div>}
        {camErr && <div className="ktp-cam-msg err" role="alert"><AlertTriangle size={20} aria-hidden="true" /> {camErr}</div>}
      </div>
      {phase === 'camera' && <>
        <p className="muted small">Letakkan KTP di permukaan datar dengan cahaya cukup, hindari pantulan, isi bingkai penuh. Foto diproses di perangkat ini dan tidak disimpan.</p>
        <div className="ktp-actions ktp-ic">
          <button type="button" className="ktp-ib" onClick={() => fileRef.current?.click()} title="Unggah foto KTP" aria-label="Unggah foto KTP"><ImageUp size={22} /><small>Unggah</small></button>
          <button type="button" className="ktp-shutter" disabled={!camReady} onClick={capture} title="Ambil foto" aria-label="Ambil foto KTP"><span><Camera size={28} /></span></button>
          <button type="button" className="ktp-ib" disabled={devices.length < 2} onClick={switchCam} title={devices.length < 2 ? 'Hanya satu kamera' : 'Ganti kamera'} aria-label="Ganti kamera"><SwitchCamera size={22} /><small>Kamera</small></button>
        </div>
      </>}
      {phase === 'ocr' && <div className="ktp-ocr">
        <div className="ktp-shot">{shot && <img src={shot} alt="Foto KTP yang diambil" />}
          <button type="button" className="ktp-cancel" onClick={cancelOcr} title="Batalkan pembacaan KTP" aria-label="Batalkan pembacaan KTP"><X size={20} /></button></div>
        <div className="ktp-prog" role="status"><ScanLine size={18} aria-hidden="true" /> {progress.status}
          <div className="bar"><span style={{ width: `${Math.round((progress.p || 0) * 100)}%` }} /></div></div>
      </div>}
      {phase === 'result' && form && <div className="ktp-res">
        {shot && <img src={shot} alt="Foto KTP yang dibaca" />}
        <div>
          {match?.candidates?.length > 0 && <div className={`ktp-mpi ${match.match}`}>
            <p className="ktp-mpi-h"><UserCheck size={16} aria-hidden="true" /> {match.match === 'nik' ? 'Pasien sudah terdaftar — data utama diambil dari data terdaftar (NIK sama).'
              : match.match === 'nik_near' ? 'NIK hasil baca tidak ditemukan, tetapi ada pasien dengan NIK beda 1 digit (kemungkinan salah baca):'
              : 'NIK tidak ditemukan. Ada pasien terdaftar dengan nama mirip & tanggal lahir sama — cocokkan NIK pada KTP:'}</p>
            {match.candidates.map(c => <div key={c.patient_id} className={`ktp-mpi-c${from?.patient_id === c.patient_id ? ' on' : ''}`}>
              <div><b>{c.full_name}</b><small>{rm7(c.mrn) || c.temp_id} · lahir {c.birth_date} · {GENDER_LABEL[c.gender_code] || '-'}{c.nik ? ` · NIK ${c.nik}` : c.nik_masked ? ` · NIK ${c.nik_masked}` : ''}{c.name_score ? ` · kemiripan nama ${c.name_score}%` : ''}</small></div>
              {from?.patient_id === c.patient_id ? <span className="ktp-mpi-ok"><CheckCircle2 size={15} /> Dipakai</span>
                : <button type="button" className="btn sm" onClick={() => applyMpi(c)}>Pakai data ini</button>}
            </div>)}
            {from && match.match !== 'nik' && <button type="button" className="link" onClick={() => { setForm({ ...res.fields }); setFrom(null); }}>Kembalikan ke hasil scan</button>}
          </div>}
          {res.warnings.map(w => <p key={w} className="rg-warn"><AlertTriangle size={14} aria-hidden="true" /> {w}</p>)}
          {low.length > 0 && <p className="rg-warn"><AlertTriangle size={14} aria-hidden="true" /> Keyakinan OCR rendah pada: {low.join(', ')}. Cocokkan dengan KTP.</p>}
          <div className="rg-form">
            {FIELDS.map(([k, l]) => (
              <div key={k} className={`rg-field${k === 'address' ? ' wide' : ''}`}>
                <label htmlFor={`ktp-${k}`}>{l} {isMpi(k) ? <span className="conf mpi">terdaftar</span> : form[k] ? <span className={`conf ${res.confidence[k] < LOW_CONF ? 'low' : ''}`}>{res.confidence[k]}%</span> : <span className="conf low">tidak terbaca</span>}</label>
                {k === 'gender_code'
                  ? <select id={`ktp-${k}`} value={form[k]} onChange={e => setForm({ ...form, [k]: e.target.value })}><option value="">—</option><option value="female">{GENDER_LABEL.female}</option><option value="male">{GENDER_LABEL.male}</option></select>
                  : <input id={`ktp-${k}`} type={k === 'birth_date' ? 'date' : 'text'} inputMode={k === 'nik' ? 'numeric' : undefined} value={form[k]}
                    onChange={e => setForm({ ...form, [k]: k === 'nik' ? e.target.value.replace(/\D/g, '').slice(0, 16) : e.target.value })} aria-invalid={k === 'nik' && !nik.valid} />}
                {k === 'nik' && form.nik && !nik.valid && <p className="field-err">{nik.errors[0]}</p>}
              </div>))}
          </div>
          <label className="rg-check"><input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} /> Data di atas sudah saya cocokkan dengan KTP asli{needsManual ? ' — perhatikan field bertanda kuning' : ''}</label>
        </div>
      </div>}
    </Modal>
  );
}
