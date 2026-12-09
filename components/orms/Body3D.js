'use client';
/* Peta anatomi 3D generik (Blueprint ORMS v2.0 bab 15) — v0.71.0.
   Model tubuh realistis dari components/orms/anatomy.js (SDF + surface nets): kulit, organ, dan kerangka berlapis.
   Jenis kelamin model mengikuti identitas pasien. Mode "Cetak biru" menampilkan kerangka bergaya blueprint dengan
   grid skala, garis dimensi tinggi total (dari TTV pasien), dan keterangan skala custom (default 1:10).
   three.js dimuat saat runtime dari CDN (bukan dependensi npm).
   Koordinat: sumbu y ke atas, pasien menghadap +z (anterior). Sisi KANAN pasien = x negatif. Ilustrasi standar, bukan citra pasien. */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { MODEL_TOP, anchors, buildEyes, buildMuscle, buildOrgans, buildSkeleton, buildSkin, buildSystems, conformInside, muscleLabel, muscleMaterial, skinLabel, systemOf } from './anatomy';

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
export const VIEWS = { anterior: [0, 0.06], posterior: [Math.PI, 0.06], right: [-Math.PI / 2, 0.06], left: [Math.PI / 2, 0.06] };
export const VIEW_NAME = { anterior: 'Anterior', posterior: 'Posterior', right: 'Lateral kanan', left: 'Lateral kiri' };
const CENTER_Y = 0.92, HOME = 3.9, TAN = Math.tan((15 * Math.PI) / 180);
const BP_Y0 = -0.05, BP_Y1 = 1.82, BP_HALF_W = 0.5; // bingkai lembar cetak (satuan model)

/* ---------- Model (dibangun sekali per jenis kelamin; geometri di-cache di anatomy.js) ---------- */
function buildBody(T, sex, lite) {
  const root = new T.Group();
  const meshes = [], extras = [], hulls = [];
  const res = lite ? 0.0068 : 0.0058, sk = buildSkin(T, sex, res);
  const skinMat = new T.MeshPhysicalMaterial({ color: sex === 'female' ? 0xe2ae92 : 0xd6a184, roughness: 0.52, sheen: 0.5, sheenColor: new T.Color(0xffc7ae), sheenRoughness: 0.5, clearcoat: 0.06, clearcoatRoughness: 0.6, transparent: true, opacity: 1 });
  const muscleMat = muscleMaterial(T);
  const add = (geo, mat, sys, layer, code, label) => { const m = new T.Mesh(geo, mat); m.userData = { sys, layer, code, label }; root.add(m); if (layer) meshes.push(m); else extras.push(m); return m; };
  add(sk.skin, skinMat, 'integ', 'skin', 'skin', 'Kulit');
  add(sk.hair, new T.MeshStandardMaterial({ color: 0x2b1d16, roughness: 0.85 }), 'integ', null, 'hair', 'Rambut');
  for (const [n, geo] of buildEyes(T)) add(geo, new T.MeshStandardMaterial({ color: n === 'eye' ? 0xf4f1ea : 0x3a2a20, roughness: 0.25 }), 'integ', null, n, 'Mata');
  add(buildMuscle(T, sex, res), muscleMat, 'muscle', 'muscle', 'muscle', 'Otot');
  const om = c => new T.MeshPhysicalMaterial({ color: c, roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.35 });
  for (const o of conformInside(T, sex, buildOrgans(T, sex))) add(o.geo, om(o.color), systemOf(o.code) || 'digest', 'organ', o.code, o.label);
  for (const o of conformInside(T, sex, buildSystems(T, sex))) add(o.geo, om(o.color), o.sys, 'organ', o.code, o.label);
  // Kerangka: material anatomi + material cetak biru (isian biru) + garis tepi putih (inverted hull)
  const boneMat = new T.MeshStandardMaterial({ color: 0xeee4cc, roughness: 0.6, transparent: true }), cartMat = new T.MeshStandardMaterial({ color: 0xcfe2ea, roughness: 0.5, transparent: true });
  const bpFill = new T.MeshLambertMaterial({ color: 0x2a62a6, emissive: 0x10376a, toneMapped: false }); // isian biru menutup garis belakang
  const hullMat = new T.MeshBasicMaterial({ color: 0xffffff, side: T.BackSide, toneMapped: false });
  hullMat.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = vec3( position ) + normal * 0.0026;'); };
  for (const o of conformInside(T, sex, buildSkeleton(T, sex))) {
    const m = add(o.geo, o.code === 'cartilage' ? cartMat : boneMat, 'skel', 'bone', o.code, o.label);
    m.userData.mat = m.material;
    const h = new T.Mesh(o.geo, hullMat); h.visible = false; h.renderOrder = -1; m.add(h); hulls.push(h);
  }
  const planes = { right: new T.Plane(new T.Vector3(-1, 0, 0), 0), left: new T.Plane(new T.Vector3(1, 0, 0), 0) };
  return { root, meshes, extras, hulls, skinMat, muscleMat, boneMats: [boneMat, cartMat], bpFill, planes, sex, anchors: anchors(sex) };
}
const sideFromLabel = l => (/ kanan\b/i.test(l || '') ? 'RIGHT' : / kiri\b/i.test(l || '') ? 'LEFT' : null);

/* ---------- Komponen penampil ---------- */
const Body3D = forwardRef(function Body3D({ sex = 'male', sets = [], editable = false, adding = false, selected = null, onPick, onSelect, onHover,
  systems = DEFAULT_SYS, opac = DEFAULT_OPAC, split = false, labels = false, onInfo, insetLeft = 0, height = 460, mode = 'anatomy', bp = null, autoRotate = false, onView }, ref) {
  const wrap = useRef(null), canvasRef = useRef(null), labelBox = useRef(null), callRef = useRef(null), orient = useRef(null), dim = useRef(null), tblock = useRef(null);
  const st = useRef(null);
  const [state, setState] = useState('loading'); // loading | building | ready | error
  const [errMsg, setErrMsg] = useState('');
  const [tip, setTip] = useState(null);
  const props = useRef({}); props.current = { editable, adding, onPick, onSelect, onHover, sets, selected, mode, bp, autoRotate, onView, systems, opac, split, labels, onInfo, insetLeft };

  useImperativeHandle(ref, () => ({
    view: name => { const s = st.current; if (!s) return; const v = VIEWS[name]; const ph = s.mode === 'blueprint' ? 0 : 0.06;
      s.goal = { theta: v ? v[0] : 0, phi: ph, dist: HOME, target: [0, CENTER_Y, 0] }; s.dirty = true; },
    zoom: f => { const s = st.current; if (!s) return; s.goal = { ...curGoal(s), dist: clamp(s.dist * f, 0.6, 6) }; },
    snapshot: (w = 240) => { const s = st.current; if (!s) return null; s.renderer.render(s.scene, s.cam()); const src = s.renderer.domElement;
      const sh = src.height, sw = Math.min(src.width, Math.round(sh * 0.75)), sx = Math.round((src.width - sw) / 2); const h = Math.round((sh / sw) * w); // potong tengah 3:4
      const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = s.mode === 'blueprint' ? '#123f73' : '#eef2f6'; g.fillRect(0, 0, w, h); g.drawImage(src, sx, 0, sw, sh, 0, 0, w, h); return c.toDataURL('image/jpeg', 0.75); },
    focus: (y, dist) => { const s = st.current; if (!s) return; s.goal = { theta: s.theta, phi: 0.04, dist, target: [0, y, 0] }; },
    // Render tampak anterior ortografik dengan bingkai tetap untuk lembar cetak berskala
    sheetImage: () => { const s = st.current; if (!s?.body || s.mode !== 'blueprint') return null; const T = s.T;
      const hU = BP_Y1 - BP_Y0, wU = BP_HALF_W * 2, px = 1200, py = Math.round((px * hU) / wU);
      const cam = new T.OrthographicCamera(-BP_HALF_W, BP_HALF_W, BP_Y1, BP_Y0, 0.05, 30); cam.position.set(0, 0, 5); cam.lookAt(0, 0, 0);
      const prevPR = s.renderer.getPixelRatio(), size = new T.Vector2(); s.renderer.getSize(size);
      s.renderer.setPixelRatio(1); s.renderer.setSize(px, py, false); s.markerGroup.visible = false;
      s.renderer.render(s.scene, cam); const url = s.renderer.domElement.toDataURL('image/png');
      s.renderer.setPixelRatio(prevPR); s.renderer.setSize(size.x, size.y, false); s.markerGroup.visible = true; s.dirty = true;
      return { url, wUnits: wU, hUnits: hU, y0: BP_Y0 }; },
  }), []);

  // Inisialisasi renderer
  useEffect(() => {
    let dead = false, raf = 0, ro = null;
    loadThree().then(T => {
      if (dead || !canvasRef.current) return;
      if (T.ColorManagement) T.ColorManagement.legacyMode = false; // warna hex dibaca sebagai sRGB → tidak pucat
      const renderer = new T.WebGLRenderer({ canvas: canvasRef.current, antialias: true, alpha: true, preserveDrawingBuffer: true });
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      renderer.outputEncoding = T.sRGBEncoding; renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
      renderer.setClearColor(0x000000, 0); renderer.localClippingEnabled = true;
      const scene = new T.Scene();
      const persp = new T.PerspectiveCamera(30, 1, 0.05, 30), ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0.05, 30);
      // pencahayaan tiga titik
      scene.add(new T.HemisphereLight(0xffffff, 0x9a8a80, 0.7));
      const key = new T.DirectionalLight(0xffffff, 1.6); key.position.set(1.2, 2.4, 2.6); scene.add(key);
      const fill = new T.DirectionalLight(0xffe8dc, 0.5); fill.position.set(-2, 1, 1.5); scene.add(fill);
      const rim = new T.DirectionalLight(0xcfe0ff, 0.9); rim.position.set(-1, 2, -3); scene.add(rim);
      // bayangan lantai lembut (gradien radial)
      const g = document.createElement('canvas'); g.width = g.height = 128; const gx = g.getContext('2d'); const gr = gx.createRadialGradient(64, 64, 4, 64, 64, 64);
      gr.addColorStop(0, 'rgba(0,0,0,0.32)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); gx.fillStyle = gr; gx.fillRect(0, 0, 128, 128);
      const floor = new T.Mesh(new T.PlaneGeometry(0.9, 0.6), new T.MeshBasicMaterial({ map: new T.CanvasTexture(g), transparent: true, depthWrite: false, toneMapped: false }));
      floor.rotation.x = -Math.PI / 2; floor.position.y = 0.002; scene.add(floor);
      const markerGroup = new T.Group(); scene.add(markerGroup);
      const s = { T, renderer, scene, persp, ortho, floor, markerGroup, theta: 0, phi: 0.06, dist: HOME, target: new T.Vector3(0, CENTER_Y, 0), goal: null, dirty: true, body: null, ray: new T.Raycaster(), markers: [], mode: 'anatomy', w: 1, h: 1, idle: 0 };
      s.cam = () => (s.mode === 'blueprint' ? ortho : persp);
      st.current = s;
      const size = () => { const el = wrap.current; if (!el) return; s.w = el.clientWidth; s.h = el.clientHeight; renderer.setSize(s.w, s.h, false); persp.aspect = s.w / Math.max(1, s.h); persp.updateProjectionMatrix(); s.dirty = true; };
      size(); ro = new ResizeObserver(size); ro.observe(wrap.current);
      const tick = () => {
        raf = requestAnimationFrame(tick);
        const P = props.current;
        if (P.autoRotate && !s.goal && !s.drag && Date.now() - s.idle > 1500) { s.theta += 0.006; s.dirty = true; }
        if (s.goal) { const gl = s.goal, e = 0.2; s.theta += angDiff(gl.theta ?? s.theta, s.theta) * e; s.phi += ((gl.phi ?? s.phi) - s.phi) * e; s.dist += ((gl.dist ?? s.dist) - s.dist) * e;
          if (gl.target) s.target.lerp(new T.Vector3(...gl.target), e);
          if (Math.abs(angDiff(gl.theta ?? s.theta, s.theta)) < 0.002 && Math.abs((gl.dist ?? s.dist) - s.dist) < 0.002 && (!gl.target || s.target.distanceTo(new T.Vector3(...gl.target)) < 0.001)) s.goal = null; s.dirty = true; }
        if (!s.dirty) return; s.dirty = false;
        const bpm = s.mode === 'blueprint'; if (bpm) s.phi = 0;
        const cam = s.cam();
        cam.position.set(s.target.x + s.dist * Math.sin(s.theta) * Math.cos(s.phi), s.target.y + s.dist * Math.sin(s.phi), s.target.z + s.dist * Math.cos(s.theta) * Math.cos(s.phi));
        if (bpm) { const hh = s.dist * TAN, a = s.w / Math.max(1, s.h); ortho.left = -hh * a; ortho.right = hh * a; ortho.top = hh; ortho.bottom = -hh; ortho.updateProjectionMatrix(); }
        const ins = !bpm && s.w > 560 ? P.insetLeft || 0 : 0; // geser model ke kanan bila panel penjelajah terbuka
        if (ins) cam.setViewOffset(s.w, s.h, -ins * 0.45, 0, s.w, s.h); else if (cam.view?.enabled) cam.clearViewOffset();
        cam.lookAt(s.target);
        renderer.render(scene, cam);
        placeLabels(s, cam, labelBox.current, P.selected);
        drawCallouts(s, cam, callRef.current, P);
        const vName = viewOf(s.theta);
        const o = orient.current; if (o) { const [l, r] = vName === 'anterior' ? ['Kanan pasien', 'Kiri pasien'] : vName === 'posterior' ? ['Kiri pasien', 'Kanan pasien'] : vName === 'right' ? ['Posterior', 'Anterior'] : ['Anterior', 'Posterior'];
          if (o.dataset.v !== vName) { o.dataset.v = vName; o.children[0].textContent = `◀ ${l}`; o.children[1].textContent = VIEW_NAME[vName]; o.children[2].textContent = `${r} ▶`; } }
        if (s.lastView !== vName) { s.lastView = vName; P.onView?.(vName); }
        if (bpm) drawBlueprint(s, wrap.current, dim.current, tblock.current, P.bp, vName);
      };
      tick();
      setState('building');
    }).catch(e => { if (!dead) { setErrMsg(e.message); setState('error'); } });
    return () => { dead = true; cancelAnimationFrame(raf); ro?.disconnect(); const s = st.current; if (s) { s.renderer.dispose(); s.floor.material.map?.dispose(); } st.current = null; };
  }, []);

  // Model sesuai jenis kelamin (dibangun asinkron agar indikator sempat tampil)
  useEffect(() => {
    const s = st.current; if (!s || (state !== 'building' && state !== 'ready')) return;
    const want = sex === 'female' ? 'female' : 'male';
    if (s.body?.sex === want) { if (state !== 'ready') setState('ready'); return; }
    if (state === 'ready') { setState('building'); return; }
    const t = setTimeout(() => {
      try {
        if (s.body) s.scene.remove(s.body.root);
        s.body = buildBody(s.T, want, (wrap.current?.clientWidth || 999) < 640); s.scene.add(s.body.root); s.mode = null; s.dirty = true;
        setState('ready');
      } catch (e) { setErrMsg(e.message || 'Model gagal dibangun.'); setState('error'); }
    }, 40);
    return () => clearTimeout(t);
  }, [state, sex]);

  // Mode, lapisan & transparansi
  useEffect(() => {
    const s = st.current; if (state !== 'ready' || !s?.body) return;
    const bpm = mode === 'blueprint', B = s.body; const was = s.mode; s.mode = bpm ? 'blueprint' : 'anatomy';
    for (const m of B.meshes) m.visible = bpm ? m.userData.layer === 'bone' : !!systems[m.userData.sys];
    for (const m of B.extras) m.visible = !bpm && !!systems.integ && opac.skin > 0.55;
    for (const m of B.meshes) if (m.userData.layer === 'bone') m.material = bpm ? B.bpFill : m.userData.mat;
    for (const h of B.hulls) h.visible = bpm;
    const so = split ? Math.min(opac.skin, 0.35) : opac.skin;
    B.skinMat.opacity = so; B.skinMat.depthWrite = so > 0.95;
    B.muscleMat.opacity = opac.muscle; B.muscleMat.depthWrite = opac.muscle > 0.95;
    for (const bm of B.boneMats) { bm.opacity = opac.bone; bm.depthWrite = opac.bone > 0.95; }
    const sp = split && !bpm; B.skinMat.clippingPlanes = sp ? [B.planes.left] : []; B.muscleMat.clippingPlanes = sp ? [B.planes.right] : [];
    for (const m of [B.skinMat, B.muscleMat, ...B.boneMats]) m.needsUpdate = true;
    s.floor.visible = !bpm;
    if (was && was !== s.mode) s.goal = { theta: bpm ? snapTheta(s.theta) : s.theta, phi: bpm ? 0 : 0.06, dist: HOME, target: [0, CENTER_Y, 0] };
    s.dirty = true;
  }, [state, sex, systems, opac, split, mode]);

  useEffect(() => { const s = st.current; if (s) s.dirty = true; }, [labels, insetLeft]);

  useEffect(() => { const s = st.current; if (s) s.dirty = true; }, [bp]);

  // Penanda
  useEffect(() => {
    const s = st.current; if (state !== 'ready' || !s) return;
    const T = s.T; while (s.markerGroup.children.length) { const c = s.markerGroup.children.pop(); c.traverse(o => o.geometry?.dispose?.()); }
    s.markers = [];
    for (const set of sets) (set.markers || []).forEach((m, i) => {
      const g = new T.Group(); g.position.set(m.x, m.y, m.z);
      const col = new T.Color(set.color); const sel = selected && selected.set === set.id && selected.i === i;
      const dot = new T.Mesh(new T.SphereGeometry(sel ? 0.014 : 0.0105, 16, 12), new T.MeshBasicMaterial({ color: col, depthTest: false, transparent: true, toneMapped: false }));
      dot.renderOrder = 10; g.add(dot);
      const ring = new T.Mesh(new T.RingGeometry(0.017, sel ? 0.028 : 0.022, 32), new T.MeshBasicMaterial({ color: col, transparent: true, opacity: set.active ? 0.85 : 0.4, side: T.DoubleSide, depthTest: false, toneMapped: false }));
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
    const s = st.current; const pts = new Map(); let down = null, pinch = null, lastHover = 0;
    const ndc = e => { const r = el.getBoundingClientRect(); return new s.T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); };
    const pick = e => {
      s.ray.setFromCamera(ndc(e), s.cam());
      const mk = s.ray.intersectObjects(s.markers.map(x => x.dot), false)[0];
      if (mk) return { marker: mk.object.userData.marker };
      const P = props.current, bpm = s.mode === 'blueprint', sp = P.split && !bpm, so = sp ? Math.min(P.opac.skin, 0.35) : P.opac.skin;
      const cand = s.body.meshes.filter(o => o.visible);
      const hit = s.ray.intersectObjects(cand, false).find(h => { const L = h.object.userData.layer, x = h.point.x; // lewati lapisan transparan & sisi yang terpotong
        if (L === 'skin') return so >= 0.55 && !(sp && x < 0);
        if (L === 'muscle') return P.opac.muscle >= 0.55 && !(sp && x > 0);
        if (L === 'bone') return bpm || P.opac.bone >= 0.4;
        return true; });
      if (!hit) return null;
      const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new s.T.Vector3(0, 0, 1);
      const { layer, code, label: lb } = hit.object.userData;
      const p = hit.point; const label = layer === 'skin' ? skinLabel([p.x, p.y, p.z], s.body.sex) : layer === 'muscle' ? muscleLabel([p.x, p.y, p.z], s.body.sex) : lb;
      const side = sideFromLabel(lb) || sideOf(p.x);
      return { point: p, normal: n, layer, code, label, side, sys: hit.object.userData.sys };
    };
    const onDown = e => { el.setPointerCapture?.(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); s.goal = null; s.drag = true; s.idle = Date.now();
      if (pts.size === 1) down = { x: e.clientX, y: e.clientY, t: Date.now(), pan: e.button === 2 || e.shiftKey, moved: 0 };
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: s.dist, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; } };
    const onMove = e => {
      if (!pts.has(e.pointerId)) { if (e.pointerType === 'mouse') { const now = performance.now(); if (now - lastHover < 70) return; lastHover = now;
        const r = pick(e); setTip(r && !r.marker ? { x: e.offsetX, y: e.offsetY, text: `${r.label} · ${SIDE[r.side]}` } : null); props.current.onHover?.(r); } return; }
      const prev = pts.get(e.pointerId); const dx = e.clientX - prev.x, dy = e.clientY - prev.y; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (down) down.moved += Math.abs(dx) + Math.abs(dy);
      if (pts.size === 2 && pinch) { const [a, b] = [...pts.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); s.dist = clamp(pinch.dist * (pinch.d / Math.max(1, d)), 0.6, 6);
        const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2; pan(s, cx - pinch.cx, cy - pinch.cy, el); pinch.cx = cx; pinch.cy = cy; s.dirty = true; return; }
      if (down?.pan) pan(s, dx, dy, el); else { s.theta -= dx * 0.008; if (s.mode !== 'blueprint') s.phi = clamp(s.phi + dy * 0.006, -1.2, 1.35); }
      s.dirty = true; setTip(null);
    };
    const onUp = e => {
      pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) { s.drag = false; s.idle = Date.now(); }
      if (down && pts.size === 0) {
        const tap = down.moved < 8 && Date.now() - down.t < 500; down = null;
        if (tap) { const r = pick(e); const P = props.current;
          if (r?.marker) P.onSelect?.(r.marker);
          else if (r && P.editable && P.adding) P.onPick?.({ x: r3(r.point.x), y: r3(r.point.y), z: r3(r.point.z), nx: r3(r.normal.x), ny: r3(r.normal.y), nz: r3(r.normal.z), anatomy: r.label, anatomy_code: r.code, layer: r.layer, side: r.side });
          else if (r) { const rect = el.getBoundingClientRect(); if (!P.onInfo) setTip({ x: e.clientX - rect.left, y: e.clientY - rect.top, text: `${r.label} · ${SIDE[r.side]}`, sticky: true }); else setTip(null); P.onSelect?.(null); P.onInfo?.({ code: r.layer === 'muscle' ? 'muscle' : r.code, label: r.label, sys: r.sys, side: r.side, layer: r.layer }); } else { setTip(null); P.onInfo?.(null); } }
      }
    };
    const onWheel = e => { e.preventDefault(); s.goal = null; s.idle = Date.now(); s.dist = clamp(s.dist * (e.deltaY > 0 ? 1.1 : 0.9), 0.6, 6); s.dirty = true; };
    const onDbl = e => { const r = pick(e); if (r && !r.marker) { const bpm = s.mode === 'blueprint'; s.goal = { theta: s.theta, phi: s.phi, dist: 1.25, target: [bpm ? 0 : r.point.x, r.point.y, bpm ? 0 : r.point.z] }; } };
    const ctx = e => e.preventDefault();
    const leave = () => { if (!pts.size) setTip(t => (t?.sticky ? t : null)); };
    el.addEventListener('pointerdown', onDown); el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onUp);
    el.addEventListener('wheel', onWheel, { passive: false }); el.addEventListener('dblclick', onDbl); el.addEventListener('contextmenu', ctx); el.addEventListener('pointerleave', leave);
    return () => { el.removeEventListener('pointerdown', onDown); el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerup', onUp); el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('wheel', onWheel); el.removeEventListener('dblclick', onDbl); el.removeEventListener('contextmenu', ctx); el.removeEventListener('pointerleave', leave); };
  }, [state]);

  const bpm = mode === 'blueprint';
  return (
    <div ref={wrap} className={`b3-view${adding ? ' adding' : ''}${bpm ? ' bp' : ' dk'}`} style={{ height }}>
      <canvas ref={canvasRef} className="b3-canvas" aria-label="Model anatomi 3D: seret untuk memutar, cubit atau roda untuk zoom, dua jari atau klik kanan untuk menggeser" />
      {bpm && state === 'ready' && <svg ref={dim} className="b3-dim" aria-hidden="true" />}
      {bpm && state === 'ready' && <div ref={tblock} className="b3-tblock" />}
      {!bpm && state === 'ready' && <svg ref={callRef} className="b3-call" aria-hidden="true" />}
      <div ref={labelBox} className="b3-labels" aria-hidden="true" />
      {state === 'ready' && !bpm && <div ref={orient} className="b3-orient" aria-hidden="true"><span /><b /><span /></div>}
      {tip && <span className="b3-tip" style={{ left: tip.x, top: tip.y }}>{tip.text}</span>}
      {(state === 'loading' || state === 'building') && <div className="b3-state"><span className="b3-spin" aria-hidden="true" />{state === 'loading' ? 'Memuat pustaka 3D…' : 'Membangun model anatomi…'}</div>}
      {state === 'error' && <div className="b3-state err"><b>Model 3D tidak dapat dimuat</b><small>{errMsg}</small><small>Penandaan fisik dan checklist tetap dapat dilakukan tanpa peta 3D.</small></div>}
    </div>
  );
});
export default Body3D;

const DEFAULT_SYS = { integ: true }, DEFAULT_OPAC = { skin: 1, muscle: 1, bone: 1 };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r3 = v => Math.round(v * 1000) / 1000;
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
const snapTheta = t => Math.round(t / (Math.PI / 2)) * (Math.PI / 2);
const viewOf = th => { const c = Math.cos(th), sn = Math.sin(th); return c > 0.707 ? 'anterior' : c < -0.707 ? 'posterior' : sn < 0 ? 'right' : 'left'; };
const curGoal = s => ({ theta: s.theta, phi: s.phi, dist: s.dist, target: [s.target.x, s.target.y, s.target.z] });
const nf = (v, d = 1) => Number(v).toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function pan(s, dx, dy, el) {
  const T = s.T; const k = (s.dist * 0.55) / Math.max(1, el.clientHeight);
  const right = new T.Vector3().subVectors(s.cam().position, s.target).cross(new T.Vector3(0, 1, 0)).normalize();
  s.target.add(right.multiplyScalar(dx * k)).add(new T.Vector3(0, dy * k, 0));
  s.target.y = clamp(s.target.y, 0, 1.9); s.target.x = clamp(s.target.x, -0.8, 0.8); s.target.z = clamp(s.target.z, -0.8, 0.8);
}

/* Grid skala, garis dimensi tinggi total, dan blok judul — dihitung ulang tiap frame dari kamera ortografik.
   1 kotak besar = 1 cm pada gambar berskala = `scale` cm ukuran asli; 1 kotak kecil = 2 mm gambar. */
function drawBlueprint(s, wrap, svg, tb, bp, vName) {
  if (!wrap || !svg || !bp?.height) return;
  const T = s.T, w = s.w, h = s.h, H = bp.height, scale = bp.scale || 10;
  const pxU = h / (2 * s.dist * TAN);                     // piksel layar per satuan model
  const major = (scale * MODEL_TOP / H) * pxU;             // piksel per 1 cm gambar (= scale cm asli)
  const proj = (x, y, z) => { const v = new T.Vector3(x, y, z).project(s.ortho); return [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h]; };
  const [mx, fy] = proj(0, 0, 0), [, ty] = proj(0, MODEL_TOP, 0);
  const minorOn = major / 5 >= 4;
  wrap.style.setProperty('--bp-major', `${major}px`); wrap.style.setProperty('--bp-minor', `${minorOn ? major / 5 : major}px`);
  wrap.style.setProperty('--bp-ox', `${mx}px`); wrap.style.setProperty('--bp-oy', `${fy}px`);
  const left = w < 560;                                    // ponsel: garis dimensi di kiri, blok judul di kanan
  const dx = left ? clamp(mx - 0.47 * pxU, 30, w) : clamp(mx + 0.47 * pxU, 0, w - 40), sg = left ? -1 : 1, lx = mx + sg * 0.12 * pxU, fx = mx - sg * 0.45 * pxU;
  const key = [left, w, h, Math.round(mx), Math.round(fy), Math.round(ty), H, scale, vName, bp.source].join('|');
  if (svg.dataset.k === key) return; svg.dataset.k = key;
  const drawCm = H / scale;
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.setAttribute('width', w); svg.setAttribute('height', h);
  svg.innerHTML = `
    <line class="mid" x1="${mx}" y1="${ty - 18}" x2="${mx}" y2="${fy + 14}"/>
    <line class="ext" x1="${lx}" y1="${ty}" x2="${dx + sg * 10}" y2="${ty}"/><line class="ext" x1="${fx}" y1="${fy}" x2="${dx + sg * 10}" y2="${fy}"/>
    <line class="dl" x1="${dx}" y1="${ty}" x2="${dx}" y2="${fy}"/>
    <path class="ar" d="M${dx - 4} ${ty + 9} L${dx} ${ty} L${dx + 4} ${ty + 9}M${dx - 4} ${fy - 9} L${dx} ${fy} L${dx + 4} ${fy - 9}"/>
    <text class="dt" transform="translate(${dx + (left ? -5 : 14)} ${(ty + fy) / 2}) rotate(-90)" text-anchor="middle">TINGGI TOTAL ${nf(H, 0)} cm · gambar ${nf(drawCm)} cm</text>`;
  if (tb) tb.innerHTML = `<div><i>TAMPAK</i><b>${VIEW_NAME[vName].toUpperCase()}</b></div><div><i>SKALA</i><b>1:${scale}</b><small>1 cm gambar = ${scale} cm asli</small></div>
    <div><i>TINGGI ASLI → GAMBAR</i><b>${nf(H, 0)} → ${nf(drawCm)} cm</b><small>${esc(bp.source || '')}</small></div>`;
}

/* Label penanda (nomor + sisi) mengikuti proyeksi titik 3D; meredup bila di sisi belakang model */
function placeLabels(s, cam, box, selected) {
  if (!box) return;
  const T = s.T; const w = s.w, h = s.h;
  while (box.children.length > s.markers.length) box.lastChild.remove();
  while (box.children.length < s.markers.length) { const d = document.createElement('span'); d.className = 'b3-lbl'; box.appendChild(d); }
  const camDir = new T.Vector3(), fwd = new T.Vector3(); cam.getWorldDirection(fwd);
  s.markers.forEach((x, idx) => {
    const d = box.children[idx]; const wp = new T.Vector3(x.m.x, x.m.y, x.m.z); const p = wp.clone().project(cam);
    if (cam.isOrthographicCamera) camDir.copy(fwd).negate(); else camDir.subVectors(cam.position, wp).normalize();
    const facing = x.m.nx == null ? 1 : camDir.dot(new T.Vector3(x.m.nx, x.m.ny, x.m.nz));
    d.style.transform = `translate(${((p.x + 1) / 2) * w}px, ${((1 - p.y) / 2) * h}px)`;
    d.style.display = p.z > 1 ? 'none' : '';
    d.style.setProperty('--c', x.set.color);
    d.classList.toggle('back', facing < -0.05); d.classList.toggle('sel', !!selected && selected.set === x.set.id && selected.i === x.i); d.classList.toggle('dim', !x.set.active);
    d.textContent = `${x.set.tag || ''}${x.i + 1} · ${SIDE[x.m.side] || ''}`;
  });
}

/* Ukuran lembar cetak (cm). Lantai tepat 1 cm dari tepi bawah grid; garis tengah pada garis cm bulat. */
export function sheetLayout(height, scale) {
  const u = height / MODEL_TOP / scale;                    // cm kertas per satuan model
  const wCm = BP_HALF_W * 2 * u, hCm = (BP_Y1 - BP_Y0) * u, floorCm = -BP_Y0 * u;
  const boxW = Math.max(12, 2 * Math.ceil(wCm / 2 + 2.5)), boxH = Math.ceil(hCm - floorCm) + 2;
  return { u, wCm, hCm, floorCm, boxW, boxH, fitsA4: boxH + 3.2 <= 27.6 && boxW <= 19 };
}

/* Lembar cetak berskala A4 (dibuka di iframe tersembunyi). Ukuran dinyatakan dalam cm agar skala tepat bila dicetak 100%. */
export function printBlueprint({ img, height, scale, source, sex, title }) {
  const L = sheetLayout(height, scale), { u, wCm, hCm, floorCm, boxW, boxH } = L;
  const drawCm = height / scale, mid = boxW / 2, yTop = boxH - 1 - drawCm, yFl = boxH - 1, dimX = mid + 0.47 * u;
  const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Cetak biru kerangka 1:${scale}</title><style>
  @page{size:A4 portrait;margin:8mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  body{margin:0;font:9pt system-ui,sans-serif;color:#123f73}
  .sheet{position:relative;width:${boxW}cm;height:${boxH}cm;margin:0 auto;background-color:#123f73;
   background-image:linear-gradient(to top,rgba(255,255,255,.45) 1px,transparent 1px),linear-gradient(to right,rgba(255,255,255,.45) 1px,transparent 1px),
   linear-gradient(to top,rgba(255,255,255,.15) 1px,transparent 1px),linear-gradient(to right,rgba(255,255,255,.15) 1px,transparent 1px);
   background-size:1cm 1cm,1cm 1cm,2mm 2mm,2mm 2mm;background-position:left bottom}
  img{position:absolute;left:${mid - wCm / 2}cm;bottom:${1 - floorCm}cm;width:${wCm}cm;height:${hCm}cm}
  svg{position:absolute;left:0;top:0;width:${boxW}cm;height:${boxH}cm;overflow:visible}
  .tb{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border:1.5px solid #123f73;margin:3mm auto 0;width:${boxW}cm}
  .tb div{padding:1.5mm 2mm;border-right:1px solid #123f73}.tb div:last-child{border:0}.tb i{display:block;font-style:normal;font-size:7pt;opacity:.75}.tb b{font-size:10pt}
  .note{width:${boxW}cm;margin:2mm auto 0;font-size:7.5pt;color:#334}
  </style></head><body>
  <div class="sheet"><img src="${img.url}" alt="Kerangka manusia skala 1:${scale}">
  <svg viewBox="0 0 ${boxW} ${boxH}"><g stroke="#fff" stroke-width=".03" fill="none">
    <line x1="${mid}" y1="${yTop - 0.4}" x2="${mid}" y2="${yFl + 0.4}" stroke-dasharray=".3 .12 .06 .12" opacity=".7"/>
    <line x1="${dimX}" y1="${yTop}" x2="${dimX}" y2="${yFl}"/>
    <line x1="${mid + 0.6}" y1="${yTop}" x2="${dimX + 0.3}" y2="${yTop}" opacity=".7"/><line x1="${mid - 0.45 * u}" y1="${yFl}" x2="${dimX + 0.3}" y2="${yFl}" opacity=".7"/>
    <path d="M${dimX - 0.14} ${yTop + 0.35} L${dimX} ${yTop} L${dimX + 0.14} ${yTop + 0.35}M${dimX - 0.14} ${yFl - 0.35} L${dimX} ${yFl} L${dimX + 0.14} ${yFl - 0.35}"/></g>
   <text transform="translate(${dimX + 0.42} ${yFl - drawCm / 2}) rotate(-90)" text-anchor="middle" fill="#fff" font-size=".32" font-family="system-ui,sans-serif">TINGGI TOTAL ${nf(height, 0)} cm (gambar ${nf(drawCm)} cm)</text>
  </svg></div>
  <div class="tb"><div><i>JUDUL</i><b>${esc(title || 'Kerangka manusia')}</b></div><div><i>SKALA</i><b>1:${scale}</b><br>1 cm gambar = ${scale} cm asli</div>
   <div><i>TINGGI ASLI → GAMBAR</i><b>${nf(height, 0)} cm → ${nf(drawCm)} cm</b></div><div><i>MODEL · SUMBER TINGGI</i><b>${sex === 'female' ? 'Perempuan' : 'Laki-laki'}</b><br>${esc(source || '')}</div></div>
  <p class="note">Cetak pada skala 100% ("Ukuran sebenarnya", tanpa "Sesuaikan ke halaman"). Periksa dengan penggaris: satu kotak besar = 1 cm = ${scale} cm ukuran asli; kotak kecil = 2 mm. Kerangka generik, bukan citra pasien.</p>
  </body></html>`;
  const f = document.createElement('iframe'); f.setAttribute('aria-hidden', 'true'); f.title = 'Cetak biru'; f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
  document.body.appendChild(f); const d = f.contentDocument; d.open(); d.write(html); d.close();
  const go = () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch { /* dibatalkan */ } setTimeout(() => f.remove(), 60000); };
  const im = d.querySelector('img'); if (im.complete) setTimeout(go, 60); else im.onload = () => setTimeout(go, 60);
  return L;
}

/* Label bergaris penunjuk (callout) untuk struktur utama sistem yang tampil; disusun dua kolom kiri/kanan tanpa tumpang tindih. */
const LEVEL = { integ: 0, muscle: 1 };
function drawCallouts(s, cam, svg, P) {
  if (!svg) return;
  if (!P.labels || !s.body || s.mode === 'blueprint') { if (svg.dataset.k) { svg.innerHTML = ''; svg.dataset.k = ''; } return; }
  const T = s.T, w = s.w, h = s.h, sys = P.systems, op = P.opac, sp = P.split;
  const so = sp ? Math.min(op.skin, 0.35) : op.skin;
  const camDir = new T.Vector3(), fwd = new T.Vector3(); cam.getWorldDirection(fwd);
  const c = new T.Vector3(s.target.x, s.target.y, s.target.z).project(cam), cx = ((c.x + 1) / 2) * w;
  const pxU = h / (2 * s.dist * TAN), col = clamp(0.3 * pxU, 70, w / 2 - 120);
  const L = [], R = [], ins = s.w > 560 ? P.insetLeft || 0 : 0;
  for (const [code, text, sy, p, n] of s.body.anchors) {
    if (!sys[sy]) continue;
    const lv = LEVEL[sy] ?? 2, x = p[0];
    const skinCov = sys.integ && so > 0.6 && !(sp && x < 0), muscCov = sys.muscle && op.muscle > 0.6 && !(sp && x > 0);
    if (lv === 2 && (skinCov || muscCov)) continue;
    if (lv === 1 && skinCov) continue;
    if (sy === 'skel' && op.bone < 0.3) continue;
    const wp = new T.Vector3(p[0], p[1], p[2]); camDir.subVectors(cam.position, wp).normalize();
    if (camDir.dot(new T.Vector3(n[0], n[1], n[2])) < -0.15) continue;
    const q = wp.project(cam); if (q.z > 1) continue;
    const ax = ((q.x + 1) / 2) * w, ay = ((1 - q.y) / 2) * h; if (ax < 0 || ax > w || ay < 0 || ay > h) continue;
    (ax < cx ? L : R).push({ text, ax, ay });
  }
  const max = Math.max(3, Math.floor((h - 40) / 22));
  const lay = (arr, left) => { arr.splice(max); arr.sort((a, b) => a.ay - b.ay); let y = 18;
    for (const it of arr) { it.ly = Math.max(it.ay, y); y = it.ly + 20; }
    const over = y - 20 - (h - 14); if (over > 0) for (const it of arr) it.ly -= over; // geser ke atas bila meluber ke bawah
    const x = left ? cx - col : Math.min(w - 8, cx + col);
    return arr.map(it => { const tw = it.text.length * 6.4; let ex = left ? Math.min(x, it.ax - 12) : Math.max(x, it.ax + 12); if (left) ex = Math.max(ex, ins + 10 + tw); else ex = Math.max(it.ax + 6, Math.min(ex, w - 10 - tw)); const tx = left ? ex - 4 : ex + 4;
      return `<g><circle cx="${it.ax}" cy="${it.ay}" r="2.6"/><polyline points="${it.ax},${it.ay} ${ex + (left ? 8 : -8)},${it.ly} ${ex},${it.ly}"/><text x="${tx}" y="${it.ly + 4}" text-anchor="${left ? 'end' : 'start'}">${esc(it.text)}</text></g>`; }).join(''); };
  const html = lay(L, true) + lay(R, false);
  if (svg.dataset.k === html) return; svg.dataset.k = html;
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.setAttribute('width', w); svg.setAttribute('height', h); svg.innerHTML = html;
}
