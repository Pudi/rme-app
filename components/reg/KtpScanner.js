'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera, CheckCircle2, ImageUp, RefreshCw, ScanLine, SwitchCamera } from 'lucide-react';
import { LOW_CONF } from '@/lib/ktp-parse';
import { scanKtp } from '@/lib/ktp-ocr';
import { parseNik, GENDER_LABEL } from '@/lib/nik';
import { Modal } from '../ui';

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
  NotFoundError: 'Kamera tidak ditemukan di perangkat ini. Gunakan "Unggah foto KTP".',
  NotReadableError: 'Kamera sedang dipakai aplikasi lain. Tutup aplikasi tersebut lalu coba lagi.',
  OverconstrainedError: 'Kamera tidak mendukung resolusi yang diminta.',
  SecurityError: 'Browser memblokir kamera pada halaman ini.',
};

const FIELDS = [['nik', 'NIK'], ['full_name', 'Nama'], ['birth_place', 'Tempat lahir'], ['birth_date', 'Tanggal lahir'], ['gender_code', 'Jenis kelamin'], ['address', 'Alamat'], ['city', 'Kab/Kota']];

export default function KtpScanner({ onClose, onResult, title = 'Scan KTP', confirmLabel = 'Gunakan data ini' }) {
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

  const stop = useCallback(() => { stream.current?.getTracks().forEach(t => t.stop()); stream.current = null; setCamReady(false); }, []);
  const start = useCallback(async (deviceId) => {
    stop(); setCamErr('');
    if (!window.isSecureContext) return setCamErr('Kamera hanya dapat dipakai pada koneksi aman (HTTPS).');
    if (!navigator.mediaDevices?.getUserMedia) return setCamErr('Browser ini tidak mendukung akses kamera. Gunakan "Unggah foto KTP".');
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
    setShot(previewOf(src, cardRect)); setPhase('ocr'); setProgress({ status: 'Menyiapkan OCR…', p: 0 });
    stop();
    try {
      const stage = { text: 'Membaca teks KTP…', i: 1, n: 4 };
      const worker = await getWorker(m => setProgress(m.status === 'recognizing text'
        ? { status: stage.text, p: ((stage.i - 1) + (m.progress || 0)) / stage.n } : { status: 'Memuat mesin OCR (sekali per sesi)…', p: m.progress || 0 }));
      const r = await scanKtp(worker, src, textRect, { isUpload, onStage: (text, i, n) => Object.assign(stage, { text, i, n }) });
      try { if (localStorage.getItem('ktp-debug') === '1') window.__ktp = { passes: r.passes, rows: r.rows?.map(x => x.text), fields: r.fields }; } catch { /* abaikan */ }
      setRes(r); setForm({ ...r.fields }); setChecked(false); setPhase('result');
    } catch (e) {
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
  function retry() { setRes(null); setShot(null); setPhase('camera'); start(devices[devIdx]?.deviceId); }
  function switchCam() { const n = (devIdx + 1) % devices.length; setDevIdx(n); start(devices[n].deviceId); }

  const nik = form ? parseNik(form.nik) : null;
  const low = res ? FIELDS.filter(([k]) => form[k] && res.confidence[k] < LOW_CONF).map(([, l]) => l) : [];
  const needsManual = res && (low.length > 0 || res.warnings.length > 0);

  return (
    <Modal title={title} onClose={() => { stop(); onClose(); }} footer={phase === 'result' ? <>
      <button className="btn" onClick={retry}><RefreshCw size={16} /> Scan ulang</button>
      <button className="btn primary" disabled={!nik?.valid || !form.full_name || !checked} onClick={() => { stop(); onResult(form, { confidence: res.confidence, lowFields: low }); }}><CheckCircle2 size={16} /> {confirmLabel}</button>
    </> : <button className="btn" onClick={() => { stop(); onClose(); }}>Batal</button>}>
      <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={onFile} />
      <div className="ktp-cam" hidden={phase !== 'camera'}>
        <video ref={video} playsInline muted autoPlay aria-label="Pratinjau kamera" />
        {camReady && <div ref={frameRef} className="ktp-frame" aria-hidden="true"><span>Posisikan KTP di dalam bingkai</span></div>}
        {!camReady && !camErr && <div className="ktp-cam-msg">Membuka kamera…</div>}
        {camErr && <div className="ktp-cam-msg err" role="alert"><AlertTriangle size={20} aria-hidden="true" /> {camErr}</div>}
      </div>
      {phase === 'camera' && <>
        <p className="muted small">Letakkan KTP di permukaan datar dengan cahaya cukup, hindari pantulan, isi bingkai penuh. Foto diproses di perangkat ini dan tidak disimpan.</p>
        <div className="ktp-actions">
          <button className="btn rg-go" disabled={!camReady} onClick={capture}><Camera size={18} /> Ambil Foto</button>
          {devices.length > 1 && <button className="btn" onClick={switchCam}><SwitchCamera size={16} /> Ganti kamera</button>}
          <button className="btn" onClick={() => fileRef.current?.click()}><ImageUp size={16} /> Unggah foto KTP</button>
        </div>
      </>}
      {phase === 'ocr' && <div className="ktp-ocr">
        {shot && <img src={shot} alt="Foto KTP yang diambil" />}
        <div className="ktp-prog" role="status"><ScanLine size={18} aria-hidden="true" /> {progress.status}
          <div className="bar"><span style={{ width: `${Math.round((progress.p || 0) * 100)}%` }} /></div></div>
      </div>}
      {phase === 'result' && form && <div className="ktp-res">
        {shot && <img src={shot} alt="Foto KTP yang dibaca" />}
        <div>
          {res.warnings.map(w => <p key={w} className="rg-warn"><AlertTriangle size={14} aria-hidden="true" /> {w}</p>)}
          {low.length > 0 && <p className="rg-warn"><AlertTriangle size={14} aria-hidden="true" /> Keyakinan OCR rendah pada: {low.join(', ')}. Cocokkan dengan KTP.</p>}
          <div className="rg-form">
            {FIELDS.map(([k, l]) => (
              <div key={k} className={`rg-field${k === 'address' ? ' wide' : ''}`}>
                <label htmlFor={`ktp-${k}`}>{l} {form[k] ? <span className={`conf ${res.confidence[k] < LOW_CONF ? 'low' : ''}`}>{res.confidence[k]}%</span> : <span className="conf low">tidak terbaca</span>}</label>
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
