// Pencocokan descriptor wajah (vektor 128 angka dari face-api di browser)
//
// Batas jarak Euclidean. face-api menyarankan 0.6; 0.5 lebih ketat namun tetap toleran
// terhadap perbedaan kamera (mis. daftar di laptop, login di HP).
export const FACE_THRESHOLD = 0.5;
export const MAX_SAMPLES = 10;

export const validDescriptor = d =>
  Array.isArray(d) && d.length === 128 && d.every(x => typeof x === 'number' && Number.isFinite(x)) && d.some(x => x !== 0);

// Data tersimpan bisa berupa satu vektor (format lama) atau daftar vektor (format baru)
export function storedSamples(stored) {
  if (!Array.isArray(stored) || !stored.length) return [];
  return Array.isArray(stored[0]) ? stored.filter(validDescriptor) : (validDescriptor(stored) ? [stored] : []);
}

// Ambil sampel pendaftaran dari body request: { descriptors: [[...], ...] } atau { descriptor: [...] }
export function enrollmentSamples(body) {
  const list = Array.isArray(body?.descriptors) ? body.descriptors : body?.descriptor ? [body.descriptor] : [];
  if (!list.length || list.length > MAX_SAMPLES || !list.every(validDescriptor)) return null;
  return list;
}

export function faceDistance(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
}

// Jarak terdekat antara descriptor login dengan sampel tersimpan (dan rata-ratanya)
export function bestDistance(descriptor, stored) {
  const samples = storedSamples(stored);
  if (!samples.length) return Infinity;
  const mean = samples[0].map((_, i) => samples.reduce((s, d) => s + d[i], 0) / samples.length);
  return Math.min(faceDistance(descriptor, mean), ...samples.map(s => faceDistance(descriptor, s)));
}
