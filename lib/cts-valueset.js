import 'server-only';
import { one } from './db';

// Validasi definisi ValueSet (mengikuti struktur FHIR: url, name, title, version, status, compose.include)
export async function validateValueSet(b) {
  const url = String(b.url || '').trim();
  if (!/^https?:\/\/\S+$/.test(url)) return { error: 'URL kanonis harus berupa http(s)://… (mis. http://rsud-notopuro.id/fhir/ValueSet/diagnosis-igd).' };
  const name = String(b.name || '').trim();
  if (!/^[A-Z][A-Za-z0-9_]{2,63}$/.test(name)) return { error: 'Name (komputasional) diawali huruf besar, tanpa spasi, mis. DiagnosisIGD.' };
  const title = String(b.title || '').trim();
  if (!title) return { error: 'Judul wajib diisi.' };
  const status = ['draft', 'active', 'retired'].includes(b.status) ? b.status : 'draft';
  const compose = Array.isArray(b.compose) ? b.compose : [];
  if (!compose.length) return { error: 'Minimal satu aturan include.' };
  const clean = [];
  for (const inc of compose) {
    if (!(await one('SELECT 1 FROM cts_systems WHERE code = $1', [inc.system]))) return { error: `Sistem ${inc.system} tidak dikenal.` };
    const codes = (Array.isArray(inc.codes) ? inc.codes : String(inc.codes || '').split(/[\s,;]+/)).map(c => String(c).trim()).filter(Boolean);
    const desc = String(inc.descendantOf || '').trim();
    if (!codes.length && !desc) return { error: 'Setiap aturan berisi daftar kode atau "turunan dari" kode induk.' };
    if (desc && !(await one('SELECT 1 FROM cts_concepts WHERE system_code = $1 AND code = $2', [inc.system, desc]))) return { error: `Kode induk ${inc.system}|${desc} tidak ditemukan.` };
    clean.push({ system: inc.system, codes: codes.slice(0, 5000), descendantOf: desc || undefined });
  }
  return { url, name, title, status, compose: clean, version: String(b.version || '1.0.0').trim().slice(0, 30), purpose: String(b.purpose || '').trim() };
}
