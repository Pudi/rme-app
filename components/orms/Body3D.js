'use client';
/* Peta anatomi 3D generik (Blueprint ORMS v2.0 bab 15) — model tubuh utuh berlapis (kulit, organ, tulang) yang dibangun
   secara prosedural; jenis kelamin model mengikuti identitas pasien. three.js dimuat saat runtime dari CDN (bukan dependensi npm).
   Koordinat: sumbu y ke atas, pasien menghadap +z (anterior). Sisi KANAN pasien = x negatif. Ilustrasi standar, bukan citra pasien. */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';

const SRC = ['https://cdn.jsdelivr.net/npm/three@0.149.0/build/three.min.js', 'https://unpkg.com/three@0.149.0/build/three.min.js'];
let loading = null;
export function loadThree() {
  if (typeof window === 'undefined') return Promise.reject(new Error('Tidak tersedia di server.'));
  if (window.THREE?.REVISION) return Promise.resolve(window.THREE);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    let i = 0;
    const next = () => {
      if (i >= SRC.length) { loading = null; reject(new Error('Pustaka 3D gagal dimuat. Periksa koneksi internet, lalu coba lagi.')); return; }
      const s = document.createElement('script'); s.src = SRC[i++]; s.async = true; s.crossOrigin = 'anonymous';
      s.onload = () => (window.THREE?.REVISION ? resolve(window.THREE) : next());
      s.onerror = () => { s.remove(); next(); };
      document.head.appendChild(s);
    };
    next();
  });
  return loading;
}

export const SIDE = { RIGHT: 'KANAN', LEFT: 'KIRI', MIDLINE: 'TENGAH' };
export const sideOf = x => (x < -0.012 ? 'RIGHT' : x > 0.012 ? 'LEFT' : 'MIDLINE');
const CENTER_Y = 0.95;
export const VIEWS = { anterior: [0, 0.06], posterior: [Math.PI, 0.06], right: [-Math.PI / 2, 0.06], left: [Math.PI / 2, 0.06] };

/* ---------- Model ---------- */
function buildBody(T, sex) {
  const F = sex === 'female';
  const root = new T.Group();
  const layers = { skin: [], organ: [], bone: [] };
  const skinMat = new T.MeshStandardMaterial({ color: 0xd9a585, roughness: 0.72, metalness: 0, transparent: true, opacity: 1 });
  const hairMat = new T.MeshStandardMaterial({ color: 0x3a2a22, roughness: 0.9 });
  const darkMat = new T.MeshStandardMaterial({ color: 0x5a3a2e, roughness: 0.8 });
  const boneMat = new T.MeshStandardMaterial({ color: 0xeee6d2, roughness: 0.55 });
  const om = c => new T.MeshStandardMaterial({ color: c, roughness: 0.5, metalness: 0.05 });
  const add = (parent, geo, mat, layer, code, label, p = [0, 0, 0], s = null, r = null) => {
    const m = new T.Mesh(geo, mat); m.position.set(...p); if (s) m.scale.set(...s); if (r) m.rotation.set(...r);
    m.userData = { layer, code, label }; parent.add(m); if (layer) layers[layer].push(m); return m;
  };
  const sph = (r, w = 28, h = 20) => new T.SphereGeometry(r, w, h);
  const cyl = (a, b, h, n = 22) => new T.CylinderGeometry(a, b, h, n);
  const k = F ? 0.92 : 1; // skala anggota gerak

  // Tubuh (lathe berpenampang elips) — profil berbeda laki-laki/perempuan
  const prof = F
    ? [[0.02, 0.83], [0.15, 0.86], [0.186, 0.93], [0.176, 1.0], [0.136, 1.07], [0.148, 1.15], [0.163, 1.24], [0.163, 1.32], [0.158, 1.37], [0.122, 1.415], [0.064, 1.45], [0.055, 1.465]]
    : [[0.02, 0.83], [0.14, 0.86], [0.176, 0.92], [0.166, 1.0], [0.152, 1.06], [0.166, 1.15], [0.186, 1.25], [0.196, 1.33], [0.19, 1.38], [0.15, 1.42], [0.072, 1.455], [0.062, 1.47]];
  const torso = add(root, new T.LatheGeometry(prof.map(([r, y]) => new T.Vector2(r, y)), 56), skinMat, 'skin', 'torso', 'Badan');
  torso.scale.z = F ? 0.64 : 0.62;
  add(root, cyl(0.05 * k, 0.057 * k, 0.12), skinMat, 'skin', 'neck', 'Leher', [0, 1.51, 0]);
  // Kepala + penanda orientasi (hidung, telinga, mata, rambut)
  add(root, sph(0.1, 36, 28), skinMat, 'skin', 'head', 'Kepala', [0, 1.635, 0.005], [0.9, 1.14, 1.0]);
  add(root, new T.ConeGeometry(0.016, 0.04, 16), skinMat, 'skin', 'head', 'Wajah (hidung)', [0, 1.625, 0.105], null, [Math.PI / 2, 0, 0]);
  for (const x of [-1, 1]) {
    add(root, sph(0.022, 14, 10), skinMat, 'skin', 'head', 'Telinga', [x * 0.09, 1.63, -0.005], [0.45, 1, 0.8]);
    add(root, sph(0.011, 12, 8), darkMat, null, 'head', 'Mata', [x * 0.034, 1.655, 0.088]);
  }
  add(root, new T.SphereGeometry(0.104, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat, null, 'head', 'Kepala (rambut)', [0, 1.645, -0.004], [0.92, 1.12, 1.03], [-0.25, 0, 0]);
  if (F) add(root, sph(0.09, 24, 16), hairMat, null, 'head', 'Kepala (rambut)', [0, 1.57, -0.06], [1.05, 1.35, 0.6]);
  // Dada/payudara, pusar, bokong
  for (const x of [-1, 1]) {
    if (F) add(root, sph(0.064), skinMat, 'skin', 'breast', 'Payudara', [x * 0.078, 1.245, 0.072], [1, 0.95, 0.85]);
    else add(root, sph(0.075), skinMat, 'skin', 'chest', 'Dada (pektoral)', [x * 0.085, 1.28, 0.07], [1, 0.72, 0.42]);
    add(root, sph(F ? 0.092 : 0.083), skinMat, 'skin', 'glute', 'Bokong (gluteal)', [x * 0.072, 0.9, -0.058], [1, 1.05, 0.72]);
    add(root, sph(F ? 0.054 : 0.064), skinMat, 'skin', 'shoulder', 'Bahu', [x * (F ? 0.17 : 0.195), 1.37, -0.005], [1, 0.95, 0.95]);
  }
  // Panggul: menyatukan badan dan pangkal paha (tanpa garis sambungan)
  add(root, sph(0.16, 40, 24), skinMat, 'skin', 'torso', 'Panggul', [0, 0.9, 0], [F ? 1.05 : 1.0, 0.42, F ? 0.62 : 0.6]);
  add(root, sph(0.009, 10, 8), darkMat, null, 'torso', 'Umbilikus', [0, 1.02, F ? 0.087 : 0.094]);

  // Anggota gerak: grup per sisi, berotasi dari sendi (kulit + tulang di dalam grup yang sama)
  const limb = (parent, len, r1, r2, code, label, y0, bone) => {
    add(parent, cyl(r2, r1, len, 26), skinMat, 'skin', code, label, [0, y0 - len / 2, 0]);
    if (bone) add(parent, cyl(bone, bone * 1.1, len * 0.94, 10), boneMat, 'bone', `${code}_bone`, bone.label || '', [0, y0 - len / 2, 0]);
  };
  for (const s of [-1, 1]) {
    const arm = new T.Group(); arm.position.set(s * (F ? 0.185 : 0.215), 1.37, -0.005); arm.rotation.z = s * 0.13; root.add(arm);
    const ua = 0.3 * k, fa = 0.26 * k;
    add(arm, cyl(0.04 * k, 0.05 * k, ua, 26), skinMat, 'skin', 'upperarm', 'Lengan atas', [0, -ua / 2, 0]);
    add(arm, cyl(0.011, 0.013, ua * 0.92, 10), boneMat, 'bone', 'humerus', 'Humerus', [0, -ua / 2, 0]);
    add(arm, sph(0.039 * k), skinMat, 'skin', 'elbow', 'Siku', [0, -ua, 0]);
    add(arm, cyl(0.03 * k, 0.038 * k, fa, 24), skinMat, 'skin', 'forearm', 'Lengan bawah', [0, -ua - fa / 2, 0.005]);
    for (const dx of [-0.009, 0.009]) add(arm, cyl(0.006, 0.007, fa * 0.9, 8), boneMat, 'bone', 'radius', 'Radius / ulna', [dx, -ua - fa / 2, 0.005]);
    add(arm, sph(0.03 * k), skinMat, 'skin', 'wrist', 'Pergelangan tangan', [0, -ua - fa, 0.005]);
    add(arm, sph(0.05 * k), skinMat, 'skin', 'hand', 'Tangan', [0, -ua - fa - 0.06 * k, 0.01], [0.85, 1.6, 0.42]);
    add(arm, new T.BoxGeometry(0.05 * k, 0.12 * k, 0.012), boneMat, 'bone', 'handbone', 'Tulang tangan', [0, -ua - fa - 0.06 * k, 0.01]);

    const leg = new T.Group(); leg.position.set(s * (F ? 0.095 : 0.09), 0.9, 0); leg.rotation.z = s * -0.025; root.add(leg);
    const th = 0.46, sh = 0.41;
    add(leg, cyl(0.056 * k, F ? 0.102 : 0.092, th, 28), skinMat, 'skin', 'thigh', 'Paha', [0, -th / 2, 0]);
    add(leg, cyl(0.014, 0.017, th * 0.94, 10), boneMat, 'bone', 'femur', 'Femur', [0, -th / 2, 0]);
    add(leg, sph(0.054 * k), skinMat, 'skin', 'knee', 'Lutut', [0, -th, 0.004]);
    add(leg, sph(0.018, 12, 10), boneMat, 'bone', 'patella', 'Patela', [0, -th, 0.045], [1, 1.1, 0.5]);
    add(leg, cyl(0.033 * k, 0.05 * k, sh, 26), skinMat, 'skin', 'shin', 'Tungkai bawah', [0, -th - sh / 2, 0]);
    add(leg, sph(0.042 * k), skinMat, 'skin', 'calf', 'Betis', [0, -th - 0.13, -0.022], [0.95, 1.9, 0.85]);
    add(leg, cyl(0.011, 0.013, sh * 0.94, 10), boneMat, 'bone', 'tibia', 'Tibia', [0.006, -th - sh / 2, 0.01]);
    add(leg, cyl(0.006, 0.007, sh * 0.9, 8), boneMat, 'bone', 'fibula', 'Fibula', [s * 0.022, -th - sh / 2, -0.008]);
    add(leg, sph(0.034 * k), skinMat, 'skin', 'ankle', 'Pergelangan kaki', [0, -th - sh, 0]);
    add(leg, sph(0.05 * k), skinMat, 'skin', 'foot', 'Kaki', [0, -th - sh - 0.012, 0.05], [0.8, 0.45, 2.2]);
    add(leg, new T.BoxGeometry(0.06 * k, 0.018, 0.2 * k), boneMat, 'bone', 'footbone', 'Tulang kaki', [0, -th - sh - 0.012, 0.05]);
  }

  // Organ — posisi skematis di dalam rongga badan
  const O = (geo, color, code, label, p, s, r) => add(root, geo, om(color), 'organ', code, label, p, s, r);
  O(sph(0.08), 0xe7a9b4, 'brain', 'Otak', [0, 1.665, 0], [0.98, 0.82, 1.12]);
  O(cyl(0.012, 0.012, 0.13, 12), 0xd6c6b8, 'trachea', 'Trakea', [0, 1.42, 0.02]);
  for (const x of [-1, 1]) O(sph(0.013, 12, 10), 0xc4566a, 'thyroid', 'Tiroid', [x * 0.016, 1.455, 0.04], [1, 1.4, 0.7]);
  O(sph(0.074), 0xe9a0a6, 'lung_r', 'Paru kanan', [-0.077, 1.265, 0], [0.92, 1.55, 0.95]);
  O(sph(0.07), 0xe9a0a6, 'lung_l', 'Paru kiri', [0.08, 1.26, 0], [0.88, 1.5, 0.92]);
  O(sph(0.05), 0xb0242e, 'heart', 'Jantung', [0.022, 1.235, 0.04], [1, 1.15, 0.88], [0, 0, -0.45]);
  O(cyl(0.011, 0.011, 0.36, 12), 0xb33a3a, 'aorta', 'Aorta', [0.012, 1.11, -0.035]);
  O(sph(0.1), 0x7b2f22, 'liver', 'Hati (hepar)', [-0.05, 1.1, 0.025], [1.22, 0.52, 0.72], [0, 0, 0.18]);
  O(sph(0.018, 14, 10), 0x5f8f3a, 'gallbladder', 'Kandung empedu', [-0.045, 1.068, 0.075], [0.8, 1.3, 0.8]);
  O(sph(0.055), 0xd98a78, 'stomach', 'Lambung', [0.06, 1.1, 0.035], [1.2, 0.82, 0.7], [0, 0, -0.5]);
  O(sph(0.036), 0x6c2945, 'spleen', 'Limpa', [0.112, 1.12, -0.035], [0.7, 1.25, 0.6]);
  O(cyl(0.014, 0.018, 0.13, 12), 0xe5b676, 'pancreas', 'Pankreas', [0.012, 1.06, 0.005], null, [0, 0, Math.PI / 2 - 0.15]);
  O(sph(0.031), 0x8d3a2c, 'kidney_r', 'Ginjal kanan', [-0.06, 1.035, -0.058], [0.8, 1.3, 0.7]);
  O(sph(0.031), 0x8d3a2c, 'kidney_l', 'Ginjal kiri', [0.06, 1.05, -0.058], [0.8, 1.3, 0.7]);
  O(new T.TorusGeometry(0.083, 0.02, 12, 48, Math.PI * 1.55), 0xc68469, 'colon', 'Usus besar (kolon)', [0, 0.975, 0.02], null, [0, 0, -Math.PI * 0.275 - Math.PI / 2 + Math.PI]);
  O(new T.TorusKnotGeometry(0.048, 0.014, 120, 10, 3, 5), 0xe8a891, 'small_int', 'Usus halus', [0, 0.965, 0.045], [1.05, 0.85, 0.6]);
  O(cyl(0.006, 0.005, 0.035, 8), 0xc68469, 'appendix', 'Apendiks', [-0.078, 0.905, 0.035], null, [0, 0, 0.5]);
  O(sph(0.034), 0xe2c36b, 'bladder', 'Kandung kemih', [0, 0.885, 0.055], [1, 0.85, 0.85]);
  if (F) {
    O(sph(0.034), 0xc76a8b, 'uterus', 'Rahim (uterus)', [0, 0.915, 0.022], [1, 1.2, 0.8]);
    for (const x of [-1, 1]) {
      O(sph(0.013, 12, 10), 0xd98aa6, x < 0 ? 'ovary_r' : 'ovary_l', x < 0 ? 'Ovarium kanan' : 'Ovarium kiri', [x * 0.055, 0.925, 0.018], [1.2, 0.8, 0.8]);
      O(cyl(0.004, 0.004, 0.04, 6), 0xd98aa6, 'tube', 'Tuba falopii', [x * 0.034, 0.93, 0.02], null, [0, 0, Math.PI / 2]);
    }
  } else {
    O(sph(0.016, 12, 10), 0xc9a27a, 'prostate', 'Prostat', [0, 0.855, 0.025]);
    for (const x of [-1, 1]) O(sph(0.016, 12, 10), 0xd2a38b, 'testis', 'Testis', [x * 0.02, 0.8, 0.058], [0.8, 1.15, 0.8]);
  }

  // Tulang aksial
  const B = (geo, code, label, p, s, r) => add(root, geo, boneMat, 'bone', code, label, p, s, r);
  B(sph(0.093, 30, 22), 'skull', 'Tengkorak', [0, 1.645, 0], [0.92, 1.08, 1.04]);
  B(new T.TorusGeometry(0.05, 0.01, 8, 24, Math.PI), 'mandible', 'Mandibula', [0, 1.585, 0.035], [1, 1, 1.3], [Math.PI / 2 + 0.3, 0, 0]);
  for (let i = 0; i < 24; i++) {
    const y = 1.52 - i * 0.026, z = -0.062 + Math.sin((i / 23) * Math.PI) * -0.012 + (i < 7 ? 0.035 : 0);
    B(cyl(0.012, 0.012, 0.018, 10), 'spine', i < 7 ? 'Tulang belakang servikal' : i < 19 ? 'Tulang belakang torakal' : 'Tulang belakang lumbal', [0, y, z]);
  }
  for (let i = 0; i < 10; i++) {
    const y = 1.34 - i * 0.022, r = 0.098 + Math.sin(((i + 2) / 12) * Math.PI) * 0.045;
    B(new T.TorusGeometry(r, 0.0055, 6, 40, Math.PI * 1.7), 'rib', 'Tulang rusuk', [0, y, -0.005], [1, F ? 0.66 : 0.64, 1], [Math.PI / 2 + 0.22, 0, Math.PI / 2 + Math.PI * 0.15 + Math.PI]);
  }
  B(new T.BoxGeometry(0.025, 0.15, 0.012), 'sternum', 'Sternum', [0, 1.275, F ? 0.1 : 0.112], null, [-0.12, 0, 0]);
  for (const x of [-1, 1]) {
    B(cyl(0.007, 0.007, 0.15, 8), 'clavicle', 'Klavikula', [x * 0.09, 1.41, 0.055], null, [0, x * 0.35, Math.PI / 2 - x * 0.08]);
    B(new T.BoxGeometry(0.08, 0.1, 0.01), 'scapula', 'Skapula', [x * 0.1, 1.3, -0.1], null, [0.15, x * 0.3, 0]);
  }
  B(new T.TorusGeometry(F ? 0.105 : 0.095, 0.024, 12, 40), 'pelvis', 'Panggul (pelvis)', [0, 0.92, 0], [1, F ? 0.62 : 0.68, 0.7], [Math.PI / 2 - 0.35, 0, 0]);
  return { root, layers, skinMat };
}

/* Label anatomi dari titik + bagian tubuh (bahasa awam klinis), sisi ditentukan dari koordinat */
function regionLabel(hit) {
  const { code, label } = hit.object.userData; const p = hit.point;
  if (code !== 'torso') return label;
  const back = p.z < -0.03;
  if (p.y > 1.4) return back ? 'Tengkuk / punggung atas' : 'Leher bawah / supraklavikula';
  if (back) return p.y > 1.18 ? 'Punggung atas (skapula)' : p.y > 0.98 ? 'Pinggang (lumbal)' : 'Sakrum / bokong';
  if (p.y > 1.3) return 'Dada atas (infraklavikula)';
  if (p.y > 1.14) return Math.abs(p.x) > 0.13 ? 'Aksila / dada lateral' : 'Dada';
  if (p.y > 1.06) return Math.abs(p.x) < 0.04 ? 'Epigastrium' : 'Hipokondrium';
  if (p.y > 0.96) return Math.abs(p.x) < 0.04 ? 'Umbilikal' : Math.abs(p.x) > 0.12 ? 'Pinggang lateral (flank)' : 'Lumbal abdomen';
  return Math.abs(p.x) < 0.04 ? 'Suprapubik' : 'Inguinal / iliaka';
}
const ORGAN_SIDE = { lung_r: 'RIGHT', lung_l: 'LEFT', kidney_r: 'RIGHT', kidney_l: 'LEFT', ovary_r: 'RIGHT', ovary_l: 'LEFT' };

/* ---------- Komponen penampil ---------- */
const Body3D = forwardRef(function Body3D({ sex = 'male', sets = [], editable = false, adding = false, selected = null, onPick, onSelect, onHover, layers = { skin: true, organ: false, bone: false }, opacity = 1, height = 460 }, ref) {
  const wrap = useRef(null), canvasRef = useRef(null), labelBox = useRef(null), orient = useRef(null);
  const st = useRef(null);
  const [state, setState] = useState('loading'); // loading | ready | error
  const [errMsg, setErrMsg] = useState('');
  const [tip, setTip] = useState(null);
  const props = useRef({}); props.current = { editable, adding, onPick, onSelect, onHover, sets, selected };

  useImperativeHandle(ref, () => ({
    view: name => { const s = st.current; if (!s) return; const v = VIEWS[name]; if (v) { s.goal = { theta: v[0], phi: v[1], dist: 3.75, target: [0, CENTER_Y, 0] }; } else if (name === 'reset') s.goal = { theta: 0, phi: 0.06, dist: 3.75, target: [0, CENTER_Y, 0] }; s.dirty = true; },
    zoom: f => { const s = st.current; if (!s) return; s.goal = { ...curGoal(s), dist: clamp(s.dist * f, 0.6, 6) }; },
    snapshot: (w = 240) => { const s = st.current; if (!s) return null; s.renderer.render(s.scene, s.camera); const src = s.renderer.domElement;
      const sh = src.height, sw = Math.min(src.width, Math.round(sh * 0.75)), sx = Math.round((src.width - sw) / 2); const h = Math.round((sh / sw) * w); // potong tengah 3:4
      const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#eef2f6'; g.fillRect(0, 0, w, h); g.drawImage(src, sx, 0, sw, sh, 0, 0, w, h); return c.toDataURL('image/jpeg', 0.75); },
    focus: (y, dist) => { const s = st.current; if (!s) return; s.goal = { theta: s.theta, phi: 0.04, dist, target: [0, y, 0] }; },
  }), []);

  // Inisialisasi renderer
  useEffect(() => {
    let dead = false, raf = 0, ro = null;
    loadThree().then(T => {
      if (dead || !canvasRef.current) return;
      if (T.ColorManagement) T.ColorManagement.legacyMode = false; // warna hex dibaca sebagai sRGB → tidak pucat
      const renderer = new T.WebGLRenderer({ canvas: canvasRef.current, antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      renderer.outputEncoding = T.sRGBEncoding;
      const scene = new T.Scene();
      const camera = new T.PerspectiveCamera(30, 1, 0.05, 30);
      scene.add(new T.HemisphereLight(0xffffff, 0x8a7a70, 0.75));
      const key = new T.DirectionalLight(0xffffff, 0.85); key.position.set(1.5, 2.5, 3); scene.add(key);
      const rim = new T.DirectionalLight(0xbfd6ff, 0.45); rim.position.set(-2, 1.5, -3); scene.add(rim);
      const floor = new T.Mesh(new T.CircleGeometry(0.55, 48), new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.08 }));
      floor.rotation.x = -Math.PI / 2; floor.position.y = 0.001; scene.add(floor);
      const markerGroup = new T.Group(); scene.add(markerGroup);
      const s = { T, renderer, scene, camera, markerGroup, theta: 0, phi: 0.06, dist: 3.75, target: new T.Vector3(0, CENTER_Y, 0), goal: null, dirty: true, body: null, ray: new T.Raycaster(), markers: [] };
      st.current = s;
      const size = () => { const el = wrap.current; if (!el) return; const w = el.clientWidth, h = el.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / Math.max(1, h); camera.updateProjectionMatrix(); s.dirty = true; };
      size(); ro = new ResizeObserver(size); ro.observe(wrap.current);
      const tick = () => {
        raf = requestAnimationFrame(tick);
        if (s.goal) { const g = s.goal, e = 0.2; s.theta += angDiff(g.theta ?? s.theta, s.theta) * e; s.phi += ((g.phi ?? s.phi) - s.phi) * e; s.dist += ((g.dist ?? s.dist) - s.dist) * e;
          if (g.target) s.target.lerp(new T.Vector3(...g.target), e);
          if (Math.abs(angDiff(g.theta ?? s.theta, s.theta)) < 0.002 && Math.abs((g.dist ?? s.dist) - s.dist) < 0.002 && (!g.target || s.target.distanceTo(new T.Vector3(...g.target)) < 0.001)) s.goal = null; s.dirty = true; }
        if (!s.dirty) return; s.dirty = false;
        camera.position.set(s.target.x + s.dist * Math.sin(s.theta) * Math.cos(s.phi), s.target.y + s.dist * Math.sin(s.phi), s.target.z + s.dist * Math.cos(s.theta) * Math.cos(s.phi));
        camera.lookAt(s.target);
        renderer.render(scene, camera);
        placeLabels(s, labelBox.current, wrap.current, props.current.selected);
        // Penunjuk sisi mengikuti arah pandang (anterior: kanan pasien di kiri layar; posterior: sebaliknya)
        const o = orient.current; if (o) { const c = Math.cos(s.theta), sn = Math.sin(s.theta);
          const [l, r, v] = c > 0.5 ? ['Kanan pasien', 'Kiri pasien', 'Anterior'] : c < -0.5 ? ['Kiri pasien', 'Kanan pasien', 'Posterior'] : sn < 0 ? ['Posterior', 'Anterior', 'Lateral kanan'] : ['Anterior', 'Posterior', 'Lateral kiri'];
          if (o.dataset.v !== v) { o.dataset.v = v; o.children[0].textContent = `◀ ${l}`; o.children[1].textContent = v; o.children[2].textContent = `${r} ▶`; } }
      };
      tick();
      setState('ready');
    }).catch(e => { if (!dead) { setErrMsg(e.message); setState('error'); } });
    return () => { dead = true; cancelAnimationFrame(raf); ro?.disconnect(); const s = st.current; if (s) { s.renderer.dispose(); s.scene.traverse(o => { o.geometry?.dispose?.(); }); } st.current = null; };
  }, []);

  // Model sesuai jenis kelamin
  useEffect(() => {
    const s = st.current; if (state !== 'ready' || !s) return;
    if (s.body) { s.scene.remove(s.body.root); s.body.root.traverse(o => o.geometry?.dispose?.()); }
    s.body = buildBody(s.T, sex === 'female' ? 'female' : 'male'); s.scene.add(s.body.root); s.dirty = true;
  }, [state, sex]);

  // Lapisan & transparansi
  useEffect(() => {
    const s = st.current; if (state !== 'ready' || !s?.body) return;
    for (const [k2, list] of Object.entries(s.body.layers)) for (const m of list) m.visible = !!layers[k2];
    s.body.root.traverse(o => { if (!o.userData.layer && o.isMesh) o.visible = !!layers.skin && opacity > 0.55; });
    s.body.skinMat.opacity = opacity; s.body.skinMat.depthWrite = opacity > 0.95; s.body.skinMat.needsUpdate = true; s.dirty = true;
  }, [state, sex, layers, opacity]);

  // Penanda
  useEffect(() => {
    const s = st.current; if (state !== 'ready' || !s) return;
    const T = s.T; while (s.markerGroup.children.length) { const c = s.markerGroup.children.pop(); c.traverse(o => o.geometry?.dispose?.()); }
    s.markers = [];
    for (const set of sets) (set.markers || []).forEach((m, i) => {
      const g = new T.Group(); g.position.set(m.x, m.y, m.z);
      const col = new T.Color(set.color); const sel = selected && selected.set === set.id && selected.i === i;
      const dot = new T.Mesh(new T.SphereGeometry(sel ? 0.016 : 0.012, 16, 12), new T.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.35, depthTest: false, transparent: true }));
      dot.renderOrder = 10; g.add(dot);
      const ring = new T.Mesh(new T.RingGeometry(0.018, sel ? 0.03 : 0.024, 28), new T.MeshBasicMaterial({ color: col, transparent: true, opacity: set.active ? 0.85 : 0.45, side: T.DoubleSide, depthTest: false }));
      ring.renderOrder = 9; g.add(ring);
      if (m.nx != null) ring.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), new T.Vector3(m.nx, m.ny, m.nz).normalize());
      dot.userData = { marker: { set: set.id, i } };
      s.markerGroup.add(g); s.markers.push({ set, m, i, obj: g, dot });
    });
    s.dirty = true;
  }, [state, sets, selected]);

  // Interaksi: putar (drag), zoom (roda/pinch), geser (klik kanan/shift/2 jari), ketuk = penanda/label
  useEffect(() => {
    const el = canvasRef.current; if (state !== 'ready' || !el) return;
    const s = st.current; const pts = new Map(); let down = null, pinch = null;
    const ndc = e => { const r = el.getBoundingClientRect(); return new s.T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); };
    const pick = e => {
      s.ray.setFromCamera(ndc(e), s.camera);
      const mk = s.ray.intersectObjects(s.markers.map(x => x.dot), false)[0];
      if (mk) return { marker: mk.object.userData.marker };
      const skinOk = s.body.skinMat.opacity >= 0.55;
      const cand = []; s.body.root.traverse(o => { if (o.isMesh && o.visible && o.userData.layer && (o.userData.layer !== 'skin' || skinOk)) cand.push(o); });
      const hit = s.ray.intersectObjects(cand, false)[0]; if (!hit) return null;
      const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new s.T.Vector3(0, 0, 1);
      const side = ORGAN_SIDE[hit.object.userData.code] || sideOf(hit.point.x);
      return { hit, point: hit.point, normal: n, layer: hit.object.userData.layer, code: hit.object.userData.code, label: regionLabel(hit), side };
    };
    const onDown = e => { el.setPointerCapture?.(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); s.goal = null;
      if (pts.size === 1) down = { x: e.clientX, y: e.clientY, t: Date.now(), pan: e.button === 2 || e.shiftKey, moved: 0 };
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: s.dist, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; } };
    const onMove = e => {
      if (!pts.has(e.pointerId)) { if (e.pointerType === 'mouse') { const r = pick(e); setTip(r && !r.marker ? { x: e.offsetX, y: e.offsetY, text: `${r.label} · ${SIDE[r.side]}` } : null); props.current.onHover?.(r); } return; }
      const prev = pts.get(e.pointerId); const dx = e.clientX - prev.x, dy = e.clientY - prev.y; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (down) down.moved += Math.abs(dx) + Math.abs(dy);
      if (pts.size === 2 && pinch) { const [a, b] = [...pts.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); s.dist = clamp(pinch.dist * (pinch.d / Math.max(1, d)), 0.6, 6);
        const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2; pan(s, cx - pinch.cx, cy - pinch.cy, el); pinch.cx = cx; pinch.cy = cy; s.dirty = true; return; }
      if (down?.pan) pan(s, dx, dy, el); else { s.theta -= dx * 0.008; s.phi = clamp(s.phi + dy * 0.006, -1.2, 1.35); }
      s.dirty = true; setTip(null);
    };
    const onUp = e => {
      pts.delete(e.pointerId); if (pts.size < 2) pinch = null;
      if (down && pts.size === 0) {
        const tap = down.moved < 8 && Date.now() - down.t < 500; down = null;
        if (tap) { const r = pick(e); const P = props.current;
          if (r?.marker) P.onSelect?.(r.marker);
          else if (r && P.editable && P.adding) P.onPick?.({ x: r3(r.point.x), y: r3(r.point.y), z: r3(r.point.z), nx: r3(r.normal.x), ny: r3(r.normal.y), nz: r3(r.normal.z), anatomy: r.label, anatomy_code: r.code, layer: r.layer, side: r.side });
          else if (r) { const rect = el.getBoundingClientRect(); setTip({ x: e.clientX - rect.left, y: e.clientY - rect.top, text: `${r.label} · ${SIDE[r.side]}`, sticky: true }); P.onSelect?.(null); } else setTip(null); }
      }
    };
    const onWheel = e => { e.preventDefault(); s.goal = null; s.dist = clamp(s.dist * (e.deltaY > 0 ? 1.1 : 0.9), 0.6, 6); s.dirty = true; };
    const onDbl = e => { const r = pick(e); if (r && !r.marker) { s.goal = { theta: s.theta, phi: s.phi, dist: 1.25, target: [r.point.x, r.point.y, r.point.z] }; } };
    const ctx = e => e.preventDefault();
    el.addEventListener('pointerdown', onDown); el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onUp);
    el.addEventListener('wheel', onWheel, { passive: false }); el.addEventListener('dblclick', onDbl); el.addEventListener('contextmenu', ctx);
    el.addEventListener('pointerleave', () => { if (!pts.size) setTip(t => (t?.sticky ? t : null)); });
    return () => { el.removeEventListener('pointerdown', onDown); el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerup', onUp); el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('wheel', onWheel); el.removeEventListener('dblclick', onDbl); el.removeEventListener('contextmenu', ctx); };
  }, [state]);

  return (
    <div ref={wrap} className={`b3-view${adding ? ' adding' : ''}`} style={{ height }}>
      <canvas ref={canvasRef} className="b3-canvas" aria-label="Model anatomi 3D: seret untuk memutar, cubit atau roda untuk zoom, dua jari atau klik kanan untuk menggeser" />
      <div ref={labelBox} className="b3-labels" aria-hidden="true" />
      {state === 'ready' && <div ref={orient} className="b3-orient" aria-hidden="true"><span /><b /><span /></div>}
      {tip && <span className="b3-tip" style={{ left: tip.x, top: tip.y }}>{tip.text}</span>}
      {state === 'loading' && <div className="b3-state"><span className="b3-spin" aria-hidden="true" />Memuat model 3D…</div>}
      {state === 'error' && <div className="b3-state err"><b>Model 3D tidak dapat dimuat</b><small>{errMsg}</small><small>Penandaan fisik dan checklist tetap dapat dilakukan tanpa peta 3D.</small></div>}
    </div>
  );
});
export default Body3D;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r3 = v => Math.round(v * 1000) / 1000;
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
const curGoal = s => ({ theta: s.theta, phi: s.phi, dist: s.dist, target: [s.target.x, s.target.y, s.target.z] });
function pan(s, dx, dy, el) {
  const T = s.T; const k = (s.dist * 0.55) / Math.max(1, el.clientHeight);
  const right = new T.Vector3().subVectors(s.camera.position, s.target).cross(s.camera.up).normalize();
  s.target.add(right.multiplyScalar(dx * k)).add(new T.Vector3(0, dy * k, 0));
  s.target.y = clamp(s.target.y, 0, 1.9); s.target.x = clamp(s.target.x, -0.8, 0.8); s.target.z = clamp(s.target.z, -0.8, 0.8);
}
/* Label penanda (nomor + sisi) mengikuti proyeksi titik 3D; meredup bila di sisi belakang model */
function placeLabels(s, box, wrap, selected) {
  if (!box || !wrap) return;
  const T = s.T; const w = wrap.clientWidth, h = wrap.clientHeight;
  while (box.children.length > s.markers.length) box.lastChild.remove();
  while (box.children.length < s.markers.length) { const d = document.createElement('span'); d.className = 'b3-lbl'; box.appendChild(d); }
  const camDir = new T.Vector3();
  s.markers.forEach((x, idx) => {
    const d = box.children[idx]; const p = new T.Vector3(x.m.x, x.m.y, x.m.z).project(s.camera);
    camDir.subVectors(s.camera.position, new T.Vector3(x.m.x, x.m.y, x.m.z)).normalize();
    const facing = x.m.nx == null ? 1 : camDir.dot(new T.Vector3(x.m.nx, x.m.ny, x.m.nz));
    d.style.transform = `translate(${((p.x + 1) / 2) * w}px, ${((1 - p.y) / 2) * h}px)`;
    d.style.display = p.z > 1 ? 'none' : '';
    d.style.setProperty('--c', x.set.color);
    d.classList.toggle('back', facing < -0.05); d.classList.toggle('sel', !!selected && selected.set === x.set.id && selected.i === x.i); d.classList.toggle('dim', !x.set.active);
    d.textContent = `${x.set.tag || ''}${x.i + 1} · ${SIDE[x.m.side] || ''}`;
  });
}
