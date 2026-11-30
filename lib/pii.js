import 'server-only';
import crypto from 'node:crypto';

/* Perlindungan data identitas (Blueprint 6.3 & 8):
   - nilai sensitif (NIK, no. kartu, telepon) dienkripsi AES-256-GCM → kolom bytea (iv | tag | ciphertext)
   - pencarian exact memakai token HMAC-SHA256 deterministik dengan secret terpisah (bukan hash biasa)
   Kunci dari env PII_ENC_KEY & PII_HMAC_KEY (base64, 32 byte). Di produksi wajib ada; di lingkungan
   pengembangan dipakai kunci turunan khusus dev (data dev tidak boleh dipindah ke produksi). */
function key(name) {
  const v = process.env[name];
  if (v) {
    const k = Buffer.from(v, 'base64');
    if (k.length !== 32) throw new Error(`${name} harus 32 byte (base64).`);
    return k;
  }
  if (process.env.VERCEL_ENV === 'production') throw new Error(`${name} belum dikonfigurasi.`);
  return crypto.createHash('sha256').update(`rme-dev-only:${name}`).digest();
}
export const piiConfigured = () => !!(process.env.PII_ENC_KEY && process.env.PII_HMAC_KEY);

const norm = v => String(v ?? '').trim().toUpperCase().replace(/\s+/g, '');

// Hasil: string hex untuk dipakai dengan decode($n, 'hex') di SQL (aman untuk driver HTTP maupun pg)
export function encrypt(value) {
  if (value == null || value === '') return null;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key('PII_ENC_KEY'), iv);
  const ct = Buffer.concat([c.update(String(value), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('hex');
}
export function decrypt(hex) {
  if (!hex) return null;
  const b = Buffer.from(String(hex).replace(/^\\x/, ''), 'hex');
  const d = crypto.createDecipheriv('aes-256-gcm', key('PII_ENC_KEY'), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
export const token = (type, value) => crypto.createHmac('sha256', key('PII_HMAC_KEY')).update(`${type}:${norm(value)}`).digest('hex');
