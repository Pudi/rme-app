/* Mesin geometri anatomi untuk peta lokasi operasi 3D (ORMS).
   Tubuh, kepala, organ padat, dan tulang pipih dibentuk dari medan jarak bertanda (SDF) — puluhan bentuk otot/tulang
   dilebur dengan smooth-union lalu dijadikan mesh dengan "surface nets", sehingga permukaan menyatu tanpa sambungan.
   Organ tubuler (usus, pembuluh, tulang panjang, iga) memakai tabung berjari-jari variabel.
   Satuan meter; tinggi model 1,75; pasien menghadap +z; sisi KANAN pasien = x negatif. Model generik — bukan citra pasien. */

/* ---------- vektor kecil ---------- */
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = a => Math.hypot(a[0], a[1], a[2]);
const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mir = (p, s) => [p[0] * s, p[1], p[2]];
export const MODEL_TOP = 1.75;

/* ---------- primitif SDF ---------- */
// round cone (kapsul berjari-jari variabel) a→b
function cap(a, b, ra, rb, k = 0.02, op = 'u') {
  const ba = sub(b, a), l2 = dot(ba, ba) || 1e-9, r = Math.max(ra, rb);
  return { k, op, ax: norm(ba), box: [Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.min(a[2], b[2]) - r, Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, Math.max(a[2], b[2]) + r],
    f: (x, y, z) => { const px = x - a[0], py = y - a[1], pz = z - a[2]; let t = (px * ba[0] + py * ba[1] + pz * ba[2]) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = px - ba[0] * t, dy = py - ba[1] * t, dz = pz - ba[2] * t; return Math.sqrt(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * t); } };
}
// elipsoid dengan rotasi Euler XYZ atau basis eksplisit [u, v, w]
function rotBasis([rx, ry, rz]) {
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
  // R = Rx·Ry·Rz (urutan 'XYZ' three.js); kolom = sumbu lokal
  const m = [[cy * cz, -cy * sz, sy], [cx * sz + sx * sy * cz, cx * cz - sx * sy * sz, -sx * cy], [sx * sz - cx * sy * cz, sx * cz + cx * sy * sz, cx * cy]];
  return [[m[0][0], m[1][0], m[2][0]], [m[0][1], m[1][1], m[2][1]], [m[0][2], m[1][2], m[2][2]]];
}
function ell(c, r, k = 0.02, rot = null, op = 'u', basis = null) {
  const [u, v, w] = basis || (rot ? rotBasis(rot) : [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
  const R = Math.max(r[0], r[1], r[2]); const ax = [u, v, w][r.indexOf(R)];
  return { k, op, ax, box: [c[0] - R, c[1] - R, c[2] - R, c[0] + R, c[1] + R, c[2] + R],
    f: (x, y, z) => { const px = x - c[0], py = y - c[1], pz = z - c[2];
      const lx = (px * u[0] + py * u[1] + pz * u[2]) / r[0], ly = (px * v[0] + py * v[1] + pz * v[2]) / r[1], lz = (px * w[0] + py * w[1] + pz * w[2]) / r[2];
      const k0 = Math.sqrt(lx * lx + ly * ly + lz * lz); const k1 = Math.sqrt((lx / r[0]) ** 2 + (ly / r[1]) ** 2 + (lz / r[2]) ** 2) || 1e-9; return (k0 * (k0 - 1)) / k1; } };
}
// elipsoid memanjang searah vektor d (sumbu y lokal = d)
function ellAlong(c, d, rAlong, rSide, rDepth, k = 0.02, hint = [0, 0, 1], op = 'u') {
  const v = norm(d); let u = cross(v, hint); if (len(u) < 1e-6) u = cross(v, [1, 0, 0]); u = norm(u); const w = cross(u, v);
  return ell(c, [rSide, rAlong, rDepth], k, null, op, [u, v, w]);
}
// setengah ruang di bawah y0 (untuk meratakan telapak kaki), dibatasi kotak
function below(y0, box, k = 0.004) { return { k, op: 's', box, f: (x, y) => y - y0 }; }

const smin = (a, b, k) => { if (k <= 0) return Math.min(a, b); const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

/* ---------- surface nets ---------- */
export function polygonize(prims, res) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of prims) if (p.op === 'u') for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], p.box[i] - p.k - res * 2); mx[i] = Math.max(mx[i], p.box[i + 3] + p.k + res * 2); }
  const nx = Math.ceil((mx[0] - mn[0]) / res) + 1, ny = Math.ceil((mx[1] - mn[1]) / res) + 1, nz = Math.ceil((mx[2] - mn[2]) / res) + 1;
  const sxy = nx * ny, F = new Float32Array(nx * ny * nz).fill(1);
  for (const p of prims) {
    const pad = p.k + res * 2;
    const i0 = Math.max(0, Math.floor((p.box[0] - pad - mn[0]) / res)), i1 = Math.min(nx - 1, Math.ceil((p.box[3] + pad - mn[0]) / res));
    const j0 = Math.max(0, Math.floor((p.box[1] - pad - mn[1]) / res)), j1 = Math.min(ny - 1, Math.ceil((p.box[4] + pad - mn[1]) / res));
    const k0 = Math.max(0, Math.floor((p.box[2] - pad - mn[2]) / res)), k1 = Math.min(nz - 1, Math.ceil((p.box[5] + pad - mn[2]) / res));
    const f = p.f, k = p.k, s = p.op === 's';
    for (let kk = k0; kk <= k1; kk++) { const z = mn[2] + kk * res;
      for (let j = j0; j <= j1; j++) { const y = mn[1] + j * res; let idx = kk * sxy + j * nx + i0;
        for (let i = i0; i <= i1; i++, idx++) { const d = f(mn[0] + i * res, y, z); F[idx] = s ? -smin(-F[idx], d, k) : smin(F[idx], d, k); } } }
  }
  // satu verteks per sel yang dilintasi permukaan (rata-rata titik potong rusuk)
  const vid = new Int32Array(nx * ny * nz).fill(-1); const pos = [];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const O = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const v = new Float32Array(8);
  for (let kk = 0; kk < nz - 1; kk++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const base = kk * sxy + j * nx + i; let mask = 0;
    for (let c = 0; c < 8; c++) { const val = F[base + O[c][0] + O[c][1] * nx + O[c][2] * sxy]; v[c] = val; if (val < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let ax = 0, ay = 0, az = 0, n = 0;
    for (const [a, b] of E) { if ((v[a] < 0) === (v[b] < 0)) continue; const t = v[a] / (v[a] - v[b]);
      ax += O[a][0] + (O[b][0] - O[a][0]) * t; ay += O[a][1] + (O[b][1] - O[a][1]) * t; az += O[a][2] + (O[b][2] - O[a][2]) * t; n++; }
    vid[base] = pos.length / 3; pos.push(mn[0] + (i + ax / n) * res, mn[1] + (j + ay / n) * res, mn[2] + (kk + az / n) * res);
  }
  const idx = [];
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
  for (let kk = 1; kk < nz - 1; kk++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const p = kk * sxy + j * nx + i, inside = F[p] < 0;
    if (i < nx - 1 && inside !== (F[p + 1] < 0)) quad(vid[p - nx - sxy], vid[p - sxy], vid[p], vid[p - nx], inside);
    if (j < ny - 1 && inside !== (F[p + nx] < 0)) quad(vid[p - 1 - sxy], vid[p - 1], vid[p], vid[p - sxy], inside);
    if (kk < nz - 1 && inside !== (F[p + sxy] < 0)) quad(vid[p - 1 - nx], vid[p - nx], vid[p], vid[p - 1], inside);
  }
  // normal halus dari gradien medan (trilinear), lalu arah segitiga diselaraskan ke luar
  const samp = (x, y, z) => { x = Math.min(nx - 1.001, Math.max(0, x)); y = Math.min(ny - 1.001, Math.max(0, y)); z = Math.min(nz - 1.001, Math.max(0, z));
    const i = x | 0, j = y | 0, k = z | 0, fx = x - i, fy = y - j, fz = z - k, b = k * sxy + j * nx + i;
    const c00 = F[b] * (1 - fx) + F[b + 1] * fx, c10 = F[b + nx] * (1 - fx) + F[b + nx + 1] * fx, c01 = F[b + sxy] * (1 - fx) + F[b + sxy + 1] * fx, c11 = F[b + sxy + nx] * (1 - fx) + F[b + sxy + nx + 1] * fx;
    return (c00 * (1 - fy) + c10 * fy) * (1 - fz) + (c01 * (1 - fy) + c11 * fy) * fz; };
  const nor = new Float32Array(pos.length);
  for (let q = 0; q < pos.length; q += 3) {
    const gx = (pos[q] - mn[0]) / res, gy = (pos[q + 1] - mn[1]) / res, gz = (pos[q + 2] - mn[2]) / res;
    const n = norm([samp(gx + 1, gy, gz) - samp(gx - 1, gy, gz), samp(gx, gy + 1, gz) - samp(gx, gy - 1, gz), samp(gx, gy, gz + 1) - samp(gx, gy, gz - 1)]);
    nor[q] = n[0]; nor[q + 1] = n[1]; nor[q + 2] = n[2];
  }
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const e1 = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], e2 = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    if (dot(cross(e1, e2), [nor[a], nor[a + 1], nor[a + 2]]) < 0) { const tmp = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = tmp; }
  }
  return { position: new Float32Array(pos), normal: nor, index: pos.length / 3 > 65535 ? new Uint32Array(idx) : new Uint16Array(idx) };
}

/* ---------- kerangka proporsi (landmark sendi) ---------- */
export function frame(sex) {
  const F = sex === 'female', a = 0.32;
  const S = [F ? 0.172 : 0.197, 1.372, -0.006];
  const dA = norm([Math.sin(a), -Math.cos(a), 0.02]);
  const ua = F ? 0.288 : 0.3, fa = F ? 0.246 : 0.258;
  const E = add(S, mul(dA, ua));
  const dF = norm([Math.sin(a) * 0.92, -Math.cos(a), 0.14]);
  const W = add(E, mul(dF, fa));
  const H = [F ? 0.097 : 0.09, 0.905, 0], K = [F ? 0.086 : 0.086, 0.488, 0.012], A = [F ? 0.082 : 0.084, 0.078, -0.014];
  return { F, S, dA, ua, fa, E, dF, W, H, K, A };
}
// geometri tangan (posisi relaksasi, telapak menghadap paha)
function handGeo(fr, s) {
  const W = mir(fr.W, s), dF = mir(fr.dF, s), z = [0, 0, 1];
  const pT = norm(cross(dF, z)); const pm = mul(pT, s); // arah tebal telapak (ke medial = ke tubuh)
  const base = add(W, mul(dF, 0.088));
  const fingers = [[0.019, 0.07], [0.006, 0.078], [-0.007, 0.073], [-0.019, 0.058]].map(([o, l]) => {
    const b0 = add(base, [0, 0, o]); const tip = add(add(b0, mul(dF, l * 0.9)), mul(pm, 0.018)); return [b0, add(lerp(b0, tip, 0.55), mul(pm, 0.004)), tip];
  });
  const tb = add(add(add(W, mul(dF, 0.028)), [0, 0, 0.018]), mul(pm, 0.006)); const tdir = norm(add(add(mul(dF, 0.82), [0, 0, 0.45]), mul(pm, 0.2)));
  const thumb = [tb, add(tb, mul(tdir, 0.028)), add(tb, mul(tdir, 0.05))];
  return { W, dF, pm, fingers, thumb };
}

/* ---------- kulit (permukaan tubuh) ---------- */
function bodyPrims(sex) {
  const fr = frame(sex), F = fr.F, P = [];
  const u = p => P.push(p);
  // badan inti
  u(ell([0, 0.935, -0.006], F ? [0.163, 0.092, 0.11] : [0.148, 0.085, 0.102], 0.05));
  u(ell([0, 1.0, 0.01], F ? [0.14, 0.07, 0.096] : [0.134, 0.07, 0.095], 0.05));
  u(ell([0, 1.1, 0.01], F ? [0.114, 0.105, 0.084] : [0.12, 0.11, 0.09], 0.06));
  u(ell([0, 1.275, -0.006], F ? [0.128, 0.145, 0.09] : [0.145, 0.158, 0.1], 0.06));
  u(ell([0, 1.36, -0.012], F ? [0.135, 0.045, 0.08] : [0.152, 0.048, 0.088], 0.05));
  for (const s of [-1, 1]) u(cap([s * 0.03, 1.47, -0.03], [s * (F ? 0.15 : 0.17), 1.405, -0.018], F ? 0.03 : 0.036, 0.02, 0.04)); // trapezius
  u(ell([0, 1.405, 0.012], [F ? 0.118 : 0.132, 0.046, 0.074], 0.04)); // dada atas / regio klavikula
  u(ell([0, 1.2, -0.032], [F ? 0.108 : 0.116, 0.17, 0.086], 0.05)); // ketebalan punggung (prosesus spinosus)
  u(ell([0, 1.175, 0.0], [F ? 0.138 : 0.15, 0.075, 0.094], 0.05)); // iga bawah
  for (const s of [-1, 1]) {
    if (F) { u(ell([s * 0.066, 1.252, 0.066], [0.052, 0.05, 0.046], 0.03)); P[P.length - 1].tag = 'breast'; u(ell([s * 0.068, 1.24, 0.074], [0.044, 0.04, 0.038], 0.025)); P[P.length - 1].tag = 'breast'; u(ell([s * 0.07, 1.31, 0.05], [0.07, 0.045, 0.035], 0.03, [0, 0, s * 0.25])); P[P.length - 1].tag = 'pect'; }
    else u(ell([s * 0.07, 1.33, 0.056], [0.08, 0.054, 0.04], 0.035, [0, 0, s * 0.25]));
    u(ell([s * (F ? 0.095 : 0.108), 1.28, -0.035], F ? [0.035, 0.08, 0.045] : [0.042, 0.09, 0.052], 0.04)); // latissimus
    u(ell([s * 0.07, 0.905, -0.058], F ? [0.082, 0.09, 0.07] : [0.075, 0.085, 0.062], 0.035)); // gluteus
    u(ellAlong(add(mir(fr.S, s), add(mul(mir(fr.dA, s), 0.035), [s * 0.004, 0, 0])), mir(fr.dA, s), F ? 0.06 : 0.072, F ? 0.036 : 0.044, F ? 0.04 : 0.048, 0.035)); // deltoid
  }
  if (!F) u(ell([0, 1.085, 0.07], [0.07, 0.12, 0.034], 0.04)); // rektus abdominis
  u(ell([0, 1.045, F ? 0.088 : 0.098], [0.006, 0.007, 0.006], 0.004, null, 's')); // umbilikus
  // leher & kepala
  u(cap([0, 1.565, -0.008], [0, 1.43, 0], F ? 0.045 : 0.05, F ? 0.052 : 0.058, 0.03));
  for (const s of [-1, 1]) u(cap([s * 0.035, 1.56, 0], [s * 0.012, 1.455, 0.045], 0.013, 0.012, 0.02));
  u(ell([0, 1.655, -0.006], F ? [0.076, 0.096, 0.096] : [0.078, 0.098, 0.098], 0.03));
  u(ell([0, 1.6, 0.034], F ? [0.06, 0.068, 0.062] : [0.064, 0.07, 0.065], 0.03));
  u(ell([0, 1.566, 0.034], F ? [0.048, 0.03, 0.05] : [0.056, 0.036, 0.055], 0.025));
  u(ell([0, 1.543, 0.068], [0.021, 0.017, 0.019], 0.015));
  u(cap([0, 1.645, 0.091], [0, 1.607, 0.107], 0.007, 0.012, 0.012));
  u(ell([0, 1.603, 0.103], [0.014, 0.01, 0.011], 0.008));
  u(ell([0, 1.671, 0.077], [0.062, 0.014, 0.02], 0.02));
  u(ell([0, 1.575, 0.086], [0.022, 0.0065, 0.01], 0.006));
  for (const s of [-1, 1]) {
    u(ell([s * 0.042, 1.618, 0.069], [0.026, 0.018, 0.018], 0.02));
    u(ell([s * 0.078, 1.632, -0.008], [0.011, 0.03, 0.019], 0.006));
    u(ell([s * 0.032, 1.645, 0.094], [0.016, 0.012, 0.012], 0.01, null, 's')); // rongga mata
  }
  // lengan & tangan
  for (const s of [-1, 1]) {
    const S = mir(fr.S, s), E = mir(fr.E, s), W = mir(fr.W, s), dA = mir(fr.dA, s), dF = mir(fr.dF, s);
    u(cap(S, E, F ? 0.039 : 0.045, F ? 0.031 : 0.036, 0.025));
    u(ellAlong(add(add(S, mul(dA, 0.16)), [0, 0, 0.022]), dA, 0.085, F ? 0.028 : 0.033, F ? 0.029 : 0.035, 0.02));
    u(ellAlong(add(add(S, mul(dA, 0.13)), [0, 0, -0.02]), dA, 0.09, F ? 0.029 : 0.034, F ? 0.026 : 0.03, 0.02));
    u(ell(E, [0.03, 0.03, 0.03], 0.015));
    u(cap(E, W, F ? 0.031 : 0.036, F ? 0.021 : 0.024, 0.02));
    u(ellAlong(add(add(E, mul(dF, 0.075)), [0, 0, 0.008]), dF, 0.075, F ? 0.03 : 0.035, F ? 0.028 : 0.032, 0.02));
    const h = handGeo(fr, s);
    u(ellAlong(add(W, mul(dF, 0.048)), dF, 0.048, 0.015, F ? 0.038 : 0.042, 0.015, h.pm));
    u(ell(add(add(W, mul(dF, 0.03)), [0, 0, 0.02]), [0.017, 0.022, 0.016], 0.012));
    for (const [a, b, c] of h.fingers) { u(cap(a, b, 0.0088, 0.008, 0.008)); u(cap(b, c, 0.008, 0.0068, 0.006)); }
    u(cap(h.thumb[0], h.thumb[1], 0.011, 0.0095, 0.01)); u(cap(h.thumb[1], h.thumb[2], 0.0095, 0.008, 0.006));
  }
  // tungkai & kaki
  for (const s of [-1, 1]) {
    const H = mir(fr.H, s), K = mir(fr.K, s), A = mir(fr.A, s), med = -s;
    u(cap(H, K, F ? 0.098 : 0.088, F ? 0.052 : 0.05, 0.03));
    u(ellAlong(add(lerp(H, K, 0.45), [0, 0, 0.03]), sub(K, H), 0.17, F ? 0.058 : 0.055, 0.05, 0.03));
    u(ellAlong(add(lerp(H, K, 0.3), [med * 0.035, 0, 0]), sub(K, H), 0.13, 0.045, 0.05, 0.03));
    u(ellAlong(add(lerp(H, K, 0.5), [0, 0, -0.035]), sub(K, H), 0.16, 0.05, 0.045, 0.03));
    u(ell(add(K, [0, 0, 0.012]), [0.043, 0.046, 0.042], 0.02));
    u(ell(add(K, [0, 0, 0.045]), [0.022, 0.026, 0.012], 0.012));
    u(cap(K, A, F ? 0.044 : 0.046, 0.027, 0.025));
    u(ellAlong(add(lerp(K, A, 0.28), [0, 0, -0.03]), sub(A, K), 0.11, F ? 0.04 : 0.044, F ? 0.038 : 0.042, 0.03));
    u(ell(A, [0.029, 0.03, 0.031], 0.015));
    u(ell(add(A, [med * 0.024, 0.002, 0]), [0.01, 0.012, 0.012], 0.008)); u(ell(add(A, [-med * 0.025, -0.004, -0.004]), [0.009, 0.011, 0.011], 0.008));
    u(ell([A[0], 0.036, -0.035], [0.03, 0.033, 0.036], 0.02));
    u(ell([A[0] + s * 0.004, 0.03, 0.055], [0.04, 0.028, 0.1], 0.025));
    u(ell([A[0] + s * 0.008, 0.017, 0.14], [0.042, 0.015, 0.035], 0.015));
    u(ell([A[0] + med * 0.022, 0.019, 0.172], [0.013, 0.012, 0.016], 0.008)); // ibu jari kaki
  }
  u(below(0.0, [-0.2, -0.05, -0.12, 0.2, 0.02, 0.25], 0.006));
  return P;
}
function hairPrims(sex) {
  const F = sex === 'female', P = [];
  if (F) {
    P.push(ell([0, 1.664, -0.014], [0.085, 0.104, 0.106], 0.02));
    P.push(ell([0, 1.55, -0.07], [0.078, 0.11, 0.04], 0.04));
    P.push(ell([0, 1.6, 0.075], [0.072, 0.085, 0.07], 0.012, null, 's'));
    P.push(ell([0, 1.52, 0.02], [0.11, 0.06, 0.08], 0.02, null, 's'));
  } else {
    P.push(ell([0, 1.672, -0.012], [0.083, 0.095, 0.1], 0.02));
    P.push(ell([0, 1.603, 0.06], [0.085, 0.072, 0.085], 0.012, null, 's'));
    P.push(ell([0, 1.575, -0.01], [0.1, 0.05, 0.12], 0.02, null, 's'));
    P.push(ell([0, 1.62, 0.0], [0.1, 0.03, 0.08], 0.01, null, 's'));
  }
  return P;
}

/* ---------- bantuan three.js ---------- */
function geoFrom(T, d) {
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(d.position, 3)); g.setAttribute('normal', new T.BufferAttribute(d.normal, 3)); g.setIndex(new T.BufferAttribute(d.index, 1));
  g.computeBoundingSphere(); return g;
}
const cache = new Map();
function sdfGeo(T, key, prims, res) { if (!cache.has(key)) cache.set(key, polygonize(prims, res)); return geoFrom(T, cache.get(key)); }
// tabung berjari-jari variabel sepanjang kurva Catmull-Rom
export function tube(T, pts, rFn, segs = 48, radial = 10) {
  const curve = new T.CatmullRomCurve3(pts.map(p => new T.Vector3(...p)), false, 'centripetal');
  const fr = curve.computeFrenetFrames(segs, false); const pos = [], nor = [], idx = [];
  for (let i = 0; i <= segs; i++) { const t = i / segs, P = curve.getPointAt(t), N = fr.normals[i], B = fr.binormals[i], r = typeof rFn === 'function' ? rFn(t) : rFn;
    for (let j = 0; j <= radial; j++) { const a = (j / radial) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const nx = c * N.x + s * B.x, ny = c * N.y + s * B.y, nz = c * N.z + s * B.z; pos.push(P.x + r * nx, P.y + r * ny, P.z + r * nz); nor.push(nx, ny, nz); } }
  for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) { const a = i * (radial + 1) + j, b = a + radial + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  for (const [i, sign] of [[0, -1], [segs, 1]]) { // tutup ujung
    const t = i / segs, P = curve.getPointAt(t), Tn = curve.getTangentAt(t).multiplyScalar(sign), c0 = pos.length / 3; pos.push(P.x, P.y, P.z); nor.push(Tn.x, Tn.y, Tn.z);
    for (let j = 0; j < radial; j++) { const a = i * (radial + 1) + j; if (sign < 0) idx.push(c0, a + 1, a); else idx.push(c0, a, a + 1); }
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setIndex(idx); g.computeBoundingSphere(); return g;
}
export function merge(T, geos) {
  const pos = [], nor = [], idx = []; let off = 0;
  for (const g0 of geos) { const g = g0.index ? g0 : g0; const p = g.attributes.position.array, n = g.attributes.normal.array;
    for (let i = 0; i < p.length; i++) { pos.push(p[i]); nor.push(n[i]); }
    if (g.index) for (const i of g.index.array) idx.push(i + off); else for (let i = 0; i < p.length / 3; i++) idx.push(i + off);
    off += p.length / 3; g0.dispose(); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setIndex(idx); g.computeBoundingSphere(); return g;
}
const placed = (T, geo, p, s, r) => { const m = new T.Matrix4().compose(new T.Vector3(...p), new T.Quaternion().setFromEuler(new T.Euler(...(r || [0, 0, 0]))), new T.Vector3(...(s || [1, 1, 1]))); geo.applyMatrix4(m); return geo; };

/* ---------- tubuh lengkap ---------- */
export function buildSkin(T, sex, res = 0.0058) {
  return { skin: sdfGeo(T, `skin:${sex}:${res}`, bodyPrims(sex), res), hair: sdfGeo(T, `hair:${sex}`, hairPrims(sex), 0.005) };
}
export function buildEyes(T) {
  const out = [];
  for (const s of [-1, 1]) { out.push(['eye', placed(T, new T.SphereGeometry(0.0118, 20, 14), [s * 0.032, 1.645, 0.0815])]); out.push(['iris', placed(T, new T.SphereGeometry(0.0055, 16, 10), [s * 0.032, 1.645, 0.0925], [1, 1, 0.4])]); }
  return out;
}

/* ---------- organ ---------- */
export function buildOrgans(T, sex) {
  const F = sex === 'female', O = [];
  const o = (code, label, color, geo) => O.push({ code, label, color, geo });
  const sdf = (key, prims, res = 0.0032) => sdfGeo(T, `org:${key}`, prims, res);
  o('brain', 'Otak', 0xe6b0b3, sdf('brain', [ell([-0.033, 1.672, -0.008], [0.04, 0.06, 0.086], 0.012), ell([0.033, 1.672, -0.008], [0.04, 0.06, 0.086], 0.012),
    ell([0, 1.618, -0.06], [0.05, 0.028, 0.035], 0.015), cap([0, 1.625, -0.03], [0, 1.56, -0.025], 0.013, 0.011, 0.012)]));
  o('thyroid', 'Tiroid', 0xb9475e, sdf('thy', [ell([-0.018, 1.455, 0.04], [0.011, 0.02, 0.009], 0.01), ell([0.018, 1.455, 0.04], [0.011, 0.02, 0.009], 0.01), cap([-0.012, 1.45, 0.046], [0.012, 1.45, 0.046], 0.005, 0.005, 0.006)]));
  o('trachea', 'Trakea & bronkus', 0xe6dccf, merge(T, [tube(T, [[0, 1.49, 0.036], [0, 1.41, 0.028], [0, 1.33, 0.015]], 0.0085, 24, 12),
    tube(T, [[0, 1.335, 0.015], [-0.02, 1.315, 0.008], [-0.045, 1.29, 0]], 0.006, 12, 10), tube(T, [[0, 1.335, 0.015], [0.022, 1.315, 0.008], [0.05, 1.285, 0]], 0.006, 12, 10)]));
  o('esophagus', 'Esofagus', 0xd5877a, tube(T, [[0, 1.5, 0.016], [0, 1.4, -0.006], [0.002, 1.28, -0.025], [0.012, 1.19, -0.02], [0.03, 1.165, 0.0]], 0.0062, 32, 10));
  for (const s of [-1, 1]) {
    const lung = [ell([s * 0.073, 1.272, -0.006], [0.058, 0.108, 0.074], 0.03), cap([s * 0.062, 1.32, -0.006], [s * 0.05, 1.39, 0], 0.045, 0.018, 0.03), ell([s * 0.076, 1.198, -0.004], [0.064, 0.038, 0.074], 0.03),
      ell([0, 1.27, 0.02], [0.03, 0.13, 0.06], 0.012, null, 's')];
    if (s > 0) lung.push(ell([0.03, 1.225, 0.05], [0.05, 0.058, 0.05], 0.01, null, 's'));
    o(s < 0 ? 'lung_r' : 'lung_l', s < 0 ? 'Paru kanan' : 'Paru kiri', 0xe39aa3, sdf(`lung${s}`, lung, 0.0035));
  }
  o('heart', 'Jantung', 0x9d1d28, sdf('heart', [ell([0.016, 1.236, 0.04], [0.047, 0.057, 0.042], 0.03, [0, 0, -0.55]), cap([0.02, 1.242, 0.04], [0.062, 1.193, 0.064], 0.04, 0.011, 0.03),
    ell([-0.006, 1.272, 0.02], [0.04, 0.03, 0.035], 0.02)]));
  o('aorta', 'Aorta', 0xc0313a, merge(T, [tube(T, [[0.004, 1.268, 0.036], [0.008, 1.318, 0.03], [0.028, 1.336, 0.002], [0.034, 1.312, -0.034], [0.024, 1.2, -0.045], [0.015, 1.05, -0.046], [0.01, 0.958, -0.04]], t => 0.0115 - t * 0.003, 64, 12),
    tube(T, [[0.01, 0.96, -0.04], [-0.03, 0.93, -0.028], [-0.06, 0.885, -0.008]], 0.0058, 16, 8), tube(T, [[0.01, 0.96, -0.04], [0.04, 0.93, -0.028], [0.065, 0.885, -0.008]], 0.0058, 16, 8),
    tube(T, [[0.016, 1.333, 0.0], [0.012, 1.37, 0.006], [0.02, 1.43, 0.02]], 0.0045, 10, 8), tube(T, [[0.026, 1.335, -0.005], [0.04, 1.37, -0.002], [0.07, 1.41, -0.01]], 0.0045, 10, 8)]));
  o('vena', 'Vena kava', 0x3b5bb5, merge(T, [tube(T, [[-0.02, 1.245, 0.012], [-0.025, 1.15, -0.028], [-0.02, 1.04, -0.036], [-0.016, 0.965, -0.036]], 0.01, 40, 10), tube(T, [[-0.02, 1.27, 0.022], [-0.022, 1.32, 0.018], [-0.024, 1.37, 0.01]], 0.009, 12, 10)]));
  o('liver', 'Hati (hepar)', 0x6e2a1f, sdf('liver', [ell([-0.045, 1.118, 0.02], [0.105, 0.065, 0.08], 0.03, [0, 0, 0.2]), ell([0.035, 1.135, 0.04], [0.065, 0.03, 0.05], 0.03, [0, 0, -0.25]),
    ell([-0.02, 1.035, 0.04], [0.12, 0.04, 0.1], 0.015, null, 's')], 0.0038));
  o('gallbladder', 'Kandung empedu', 0x4f7a34, sdf('gb', [ell([-0.04, 1.074, 0.074], [0.012, 0.022, 0.012], 0.01, [0.5, 0, 0])]));
  o('stomach', 'Lambung', 0xd98c7c, sdf('stomach', [cap([0.025, 1.17, 0.0], [0.06, 1.155, 0.02], 0.02, 0.04, 0.02), cap([0.06, 1.155, 0.02], [0.08, 1.115, 0.035], 0.04, 0.045, 0.02),
    cap([0.08, 1.115, 0.035], [0.065, 1.07, 0.05], 0.045, 0.035, 0.02), cap([0.065, 1.07, 0.05], [0.02, 1.06, 0.055], 0.035, 0.022, 0.02), cap([0.02, 1.06, 0.055], [-0.015, 1.075, 0.045], 0.022, 0.014, 0.015)], 0.0035));
  o('spleen', 'Limpa', 0x5e2440, sdf('spleen', [ell([0.11, 1.13, -0.04], [0.025, 0.055, 0.035], 0.02, [0, 0, -0.3])]));
  o('pancreas', 'Pankreas', 0xe4b679, sdf('panc', [cap([-0.02, 1.07, 0.02], [0.04, 1.08, 0.0], 0.016, 0.012, 0.012), cap([0.04, 1.08, 0.0], [0.09, 1.1, -0.02], 0.012, 0.009, 0.012)]));
  for (const s of [-1, 1]) {
    const y = s < 0 ? 1.04 : 1.055, c = [s * 0.062, y, -0.06];
    o(s < 0 ? 'kidney_r' : 'kidney_l', s < 0 ? 'Ginjal kanan' : 'Ginjal kiri', 0x8a3328, sdf(`kid${s}`, [ell(c, [0.026, 0.05, 0.022], 0.02, [0, 0, s * 0.2]), ell([s * 0.034, y, -0.052], [0.014, 0.014, 0.014], 0.008, null, 's'), ell([s * 0.058, y + 0.052, -0.058], [0.016, 0.01, 0.01], 0.008)]));
    o('ureter', s < 0 ? 'Ureter kanan' : 'Ureter kiri', 0xd9c27a, tube(T, [[s * 0.04, y - 0.01, -0.05], [s * 0.05, 0.98, -0.04], [s * 0.04, 0.92, -0.01], [s * 0.015, 0.89, 0.035]], 0.0028, 24, 6));
  }
  o('bladder', 'Kandung kemih', 0xd9b65c, sdf('bladder', [ell([0, 0.88, 0.05], [0.035, 0.03, 0.032], 0.02)]));
  // usus halus: kurva berkelok dalam rongga abdomen
  const si = []; const rows = 7;
  for (let r = 0; r < rows; r++) { const y = 1.025 - r * 0.019; const dir = r % 2 ? -1 : 1;
    for (let i = 0; i <= 8; i++) { const x = dir * (-0.062 + i * 0.0155); si.push([x, y + Math.sin(i * 1.7 + r) * 0.006, 0.042 + Math.sin(i * 0.9 + r * 1.3) * 0.022]); } }
  o('small_int', 'Usus halus', 0xe9a28c, tube(T, si, 0.0105, 520, 9));
  const colon = [[-0.085, 0.925, 0.045], [-0.09, 0.98, 0.04], [-0.092, 1.04, 0.03], [-0.08, 1.07, 0.04], [-0.04, 1.052, 0.07], [0, 1.036, 0.076], [0.04, 1.05, 0.07], [0.085, 1.08, 0.04],
    [0.096, 1.07, 0.02], [0.096, 1.0, 0.025], [0.09, 0.94, 0.03], [0.06, 0.902, 0.046], [0.025, 0.9, 0.03], [0.01, 0.88, 0.0], [0, 0.86, -0.03], [0, 0.83, -0.04]];
  o('colon', 'Usus besar (kolon)', 0xc98168, tube(T, colon, t => (t < 0.06 ? 0.022 : t > 0.86 ? 0.014 : 0.018) * (1 + 0.13 * Math.sin(t * Math.PI * 2 * 30)), 420, 12));
  o('appendix', 'Apendiks', 0xc98168, tube(T, [[-0.083, 0.918, 0.05], [-0.075, 0.895, 0.056], [-0.068, 0.878, 0.046]], t => 0.0042 * (1 - t * 0.3), 12, 8));
  if (F) {
    o('uterus', 'Rahim (uterus)', 0xc4607f, sdf('uterus', [ell([0, 0.915, 0.026], [0.03, 0.037, 0.024], 0.015, [-0.5, 0, 0]), cap([0, 0.89, 0.012], [0, 0.868, 0.0], 0.013, 0.01, 0.01)]));
    for (const s of [-1, 1]) {
      o('tube', 'Tuba falopii', 0xd98aa6, tube(T, [[s * 0.024, 0.94, 0.028], [s * 0.045, 0.938, 0.026], [s * 0.062, 0.928, 0.018], [s * 0.066, 0.914, 0.01]], 0.0028, 18, 6));
      o(s < 0 ? 'ovary_r' : 'ovary_l', s < 0 ? 'Ovarium kanan' : 'Ovarium kiri', 0xe3a1b5, sdf(`ov${s}`, [ell([s * 0.057, 0.917, 0.012], [0.014, 0.009, 0.009], 0.008)], 0.0025));
    }
  } else o('prostate', 'Prostat', 0xc99a73, sdf('prostate', [ell([0, 0.855, 0.025], [0.017, 0.014, 0.015], 0.01)], 0.0025));
  return O;
}

/* ---------- kerangka ---------- */
function spineZ(y) { // lordosis servikal, kifosis torakal, lordosis lumbal
  if (y > 1.44) return -0.03 + (y - 1.44) * 0.12;
  if (y > 1.13) return -0.058 - Math.sin(((1.44 - y) / 0.31) * Math.PI) * 0.016;
  return -0.05 + Math.sin(((1.13 - y) / 0.15) * Math.PI) * 0.014;
}
export function buildSkeleton(T, sex) {
  const fr = frame(sex), F = fr.F, B = [];
  const b = (code, label, geo) => B.push({ code, label, geo });
  const sdf = (key, prims, res = 0.0032) => sdfGeo(T, `bone:${sex}:${key}`, prims, res);
  // tengkorak & mandibula
  b('skull', 'Tengkorak', sdf('skull', [ell([0, 1.655, -0.008], [0.072, 0.092, 0.092], 0.02), ell([0, 1.602, 0.04], [0.055, 0.06, 0.05], 0.02), ell([0, 1.585, 0.056], [0.04, 0.022, 0.035], 0.015),
    cap([-0.045, 1.616, 0.056], [-0.064, 1.62, 0.0], 0.009, 0.007, 0.01), cap([0.045, 1.616, 0.056], [0.064, 1.62, 0.0], 0.009, 0.007, 0.01),
    ell([-0.03, 1.638, 0.084], [0.019, 0.017, 0.022], 0.006, null, 's'), ell([0.03, 1.638, 0.084], [0.019, 0.017, 0.022], 0.006, null, 's'), ell([0, 1.61, 0.092], [0.01, 0.016, 0.02], 0.005, null, 's')], 0.0034));
  b('mandible', 'Mandibula', sdf('mand', [cap([-0.05, 1.605, -0.004], [-0.05, 1.562, 0.006], 0.008, 0.009, 0.008), cap([-0.05, 1.562, 0.006], [0, 1.546, 0.068], 0.009, 0.01, 0.01),
    cap([0.05, 1.605, -0.004], [0.05, 1.562, 0.006], 0.008, 0.009, 0.008), cap([0.05, 1.562, 0.006], [0, 1.546, 0.068], 0.009, 0.01, 0.01), ell([0, 1.566, 0.062], [0.026, 0.008, 0.02], 0.006)], 0.003));
  // tulang belakang
  const vt = [];
  const levels = [...Array(7).fill('c'), ...Array(12).fill('t'), ...Array(5).fill('l')];
  let y = 1.545;
  levels.forEach((kind, i) => {
    const h = kind === 'c' ? 0.011 : kind === 't' ? 0.0165 : 0.021, gap = kind === 'c' ? 0.004 : 0.0055, r = kind === 'c' ? 0.011 : kind === 't' ? 0.0145 : 0.0195;
    const yc = y - h / 2, z = spineZ(yc);
    vt.push(placed(T, new T.CylinderGeometry(r, r * 1.04, h, 16), [0, yc, z]));
    const sp = kind === 'c' ? 0.022 : kind === 't' ? 0.034 : 0.03, ang = kind === 't' ? 0.75 : 0.25;
    vt.push(placed(T, new T.CapsuleGeometry(0.0042, sp, 4, 8), [0, yc - Math.sin(ang) * sp * 0.4, z - r - Math.cos(ang) * sp * 0.45], null, [Math.PI / 2 - ang, 0, 0]));
    for (const s of [-1, 1]) vt.push(placed(T, new T.CapsuleGeometry(0.0035, kind === 'l' ? 0.026 : 0.018, 4, 8), [s * (r + 0.01), yc, z - r * 0.7], null, [0, 0, Math.PI / 2]));
    y -= h + gap; i;
  });
  b('spine', 'Tulang belakang', merge(T, vt));
  // panggul & sakrum
  const px = F ? 1.1 : 1;
  const pel = [];
  for (const s of [-1, 1]) {
    pel.push(ell([s * 0.093 * px, 0.977, -0.016], [0.074 * px, 0.06, 0.014], 0.012, [0, s * 0.72, s * 0.16]));
    pel.push(cap([s * 0.04, 0.965, -0.052], [s * 0.075 * px, 0.975, -0.035], 0.016, 0.014, 0.012));
    pel.push(ell([s * 0.085 * px, 0.905, 0.012], [0.03, 0.031, 0.03], 0.012));
    pel.push(ell([s * 0.1 * px, 0.905, 0.02], [0.022, 0.022, 0.022], 0.005, null, 's'));
    pel.push(cap([s * 0.082 * px, 0.9, 0.03], [s * 0.02, 0.872, 0.06], 0.011, 0.01, 0.01));
    pel.push(cap([s * 0.082 * px, 0.895, -0.002], [s * 0.064 * px, 0.85, -0.026], 0.013, 0.012, 0.01));
    pel.push(cap([s * 0.064 * px, 0.85, -0.026], [s * 0.022, 0.862, 0.052], 0.009, 0.008, 0.01));
  }
  pel.push(ell([0, 0.94, -0.056], [0.046, 0.058, 0.02], 0.015, [0.42, 0, 0])); pel.push(cap([0, 0.888, -0.04], [0, 0.865, -0.025], 0.008, 0.004, 0.008));
  b('pelvis', 'Panggul & sakrum', sdf('pelvis', pel, 0.0034));
  // iga & kartilago kosta
  const rx = [0.065, 0.09, 0.11, 0.125, 0.135, 0.142, 0.145, 0.143, 0.138, 0.13, 0.11, 0.09].map(v => v * (F ? 0.92 : 1));
  const ribs = [], cart = [];
  for (let i = 0; i < 12; i++) {
    const y0 = 1.425 - i * 0.0235, zs = spineZ(y0), r = rx[i];
    for (const s of [-1, 1]) {
      const p = [[s * 0.018, y0, zs], [s * 0.05, y0 - 0.004, zs - 0.026], [s * r * 0.95, y0 - 0.03, -0.03], [s * r, y0 - 0.055, 0.02]];
      if (i < 10) p.push([s * r * 0.76, y0 - 0.085, 0.072]);
      ribs.push(tube(T, p, t => 0.0052 + (t > 0.9 ? 0.001 : 0), 28, 7));
      if (i < 7) cart.push(tube(T, [p[p.length - 1], [s * (0.02 + r * 0.25), 1.405 - i * 0.026 - 0.01, 0.094], [s * 0.016, 1.405 - i * 0.026, 0.098]], 0.0045, 12, 6));
      else if (i < 10) cart.push(tube(T, [p[p.length - 1], [s * (0.07 - (i - 7) * 0.008), 1.2 - (i - 7) * 0.012, 0.092], [s * 0.03, 1.235, 0.1]], 0.0042, 12, 6));
    }
  }
  b('rib', 'Tulang rusuk (iga)', merge(T, ribs));
  b('cartilage', 'Kartilago kosta', merge(T, cart));
  b('sternum', 'Sternum', sdf('stern', [ell([0, 1.405, 0.093], [0.025, 0.022, 0.007], 0.01), ell([0, 1.31, 0.1], [0.016, 0.075, 0.007], 0.012, [-0.15, 0, 0]), cap([0, 1.236, 0.105], [0, 1.21, 0.1], 0.006, 0.003, 0.006)], 0.0026));
  for (const s of [-1, 1]) {
    const S = mir(fr.S, s), E = mir(fr.E, s), W = mir(fr.W, s), dA = mir(fr.dA, s), dF = mir(fr.dF, s), H = mir(fr.H, s), K = mir(fr.K, s), A = mir(fr.A, s), sd = s < 0 ? ' kanan' : ' kiri';
    b('clavicle', 'Klavikula' + sd, tube(T, [[s * 0.022, 1.432, 0.076], [s * 0.07, 1.442, 0.066], [s * 0.12, 1.447, 0.034], [s * (F ? 0.152 : 0.168), 1.452, 0.0]], t => 0.0068 + Math.abs(t - 0.5) * 0.004, 24, 8));
    const gl = [s * (fr.S[0] - 0.02), 1.39, -0.03];
    b('scapula', 'Skapula' + sd, sdf(`scap${s}`, [cap([s * 0.075, 1.42, -0.086], [s * 0.1, 1.25, -0.092], 0.006, 0.007, 0.01), cap([s * 0.1, 1.25, -0.092], gl, 0.007, 0.01, 0.01), cap(gl, [s * 0.075, 1.42, -0.086], 0.01, 0.006, 0.01),
      ell([s * 0.11, 1.35, -0.08], [0.038, 0.06, 0.0055], 0.02, [0.12, s * 0.35, 0]), cap([s * 0.08, 1.392, -0.096], [s * 0.168, 1.43, -0.04], 0.006, 0.007, 0.008),
      ell([s * (fr.S[0] - 0.02), 1.437, -0.02], [0.02, 0.008, 0.018], 0.008), cap([s * 0.14, 1.41, 0.0], [s * 0.15, 1.402, 0.03], 0.006, 0.005, 0.006)], 0.003));
    b('humerus', 'Humerus' + sd, merge(T, [tube(T, [add(S, mul(dA, 0.015)), add(S, mul(dA, 0.1)), add(S, mul(dA, 0.22)), sub(E, mul(dA, 0.005))], t => (t < 0.08 ? 0.016 : t > 0.92 ? 0.019 : 0.0105 + Math.max(0, t - 0.8) * 0.03), 32, 12),
      placed(T, new T.SphereGeometry(0.022, 20, 14), add(S, [-s * 0.004, 0, -0.004]))]));
    const z = [0, 0, 1];
    b('radius', 'Radius & ulna' + sd, merge(T, [tube(T, [add(E, mul(z, 0.009)), add(add(E, mul(dF, 0.12)), mul(z, 0.012)), add(W, mul(z, 0.012))], t => 0.0068 + (t > 0.85 ? (t - 0.85) * 0.05 : 0), 24, 10),
      tube(T, [add(sub(E, mul(dF, 0.018)), mul(z, -0.012)), add(add(E, mul(dF, 0.1)), mul(z, -0.01)), add(W, mul(z, -0.011))], t => (t < 0.08 ? 0.011 : 0.0062 - t * 0.0015), 24, 10)]));
    const h = handGeo(fr, s), hand = [];
    for (let i = 0; i < 6; i++) hand.push(placed(T, new T.SphereGeometry(0.0068, 10, 8), add(add(W, mul(dF, 0.016 + (i % 2) * 0.012)), [0, 0, -0.016 + Math.floor(i / 2) * 0.016])));
    for (const f of h.fingers) { const mc = add(add(W, mul(dF, 0.028)), [0, 0, f[0][2] - W[2]]); hand.push(tube(T, [mc, f[0]], 0.0038, 8, 6)); hand.push(tube(T, [f[0], f[1], f[2]], t => 0.0036 - t * 0.0012, 16, 6)); }
    hand.push(tube(T, h.thumb, t => 0.0042 - t * 0.0012, 16, 6));
    b('hand', 'Tulang tangan' + sd, merge(T, hand));
    const fh = [s * 0.085 * px, 0.905, 0.018];
    b('femur', 'Femur' + sd, merge(T, [tube(T, [fh, [s * 0.112 * px, 0.886, 0.008], [s * 0.124 * px, 0.862, 0.0], [s * 0.112, 0.7, 0.012], [K[0], 0.52, 0.008], [K[0], 0.496, 0.004]],
      t => (t < 0.05 ? 0.012 : t < 0.2 ? 0.016 : t > 0.93 ? 0.024 : 0.0118), 48, 12), placed(T, new T.SphereGeometry(0.023, 20, 14), fh)]));
    b('patella', 'Patela' + sd, placed(T, new T.SphereGeometry(1, 16, 12), [K[0], 0.49, 0.046], [0.02, 0.024, 0.01]));
    b('tibia', 'Tibia & fibula' + sd, merge(T, [tube(T, [[K[0], 0.474, 0.006], [K[0] * 0.99, 0.3, 0.013], [A[0] * 0.98, 0.1, 0.0], [A[0] - s * 0.012, 0.083, 0.0]], t => (t < 0.06 ? 0.025 : t > 0.93 ? 0.015 : 0.0112), 40, 12),
      tube(T, [[s * (Math.abs(K[0]) + 0.028), 0.468, -0.015], [s * (Math.abs(K[0]) + 0.026), 0.3, -0.016], [s * (Math.abs(A[0]) + 0.024), 0.083, -0.012]], t => (t < 0.05 || t > 0.95 ? 0.0075 : 0.0048), 32, 8)]));
    const foot = [placed(T, new T.SphereGeometry(1, 16, 12), [A[0], 0.034, -0.03], [0.018, 0.022, 0.034]), placed(T, new T.SphereGeometry(1, 16, 12), [A[0], 0.058, -0.004], [0.018, 0.016, 0.022]),
      placed(T, new T.SphereGeometry(1, 14, 10), [A[0] - s * 0.012, 0.045, 0.028], [0.014, 0.012, 0.016]), placed(T, new T.SphereGeometry(1, 14, 10), [A[0] + s * 0.014, 0.04, 0.025], [0.013, 0.011, 0.016])];
    [-0.018, -0.007, 0.003, 0.012, 0.02].forEach((o2, i) => { const x0 = A[0] + s * o2, x1 = A[0] + s * o2 * 1.35, r = i === 0 ? 0.0055 : 0.0038;
      foot.push(tube(T, [[x0, 0.038, 0.035], [x1, 0.016, 0.112]], r, 8, 6)); foot.push(tube(T, [[x1, 0.016, 0.112], [x1, 0.011, 0.14], [x1, 0.009, i === 0 ? 0.172 : 0.16 - i * 0.004]], r * 0.85, 10, 6)); });
    b('foot', 'Tulang kaki' + sd, merge(T, foot));
  }
  return B;
}

/* ---------- label lokasi permukaan kulit dari titik ---------- */
const dSeg = (p, a, b) => { const ba = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), ba) / dot(ba, ba))); return len(sub(p, add(a, mul(ba, t)))); };
export function skinLabel(p, sex) {
  const fr = frame(sex), [x, y, z] = p, ax = Math.abs(x), s = x < 0 ? -1 : 1, m = v => mir(v, s);
  if (y > 1.53) { if (ax > 0.068 && y < 1.67 && y > 1.6 && z < 0.02) return 'Telinga'; if (z > 0.045 && y < 1.69) return y > 1.655 ? 'Dahi' : y < 1.585 ? 'Dagu / mulut' : 'Wajah'; return 'Kepala'; }
  if (y > 1.43 && ax < 0.075) return z < -0.02 ? 'Tengkuk' : 'Leher';
  const hd = len(sub(p, add(m(fr.W), mul(m(fr.dF), 0.07))));
  const fa = dSeg(p, m(fr.E), m(fr.W)), ua = dSeg(p, m(fr.S), m(fr.E));
  if (hd < 0.075 && hd < fa) return 'Tangan';
  if (fa < 0.05) return len(sub(p, m(fr.E))) < 0.04 ? 'Siku' : len(sub(p, m(fr.W))) < 0.035 ? 'Pergelangan tangan' : 'Lengan bawah';
  if (ua < 0.06 && len(sub(p, m(fr.S))) > 0.07) return len(sub(p, m(fr.E))) < 0.045 ? 'Siku' : 'Lengan atas';
  if (len(sub(p, m(fr.S))) < 0.075 && ax > 0.12) return 'Bahu';
  if (y < 0.86 || (y < 0.9 && ax > 0.13)) {
    const K = m(fr.K), A = m(fr.A);
    if (y < 0.06) return z > 0.09 ? 'Jari kaki' : z < -0.02 ? 'Tumit' : 'Kaki';
    if (Math.abs(y - A[1]) < 0.03) return 'Pergelangan kaki';
    if (Math.abs(y - K[1]) < 0.04) return z < -0.01 ? 'Lipat lutut (poplitea)' : 'Lutut';
    if (y < K[1]) return z < -0.01 ? 'Betis' : 'Tungkai bawah (kruris)';
    return z < -0.03 && y > 0.78 ? 'Bokong bawah' : 'Paha';
  }
  const back = z < -0.03;
  if (fr.F && !back && y > 1.2 && y < 1.32 && Math.hypot(ax - 0.068, y - 1.26) < 0.065) return 'Payudara';
  if (y > 1.4) return back ? 'Punggung atas' : 'Supraklavikula';
  if (back) return y > 1.18 ? 'Punggung (skapula)' : y > 0.98 ? 'Pinggang (lumbal)' : y > 0.86 && ax > 0.02 ? 'Bokong (gluteal)' : 'Sakrum';
  if (y > 1.3) return 'Dada atas (infraklavikula)';
  if (y > 1.14) return ax > 0.12 ? 'Aksila / dada lateral' : 'Dada';
  if (y > 1.06) return ax < 0.04 ? 'Epigastrium' : 'Hipokondrium';
  if (y > 0.97) return ax < 0.04 ? 'Umbilikal' : ax > 0.11 ? 'Pinggang lateral (flank)' : 'Lumbal abdomen';
  return ax < 0.035 ? 'Suprapubik' : 'Inguinal / iliaka';
}

/* ================= v0.72.0 — Penjelajah Anatomi: sistem tubuh tambahan ================= */
/* Otot: permukaan tubuh yang digeser 3,5 mm ke dalam. Alur pemisah antarotot diwarnai dari selisih jarak dua primitif
   terdekat (tempat dua otot bertemu), tendon memutih di sekitar pergelangan, lutut, dan pergelangan kaki. */
export function buildMuscle(T, sex, res = 0.0058) {
  const key = `muscle:${sex}:${res}`;
  if (!cache.has(key)) {
    const base = bodyPrims(sex).filter(p => p.tag !== 'breast'), off = 0.002;
    const prims = base.map(p => ({ ...p, f: p.op === 's' ? (x, y, z) => p.f(x, y, z) - off : (x, y, z) => p.f(x, y, z) + off }));
    const d = polygonize(prims, res); const fr = frame(sex), P = d.position, n = P.length / 3, col = new Float32Array(n * 3);
    const U = base.filter(p => p.op === 'u'), M = [0.21, 0.017, 0.014], G = [0.045, 0.004, 0.003], TD = [0.72, 0.6, 0.47], fd = new Float32Array(n * 3); // linear
    const tendons = []; for (const s of [-1, 1]) { tendons.push([mir(fr.W, s), 0.045], [mir(fr.A, s), 0.05], [add(mir(fr.K, s), [0, -0.03, 0.04]), 0.035]); }
    for (let i = 0; i < n; i++) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; let d1 = 9, d2 = 9, ax = null;
      for (const p of U) { const b = p.box; if (x < b[0] - 0.03 || x > b[3] + 0.03 || y < b[1] - 0.03 || y > b[4] + 0.03 || z < b[2] - 0.03 || z > b[5] + 0.03) continue;
        const v = p.f(x, y, z); if (v < d1) { d2 = d1; d1 = v; ax = p.ax; } else if (v < d2) d2 = v; }
      if (ax) { fd[i * 3] = ax[0]; fd[i * 3 + 1] = ax[1]; fd[i * 3 + 2] = ax[2]; } else fd[i * 3 + 1] = 1;
      let g = Math.max(0, 1 - (d2 - d1) / 0.007); g = g * g * (y > 1.53 ? 0.25 : 0.75);
      let t = 0; for (const [c, r] of tendons) { const q = len(sub([x, y, z], c)); if (q < r) t = Math.max(t, 1 - q / r); }
      t = Math.min(1, t * 1.4) * 0.85;
      for (let k = 0; k < 3; k++) { const m = M[k] + (G[k] - M[k]) * g; col[i * 3 + k] = m + (TD[k] - m) * t; }
    }
    d.color = col; d.fdir = fd; cache.set(key, d);
  }
  const c = cache.get(key), g = geoFrom(T, c); g.setAttribute('color', new T.BufferAttribute(c.color, 3)); g.setAttribute('fdir', new T.BufferAttribute(c.fdir, 3)); return g;
}

/* Pembuluh perifer, saraf, dan sistem limfatik (tabung mengikuti landmark sendi). */
export function buildSystems(T, sex) {
  const fr = frame(sex), F = fr.F, O = [];
  const o = (code, label, color, geo, sys) => O.push({ code, label, color, geo, sys });
  const art = [], vein = [];
  for (const s of [-1, 1]) {
    const S = mir(fr.S, s), E = mir(fr.E, s), W = mir(fr.W, s), dF = mir(fr.dF, s), H = mir(fr.H, s), K = mir(fr.K, s), A = mir(fr.A, s), med = -s;
    const palm = add(W, mul(dF, 0.05));
    // arteri: karotis, subklavia→brakialis→radialis, iliaka→femoralis→poplitea→tibialis
    art.push(tube(T, [[s * 0.012, 1.335, 0.01], [s * 0.022, 1.45, 0.03], [s * 0.03, 1.55, 0.03], [s * 0.036, 1.63, 0.0]], 0.0042, 24, 8));
    art.push(tube(T, [[s * 0.03, 1.336, -0.004], [s * 0.08, 1.4, 0.004], add(S, [med * 0.03, -0.04, 0.02]), add(lerp(S, E, 0.5), [med * 0.018, 0, 0.012]), add(E, [0, 0, 0.022]), add(W, [0, 0, 0.016]), palm], t => 0.0038 - t * 0.0016, 64, 8));
    art.push(tube(T, [[s * 0.062, 0.888, -0.008], [s * 0.08, 0.83, 0.05], add(lerp(H, K, 0.5), [med * 0.025, 0, 0.03]), add(K, [0, 0.03, -0.028]), add(lerp(K, A, 0.5), [0, 0, -0.012]), add(A, [0, 0.01, 0.02]), [A[0], 0.035, 0.1]], t => 0.0048 - t * 0.0022, 72, 8));
    // vena: jugularis, sefalika/brakialis, femoralis + safena magna
    vein.push(tube(T, [[s * 0.022, 1.33, 0.016], [s * 0.035, 1.45, 0.034], [s * 0.042, 1.55, 0.026], [s * 0.046, 1.62, -0.01]], 0.0045, 24, 8));
    vein.push(tube(T, [[s * 0.03, 1.338, 0.006], [s * 0.085, 1.405, 0.016], add(S, [s * 0.01, -0.03, 0.035]), add(lerp(S, E, 0.5), [s * 0.016, 0, 0.026]), add(E, [s * 0.012, 0, 0.03]), add(W, [s * 0.008, 0, 0.022])], t => 0.0036 - t * 0.0012, 56, 8));
    vein.push(tube(T, [[s * 0.05, 0.89, -0.004], [s * 0.07, 0.83, 0.058], add(lerp(H, K, 0.5), [med * 0.045, 0, 0.022]), add(K, [med * 0.04, 0, 0.004]), add(lerp(K, A, 0.5), [med * 0.03, 0, 0.012]), add(A, [med * 0.026, 0.005, 0.012])], t => 0.004 - t * 0.0016, 64, 8));
  }
  o('artery', 'Arteri perifer', 0xc8323c, merge(T, art), 'cardio');
  o('vein', 'Vena perifer', 0x3d63c4, merge(T, vein), 'cardio');
  // saraf
  const cord = []; for (let y = 1.575; y >= 0.93; y -= 0.025) cord.push([0, y, (y > 1.44 ? -0.03 + (y - 1.44) * 0.12 : y > 1.13 ? -0.058 - Math.sin(((1.44 - y) / 0.31) * Math.PI) * 0.016 : -0.05 + Math.sin(((1.13 - y) / 0.15) * Math.PI) * 0.014) - 0.02]);
  o('spinal_cord', 'Medula spinalis', 0xf0c94a, tube(T, cord, t => (t < 0.85 ? 0.0055 : 0.004), 60, 8), 'nerve');
  for (const s of [-1, 1]) {
    const S = mir(fr.S, s), E = mir(fr.E, s), W = mir(fr.W, s), dF = mir(fr.dF, s), H = mir(fr.H, s), K = mir(fr.K, s), A = mir(fr.A, s), med = -s, sd = s < 0 ? ' kanan' : ' kiri';
    o('nerve_arm', 'Saraf lengan (medianus/ulnaris)' + sd, 0xf0c94a, merge(T, [
      tube(T, [[s * 0.02, 1.44, -0.035], [s * 0.09, 1.39, -0.008], add(S, [med * 0.035, -0.05, 0.004]), add(lerp(S, E, 0.5), [med * 0.022, 0, 0.002]), add(E, [med * 0.012, 0, 0.012]), add(W, [0, 0, 0.012]), add(W, mul(dF, 0.06))], 0.0026, 56, 6),
      tube(T, [add(S, [med * 0.03, -0.05, -0.01]), add(lerp(S, E, 0.45), [s * 0.01, 0, -0.03]), add(E, [s * 0.02, 0, -0.005]), add(lerp(E, W, 0.6), [s * 0.012, 0, 0.0])], 0.0022, 40, 6)]), 'nerve');
    o('nerve_leg', 'Saraf iskiadikus' + sd, 0xf0c94a, merge(T, [
      tube(T, [[s * 0.025, 0.94, -0.06], [s * 0.075, 0.865, -0.072], add(lerp(H, K, 0.45), [0, 0, -0.045]), add(K, [0, 0.05, -0.035]), add(lerp(K, A, 0.5), [0, 0, -0.03]), add(A, [med * 0.012, 0, -0.02]), [A[0], 0.02, 0.06]], t => 0.0042 - t * 0.0022, 72, 6),
      tube(T, [add(K, [0, 0.05, -0.035]), add(K, [s * 0.035, 0, -0.012]), add(lerp(K, A, 0.4), [s * 0.025, 0, 0.012]), add(A, [s * 0.006, 0.01, 0.03]), [A[0] + s * 0.01, 0.035, 0.11]], 0.0022, 40, 6),
      tube(T, [[s * 0.05, 0.96, -0.025], [s * 0.088, 0.85, 0.045], add(lerp(H, K, 0.4), [0, 0, 0.05])], 0.0028, 24, 6)]), 'nerve');
  }
  // limfatik
  o('thymus', 'Timus', 0x6cbf74, sdfGeo(T, 'lym:thymus', [ell([-0.012, 1.355, 0.06], [0.016, 0.03, 0.01], 0.01), ell([0.012, 1.35, 0.06], [0.016, 0.032, 0.01], 0.01)], 0.003), 'lymph');
  const nodes = []; const node = (p, r) => nodes.push(placed(T, new T.SphereGeometry(r, 10, 8), p));
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) node([s * (0.035 + i * 0.004), 1.52 - i * 0.025, 0.02 - i * 0.006], 0.0055);
    const S = mir(fr.S, s); for (let i = 0; i < 4; i++) node(add(S, [-s * (0.045 + (i % 2) * 0.012), -0.05 - i * 0.014, 0.004 - (i % 2) * 0.012]), 0.006);
    for (let i = 0; i < 4; i++) node([s * (0.07 + i * 0.008), 0.85 - i * 0.008, 0.052 - i * 0.003], 0.006);
  }
  for (let i = 0; i < 6; i++) node([Math.sin(i * 2.1) * 0.03, 1.0 + Math.cos(i * 1.3) * 0.02, -0.01], 0.005);
  o('lymph_node', 'Kelenjar getah bening', 0x6cbf74, merge(T, nodes), 'lymph');
  o('thoracic_duct', 'Duktus torasikus', 0x8fd48f, tube(T, [[0.004, 0.99, -0.03], [0.006, 1.15, -0.05], [0.01, 1.3, -0.045], [0.025, 1.42, -0.015], [0.036, 1.45, 0.008]], 0.0022, 40, 6), 'lymph');
  return O;
}

/* Sistem tubuh untuk Penjelajah Anatomi */
export const SYSTEMS = [
  ['integ', 'Integumen (kulit)', '#e0ab8f'], ['muscle', 'Muskular (otot)', '#c0453a'], ['skel', 'Skeletal (rangka)', '#e9e0c9'],
  ['nerve', 'Saraf', '#f0c94a'], ['cardio', 'Kardiovaskular', '#d6333f'], ['resp', 'Respirasi', '#e79aa6'],
  ['digest', 'Pencernaan', '#d98c62'], ['urin', 'Urinari', '#d9b65c'], ['repro', 'Reproduksi', '#d07a9c'],
  ['lymph', 'Limfatik', '#6cbf74'], ['endo', 'Endokrin', '#b9475e'],
];
const SYS_OF = { brain: 'nerve', thyroid: 'endo', trachea: 'resp', lung_r: 'resp', lung_l: 'resp', esophagus: 'digest', heart: 'cardio', aorta: 'cardio', vena: 'cardio',
  liver: 'digest', gallbladder: 'digest', stomach: 'digest', spleen: 'lymph', pancreas: 'digest', kidney_r: 'urin', kidney_l: 'urin', ureter: 'urin', bladder: 'urin',
  small_int: 'digest', colon: 'digest', appendix: 'digest', uterus: 'repro', tube: 'repro', ovary_r: 'repro', ovary_l: 'repro', prostate: 'repro' };
export const systemOf = code => SYS_OF[code] || null;

/* Label otot dari titik permukaan (untuk lapisan otot) */
export function muscleLabel(p, sex) {
  const l = skinLabel(p, sex), z = p[2], y = p[1];
  const map = { 'Dada': 'M. pektoralis mayor', 'Dada atas (infraklavikula)': 'M. pektoralis mayor', 'Aksila / dada lateral': 'M. serratus anterior', 'Bahu': 'M. deltoid',
    'Lengan atas': z < -0.01 ? 'M. triseps brakii' : 'M. biseps brakii', 'Lengan bawah': z < 0 ? 'Otot ekstensor lengan bawah' : 'Otot fleksor lengan bawah',
    'Epigastrium': 'M. rektus abdominis', 'Umbilikal': 'M. rektus abdominis', 'Suprapubik': 'M. rektus abdominis', 'Hipokondrium': 'M. oblikus eksternus',
    'Lumbal abdomen': 'M. oblikus eksternus', 'Pinggang lateral (flank)': 'M. oblikus eksternus', 'Inguinal / iliaka': 'Ligamen inguinal / M. oblikus',
    'Punggung atas': 'M. trapezius', 'Punggung (skapula)': y > 1.3 ? 'M. trapezius' : 'M. latissimus dorsi', 'Pinggang (lumbal)': 'M. erektor spina',
    'Bokong (gluteal)': 'M. gluteus maksimus', 'Bokong bawah': 'M. gluteus maksimus', 'Sakrum': 'M. gluteus maksimus',
    'Paha': z < -0.02 ? 'Otot hamstring' : 'M. kuadriseps femoris', 'Betis': 'M. gastroknemius', 'Tungkai bawah (kruris)': 'M. tibialis anterior',
    'Lutut': 'Tendon patela', 'Lipat lutut (poplitea)': 'Fosa poplitea', 'Leher': 'M. sternokleidomastoideus', 'Tengkuk': 'M. trapezius', 'Supraklavikula': 'M. sternokleidomastoideus',
    'Wajah': 'Otot wajah', 'Dahi': 'M. frontalis', 'Dagu / mulut': 'M. orbikularis oris', 'Kepala': 'Otot kepala', 'Pergelangan tangan': 'Tendon pergelangan tangan', 'Pergelangan kaki': 'Tendon Achilles / pergelangan kaki' };
  return map[l] || `Otot ${l.toLowerCase()}`;
}

/* Titik label bergaris penunjuk: [kode, teks, sistem, titik, normal] */
export function anchors(sex) {
  const fr = frame(sex), r = v => mir(v, -1), S = r(fr.S), E = r(fr.E), H = r(fr.H), K = r(fr.K), A = r(fr.A);
  const fwd = [0, 0, 1], back = [0, 0, -1];
  return [
    ['brain', 'Serebrum', 'nerve', [0.03, 1.71, 0.02], [0, 0.6, 0.8]], ['heart', 'Jantung', 'cardio', [0.03, 1.235, 0.075], fwd], ['lung_l', 'Paru-paru', 'resp', [0.1, 1.29, 0.05], fwd],
    ['liver', 'Hati', 'digest', [-0.09, 1.12, 0.07], fwd], ['stomach', 'Lambung', 'digest', [0.08, 1.11, 0.075], fwd], ['small_int', 'Usus halus', 'digest', [0.02, 0.99, 0.065], fwd],
    ['colon', 'Usus besar', 'digest', [-0.095, 0.98, 0.05], fwd], ['kidney_l', 'Ginjal', 'urin', [0.075, 1.06, -0.08], back], ['bladder', 'Kandung kemih', 'urin', [0, 0.88, 0.08], fwd],
    ['thyroid', 'Tiroid', 'endo', [0.02, 1.455, 0.05], fwd], ['spleen', 'Limpa', 'lymph', [0.13, 1.13, -0.03], [1, 0, 0]], ['thymus', 'Timus', 'lymph', [0, 1.36, 0.07], fwd],
    ['lymph_node', 'Kelenjar getah bening', 'lymph', add(S, [0.045, -0.06, 0.0]), fwd], ['aorta', 'Aorta', 'cardio', [0.03, 1.33, 0.0], fwd], ['artery', 'Arteri femoralis', 'cardio', add(lerp(H, K, 0.4), [0.022, 0, 0.035]), fwd],
    ['spinal_cord', 'Medula spinalis', 'nerve', [0, 1.25, -0.085], back], ['nerve_leg', 'Saraf iskiadikus', 'nerve', add(lerp(H, K, 0.4), [0, 0, -0.05]), back],
    ['skull', 'Tengkorak', 'skel', [-0.05, 1.68, 0.05], fwd], ['clavicle', 'Klavikula', 'skel', [-0.1, 1.445, 0.05], fwd], ['rib', 'Tulang iga', 'skel', [-0.11, 1.22, 0.07], fwd],
    ['humerus', 'Humerus', 'skel', lerp(S, E, 0.5), fwd], ['pelvis', 'Panggul', 'skel', [-0.11, 0.95, 0.03], fwd], ['femur', 'Femur', 'skel', add(lerp(H, K, 0.55), [0, 0, 0.0]), fwd],
    ['tibia', 'Tibia', 'skel', add(lerp(K, A, 0.5), [0, 0, 0.02]), fwd],
    ['m_pect', 'M. pektoralis mayor', 'muscle', [-0.075, 1.32, 0.09], fwd], ['m_delt', 'M. deltoid', 'muscle', add(S, [-0.03, -0.03, 0.03]), [-0.6, 0, 0.8]],
    ['m_bic', 'M. biseps brakii', 'muscle', add(lerp(S, E, 0.55), [0, 0, 0.04]), fwd], ['m_rect', 'M. rektus abdominis', 'muscle', [-0.03, 1.07, 0.1], fwd],
    ['m_quad', 'M. kuadriseps femoris', 'muscle', add(lerp(H, K, 0.45), [0, 0, 0.075]), fwd], ['m_tib', 'M. tibialis anterior', 'muscle', add(lerp(K, A, 0.35), [-0.012, 0, 0.04]), fwd],
    ['m_scm', 'M. sternokleidomastoideus', 'muscle', [-0.03, 1.5, 0.04], fwd], ['m_trap', 'M. trapezius', 'muscle', [-0.08, 1.38, -0.07], back],
    ['m_glut', 'M. gluteus maksimus', 'muscle', [-0.07, 0.9, -0.115], back], ['m_gast', 'M. gastroknemius', 'muscle', add(lerp(K, A, 0.3), [0, 0, -0.07]), back],
  ];
}

/* Keterangan singkat struktur untuk panel info */
export const INFO = {
  skin: 'Lapisan terluar tubuh (epidermis, dermis, subkutis); pelindung, pengatur suhu, dan reseptor sensorik.',
  muscle: 'Otot rangka yang melekat pada tulang melalui tendon; menggerakkan tubuh dan menjaga postur.',
  brain: 'Pusat sistem saraf: serebrum (kesadaran, gerak, sensorik), serebelum (keseimbangan), dan batang otak.',
  thyroid: 'Kelenjar endokrin di leher depan; menghasilkan hormon tiroid (T3/T4) yang mengatur metabolisme.',
  trachea: 'Saluran napas dari laring yang bercabang menjadi bronkus kanan dan kiri.',
  esophagus: 'Saluran otot yang membawa makanan dari faring ke lambung, di belakang trakea.',
  lung_r: 'Paru kanan terdiri dari 3 lobus; tempat pertukaran oksigen dan karbon dioksida.', lung_l: 'Paru kiri terdiri dari 2 lobus dengan takik jantung (incisura cardiaca).',
  heart: 'Pompa berotot empat ruang di mediastinum, sedikit ke kiri garis tengah.',
  aorta: 'Arteri terbesar: dari ventrikel kiri, melengkung (arkus) lalu turun dan bercabang ke arteri iliaka.',
  vena: 'Vena kava superior dan inferior mengembalikan darah ke atrium kanan.',
  artery: 'Arteri perifer: karotis, subklavia–brakialis–radialis, serta iliaka–femoralis–poplitea–tibialis.',
  vein: 'Vena perifer: jugularis, sefalika, femoralis, dan safena magna; lazim untuk akses vena.',
  liver: 'Organ padat terbesar di kuadran kanan atas; metabolisme, detoksifikasi, dan produksi empedu.',
  gallbladder: 'Kantong di bawah hati yang menyimpan dan memekatkan empedu.', stomach: 'Kantong pencernaan di kuadran kiri atas, di bawah diafragma.',
  spleen: 'Organ limfatik di kuadran kiri atas di bawah iga 9–11; menyaring darah dan berperan dalam imunitas.',
  pancreas: 'Kelenjar retroperitoneal di belakang lambung; enzim pencernaan dan hormon insulin/glukagon.',
  kidney_r: 'Ginjal kanan (retroperitoneal) sedikit lebih rendah dari kiri karena hati; menyaring darah dan membentuk urine.',
  kidney_l: 'Ginjal kiri (retroperitoneal) setinggi T12–L3; menyaring darah dan membentuk urine.',
  ureter: 'Saluran urine dari pelvis ginjal ke kandung kemih.', bladder: 'Penampung urine di rongga panggul, di belakang simfisis pubis.',
  small_int: 'Usus halus (duodenum, jejunum, ileum) ±6 m; tempat utama penyerapan nutrisi.', colon: 'Usus besar dari sekum hingga rektum; menyerap air dan membentuk feses.',
  appendix: 'Apendiks vermiformis di sekum, kuadran kanan bawah (titik McBurney).',
  uterus: 'Organ reproduksi berotot di panggul, di antara kandung kemih dan rektum.', tube: 'Tuba falopii menghubungkan ovarium dengan uterus.',
  ovary_r: 'Ovarium kanan menghasilkan sel telur dan hormon estrogen/progesteron.', ovary_l: 'Ovarium kiri menghasilkan sel telur dan hormon estrogen/progesteron.',
  prostate: 'Kelenjar di bawah kandung kemih yang mengelilingi uretra.',
  spinal_cord: 'Medula spinalis di kanal vertebra, dari batang otak hingga setinggi L1–L2, lalu menjadi kauda ekuina.',
  nerve_arm: 'Pleksus brakialis bercabang menjadi saraf medianus, ulnaris, dan radialis yang mempersarafi lengan dan tangan.',
  nerve_leg: 'Saraf iskiadikus (terbesar di tubuh) di paha belakang, bercabang menjadi saraf tibialis dan peroneus.',
  thymus: 'Organ limfatik di mediastinum anterior; pematangan limfosit T (menonjol pada anak).',
  lymph_node: 'Kelenjar getah bening servikal, aksila, inguinal, dan mesenterika; menyaring cairan limfe.',
  thoracic_duct: 'Pembuluh limfe terbesar; mengalirkan limfe ke vena subklavia kiri.',
  skull: 'Tengkorak melindungi otak dan membentuk wajah.', mandible: 'Tulang rahang bawah, satu-satunya tulang tengkorak yang bergerak.',
  spine: 'Kolumna vertebra: 7 servikal, 12 torakal, 5 lumbal, sakrum, dan koksigis.', rib: '12 pasang iga melindungi organ toraks.', cartilage: 'Kartilago kosta menghubungkan iga ke sternum.',
  sternum: 'Tulang dada di garis tengah depan.', clavicle: 'Tulang selangka yang menghubungkan sternum dengan skapula.', scapula: 'Tulang belikat di punggung atas.',
  humerus: 'Tulang lengan atas.', radius: 'Radius (sisi ibu jari) dan ulna (sisi kelingking) di lengan bawah.', hand: 'Tulang karpal, metakarpal, dan falang.',
  pelvis: 'Tulang panggul dan sakrum; panggul perempuan lebih lebar.', femur: 'Tulang paha, tulang terpanjang dan terkuat.', patella: 'Tempurung lutut di dalam tendon kuadriseps.',
  tibia: 'Tibia (tulang kering) dan fibula di tungkai bawah.', foot: 'Tulang tarsal, metatarsal, dan falang kaki.',
};

// medan jarak permukaan tubuh (uji tumpang-tindih organ/tulang terhadap kulit)
export function bodyField(sex) { const P = bodyPrims(sex); return (x, y, z) => { let F = 1; for (const p of P) { const b = p.box, k = p.k + 0.01; if (x < b[0] - k || x > b[3] + k || y < b[1] - k || y > b[4] + k || z < b[2] - k || z > b[5] + k) continue; const d = p.f(x, y, z); F = p.op === 's' ? -smin(-F, d, p.k) : smin(F, d, p.k); } return F; }; }

/* Pastikan organ/tulang/pembuluh selalu berada di dalam kulit: verteks yang menembus didorong ke dalam sepanjang gradien medan. */
export function conformInside(T, sex, items, margin = 0.007) {
  const f = bodyField(sex), h = 0.002;
  for (const it of items) { const a = it.geo.attributes.position, p = a.array; let moved = false;
    for (let i = 0; i < p.length; i += 3) { for (let it2 = 0; it2 < 2; it2++) { const x = p[i], y = p[i + 1], z = p[i + 2], v = f(x, y, z); if (v <= -margin) break;
      const g = norm([f(x + h, y, z) - f(x - h, y, z), f(x, y + h, z) - f(x, y - h, z), f(x, y, z + h) - f(x, y, z - h)]); const d = v + margin;
      p[i] -= g[0] * d; p[i + 1] -= g[1] * d; p[i + 2] -= g[2] * d; moved = true; } }
    if (moved) { a.needsUpdate = true; it.geo.computeVertexNormals(); it.geo.computeBoundingSphere(); } }
  return items;
}

/* Material otot: serat mengikuti sumbu otot (atribut fdir), dipudarkan saat jauh agar tidak moiré */
export function muscleMaterial(T) {
  const m = new T.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.48, clearcoat: 0.35, clearcoatRoughness: 0.45, sheen: 0.15, sheenColor: new T.Color(0xff8a7a), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, transparent: true, opacity: 1 });
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 fdir;\nvarying float vFc;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec3 fq = normalize(cross(fdir, normal) + vec3(1e-4));\nvFc = dot(position, fq);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFc;')
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat fw = fwidth(vFc * 900.0);\nfloat st = sin(vFc * 900.0) * 0.5 + 0.5;\nfloat fa = clamp(1.0 - fw * 0.9, 0.0, 1.0);\ndiffuseColor.rgb *= mix(1.0, 0.78 + 0.32 * st, fa);');
  };
  return m;
}
