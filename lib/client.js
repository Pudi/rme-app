// Utilitas sisi browser: panggilan API, WebAuthn, kamera & pengenal wajah

export async function api(url, method = 'GET', body) {
  const r = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(data.error || 'Terjadi kesalahan');
    e.status = r.status;
    e.data = data;
    throw e;
  }
  return data;
}

export const fmtTime = s => (s ? new Date(s).toLocaleString('id-ID') : '-');

/* Notifikasi login gagal: getaran + bunyi + notifikasi browser (toast ditampilkan pemanggil) */
export function failedLoginSignal(message) {
  navigator.vibrate?.([200, 100, 200]);
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'square'; o.frequency.value = 220; g.gain.value = 0.05;
    o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.25);
  } catch {}
  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification('RME: Login gagal', { body: message });
  }
}

/* ---------- WebAuthn (sidik jari / biometrik perangkat) ---------- */
const b64uToBuf = s =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), c => c.charCodeAt(0)).buffer;
const bufToB64u = b =>
  btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const webauthnSupported = () => typeof window !== 'undefined' && !!window.PublicKeyCredential && window.isSecureContext;

export async function webauthnRegister(label) {
  const { options, cid } = await api('/api/me/webauthn/register-options', 'POST');
  options.challenge = b64uToBuf(options.challenge);
  options.user.id = b64uToBuf(options.user.id);
  (options.excludeCredentials || []).forEach(c => { c.id = b64uToBuf(c.id); });
  const cred = await navigator.credentials.create({ publicKey: options });
  const r = cred.response;
  return api('/api/me/webauthn/register-verify', 'POST', {
    cid, label,
    response: {
      id: cred.id, rawId: bufToB64u(cred.rawId), type: cred.type,
      authenticatorAttachment: cred.authenticatorAttachment,
      clientExtensionResults: cred.getClientExtensionResults(),
      response: {
        clientDataJSON: bufToB64u(r.clientDataJSON),
        attestationObject: bufToB64u(r.attestationObject),
        transports: r.getTransports?.() || [],
      },
    },
  });
}

export async function webauthnLogin(username) {
  const { options, cid } = await api('/api/auth/webauthn/options', 'POST', { username });
  options.challenge = b64uToBuf(options.challenge);
  (options.allowCredentials || []).forEach(c => { c.id = b64uToBuf(c.id); });
  const cred = await navigator.credentials.get({ publicKey: options });
  const r = cred.response;
  return api('/api/auth/webauthn/verify', 'POST', {
    cid,
    response: {
      id: cred.id, rawId: bufToB64u(cred.rawId), type: cred.type,
      authenticatorAttachment: cred.authenticatorAttachment,
      clientExtensionResults: cred.getClientExtensionResults(),
      response: {
        clientDataJSON: bufToB64u(r.clientDataJSON),
        authenticatorData: bufToB64u(r.authenticatorData),
        signature: bufToB64u(r.signature),
        userHandle: r.userHandle ? bufToB64u(r.userHandle) : undefined,
      },
    },
  });
}

/* ---------- Wajah (kamera) ---------- */
let faceReady = null;
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* Pilih backend TensorFlow yang aman. Banyak GPU HP tidak mendukung tekstur float32
   sehingga jaringan pengenal wajah menghasilkan NaN; untuk perangkat seperti itu pakai CPU. */
async function pickBackend(fa, preferCpu = false) {
  const tf = fa.tf;
  const wantCpu = preferCpu || window.__RME_FORCE_CPU || !tf.ENV.getBool('WEBGL_RENDER_FLOAT32_CAPABLE');
  if (wantCpu && tf.getBackend() !== 'cpu') await tf.setBackend('cpu');
  await tf.ready();
}

// face-api dimuat dari /vendor (disalin saat build) hanya ketika fitur wajah dipakai.
// onStatus dipakai untuk menampilkan progres (unduhan model ±7 MB, sekali saja lalu di-cache).
export function loadFaceApi(onStatus) {
  if (!faceReady) {
    faceReady = (async () => {
      onStatus?.('Mengunduh pengenal wajah (±7 MB, sekali saja)…');
      if (!window.faceapi) {
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = '/vendor/face-api.js';
          s.onload = resolve;
          s.onerror = () => reject(new Error('Gagal memuat pengenal wajah. Periksa koneksi internet.'));
          document.head.append(s);
        });
      }
      const fa = window.faceapi;
      await pickBackend(fa);
      await Promise.all([
        fa.nets.tinyFaceDetector.loadFromUri('/models'),
        fa.nets.faceLandmark68TinyNet.loadFromUri('/models'),
        fa.nets.faceRecognitionNet.loadFromUri('/models'),
      ]).catch(() => { throw new Error('Gagal mengunduh model wajah. Periksa koneksi internet.'); });
    })();
    faceReady.catch(() => { faceReady = null; });
  } else {
    onStatus?.('Menyiapkan pengenal wajah…');
  }
  return faceReady;
}

function cameraError(e) {
  switch (e?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return new Error('Izin kamera ditolak. Di Chrome: ketuk ikon gembok di bilah alamat → Izin → Kamera → Izinkan, lalu coba lagi.');
    case 'NotFoundError':
    case 'OverconstrainedError':
      return new Error('Kamera depan tidak ditemukan di perangkat ini.');
    case 'NotReadableError':
    case 'AbortError':
      return new Error('Kamera sedang dipakai aplikasi lain. Tutup aplikasi tersebut lalu coba lagi.');
    default:
      return new Error(e?.message || 'Kamera tidak dapat dibuka.');
  }
}

export async function startCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
    throw new Error('Kamera memerlukan HTTPS atau localhost.');
  }
  // Jangan paksa rasio 4:3. Kamera depan HP umumnya portrait; memaksa 640x480 membuat gambar terpotong.
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 } }, audio: false });
  } catch (e) {
    if (e?.name !== 'OverconstrainedError') throw cameraError(e);
    try { stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); }
    catch (e2) { throw cameraError(e2); }
  }
  video.muted = true;
  video.setAttribute('playsinline', '');
  video.srcObject = stream;
  try { await video.play(); } catch {}
  // Tunggu sampai frame pertama tersedia (di HP bisa lebih lambat dari play())
  for (let i = 0; i < 50 && !(video.readyState >= 2 && video.videoWidth > 0); i++) await sleep(100);
  if (!video.videoWidth) { stream.getTracks().forEach(t => t.stop()); throw new Error('Kamera tidak mengirim gambar. Coba lagi.'); }
  return stream;
}
export const stopCamera = s => s?.getTracks().forEach(t => t.stop());

const validVector = d => d.length === 128 && d.every(Number.isFinite) && d.some(x => x !== 0);

// Deteksi satu wajah. Detektor kecil sensitif terhadap ukuran input, jadi coba beberapa ukuran.
async function detectOnce(fa, video) {
  for (const inputSize of [320, 224, 416]) {
    const det = await fa.detectSingleFace(video, new fa.TinyFaceDetectorOptions({ inputSize, scoreThreshold: 0.4 }))
      .withFaceLandmarks(true).withFaceDescriptor();
    if (det) return det;
  }
  return null;
}

/* Ambil beberapa sampel descriptor wajah. Mengembalikan { mean, samples }.
   - mean: rata-rata (dipakai untuk login)
   - samples: tiap sampel (disimpan saat pendaftaran agar pencocokan antar-perangkat lebih andal) */
export async function captureDescriptor(video, samples, setStatus, { timeoutMs = 25000 } = {}) {
  const fa = window.faceapi;
  const got = [];
  const start = Date.now();
  let switchedToCpu = false;
  setStatus?.('Mendeteksi wajah…');
  while (got.length < samples && Date.now() - start < timeoutMs) {
    let det = null;
    try { det = await detectOnce(fa, video); }
    catch (e) {
      // Error WebGL di sebagian HP: pindah ke CPU sekali lalu lanjut
      if (!switchedToCpu && fa.tf.getBackend() !== 'cpu') { switchedToCpu = true; await pickBackend(fa, true); continue; }
      throw new Error('Pengenal wajah gagal berjalan di perangkat ini.');
    }
    if (det) {
      const d = Array.from(det.descriptor);
      if (!validVector(d)) {
        if (!switchedToCpu && fa.tf.getBackend() !== 'cpu') { switchedToCpu = true; await pickBackend(fa, true); continue; }
      } else {
        got.push(d);
        setStatus?.(`Memindai wajah… ${got.length}/${samples}`);
      }
    } else {
      setStatus?.('Wajah belum terdeteksi — posisikan wajah di dalam lingkaran, cukup cahaya');
    }
    await sleep(150); // beri jeda agar UI tetap responsif
  }
  if (got.length < samples) {
    throw new Error('Wajah tidak terdeteksi. Pastikan wajah terlihat utuh di dalam lingkaran dan pencahayaan cukup, lalu coba lagi.');
  }
  const mean = got[0].map((_, i) => got.reduce((s, d) => s + d[i], 0) / got.length);
  return { mean, samples: got };
}
