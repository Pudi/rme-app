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
// face-api dimuat dari /vendor (disalin saat build) hanya ketika fitur wajah dipakai
export function loadFaceApi() {
  if (!faceReady) {
    faceReady = new Promise((resolve, reject) => {
      if (window.faceapi) return resolve();
      const s = document.createElement('script');
      s.src = '/vendor/face-api.js';
      s.onload = resolve;
      s.onerror = () => reject(new Error('Gagal memuat pengenal wajah.'));
      document.head.append(s);
    }).then(() => Promise.all([
      window.faceapi.nets.tinyFaceDetector.loadFromUri('/models'),
      window.faceapi.nets.faceLandmark68TinyNet.loadFromUri('/models'),
      window.faceapi.nets.faceRecognitionNet.loadFromUri('/models'),
    ]));
    faceReady.catch(() => { faceReady = null; });
  }
  return faceReady;
}

export async function startCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
    throw new Error('Kamera memerlukan HTTPS atau localhost.');
  }
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 }, audio: false });
  video.srcObject = stream;
  await video.play();
  return stream;
}
export const stopCamera = s => s?.getTracks().forEach(t => t.stop());

// Rata-rata beberapa frame supaya hasil lebih stabil
export async function captureDescriptor(video, samples, setStatus) {
  const fa = window.faceapi;
  const opts = new fa.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });
  const got = [];
  for (let tries = 0; got.length < samples && tries < 60; tries++) {
    const det = await fa.detectSingleFace(video, opts).withFaceLandmarks(true).withFaceDescriptor();
    if (det) { got.push(Array.from(det.descriptor)); setStatus?.(`Memindai wajah… ${got.length}/${samples}`); }
    else setStatus?.('Wajah belum terdeteksi — hadapkan wajah ke kamera');
    await new Promise(r => setTimeout(r, 250));
  }
  if (got.length < samples) throw new Error('Wajah tidak terdeteksi. Pastikan pencahayaan cukup.');
  return got[0].map((_, i) => got.reduce((s, d) => s + d[i], 0) / got.length);
}
