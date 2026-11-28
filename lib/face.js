// Pencocokan descriptor wajah (128 angka dari face-api di browser)
export const FACE_THRESHOLD = 0.45; // jarak Euclidean maks. (makin kecil makin ketat)

export const validDescriptor = d =>
  Array.isArray(d) && d.length === 128 && d.every(x => typeof x === 'number' && Number.isFinite(x));

export function faceDistance(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
}
