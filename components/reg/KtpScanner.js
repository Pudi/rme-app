'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera, CheckCircle2, ImageUp, RefreshCw, ScanLine, SwitchCamera } from 'lucide-react';
import { parseKtp, LOW_CONF } from '@/lib/ktp-parse';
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

/* Potong area kartu dari sumber (video/gambar) → kanvas skala abu-abu dengan kontras ditingkatkan */
function prepare(src, sw, sh, frame) {
  const fx = frame ? frame.x * sw : 0; const fy = frame ? frame.y * sh : 0;
  const fw = frame ? frame.w * sw : sw; const fh = frame ? frame.h * sh : sh;
  const preview = document.createElement('canvas');
  preview.width = Math.round(fw); preview.height = Math.round(fh);
  preview.getContext('2d').drawImage(src, fx, fy, fw, fh, 0, 0, preview.width, preview.height);
  // OCR: bagian teks (kiri ±72%, foto di kanan dibuang), lebar 2000px
  const tw = fw * 0.72;
  const W = 2000; const H = Math.round(W * fh / tw);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, fx, fy, tw, fh, 0, 0, W, H);
  const img = g.getImageData(0, 0, W, H); const d = img.data;
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) { const y = (d[i] * 0.45 + d[i + 1] * 0.4 + d[i + 2] * 0.15) | 0; d[i] = y; hist[y]++; }
  const total = W * H; let lo = 0; let hi = 255; let acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > total * 0.02) { lo = v; break; } }
  acc = 0; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > total * 0.02) { hi = v; break; } }
  const k = 255 / Math.max(1, hi - lo);
  for (let i = 0; i < d.length; i += 4) { const y = Math.max(0, Math.min(255, (d[i] - lo) * k)); d[i] = d[i + 1] = d[i + 2] = y; }
  g.putImageData(img, 0, 0);
  return { ocr: c, preview: preview.toDataURL('image/jpeg', 0.85) };
}

function linesOf(data) {
  const out = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) out.push({ text: l.text, confidence: Math.round(l.confidence) });
  if (!out.length && data.text) return data.text.split('\n').map(t => ({ text: t, confidence: Math.round(data.confidence || 60) }));
  return out;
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
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: deviceId ? { deviceId: { exact: deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } } : { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      stream.current = s;
      if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => {}); }
      const list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
      setDevices(list); setCamReady(true);
    } catch (e) { setCamErr(CAM_ERR[e.name] || `Kamera tidak dapat dibuka (${e.name || e.message}).`); }
  }, [stop]);
  useEffect(() => { start(); getWorker(() => {}).catch(() => {}); return stop; }, [start, stop]);

  async function runOcr(src, w, h, frame) {
    const { ocr, preview } = prepare(src, w, h, frame);
    setShot(preview); setPhase('ocr'); setProgress({ status: 'Menyiapkan OCR…', p: 0 });
    stop();
    try {
      const worker = await getWorker(m => setProgress({ status: m.status === 'recognizing text' ? 'Membaca teks KTP…' : 'Memuat mesin OCR (sekali per sesi)…', p: m.progress || 0 }));
      const { data } = await worker.recognize(ocr, {}, { blocks: true, text: true });
      const r = parseKtp(linesOf(data));
      setRes(r); setForm({ ...r.fields }); setChecked(false); setPhase('result');
    } catch (e) {
      setPhase('camera'); setCamErr(`OCR gagal dijalankan: ${e.message || e}. Coba lagi atau ketik data manual.`); start(devices[devIdx]?.deviceId);
    }
  }
  function capture() {
    const v = video.current; if (!v?.videoWidth) return;
    // bingkai panduan: lebar 88% tampilan, rasio KTP, di tengah
    const vw = v.videoWidth; const vh = v.videoHeight;
    let w = 0.88; let h = (w * vw / CARD) / vh;
    if (h > 0.9) { h = 0.9; w = (h * vh * CARD) / vw; }
    runOcr(v, vw, vh, { x: (1 - w) / 2, y: (1 - h) / 2, w, h });
  }
  function onFile(e) {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(img.src); runOcr(img, img.naturalWidth, img.naturalHeight, null); };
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
        {camReady && <div className="ktp-frame" aria-hidden="true"><span>Posisikan KTP di dalam bingkai</span></div>}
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
