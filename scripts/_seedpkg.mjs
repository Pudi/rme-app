// Membuka paket data terenkripsi (data/*.enc) untuk skrip seed. Kunci: DATA_SEED_KEY (atau NURSING_SEED_KEY lama).
import crypto from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { existsSync, readFileSync } from 'node:fs';
export const seedKey = () => Buffer.from(process.env.DATA_SEED_KEY || process.env.NURSING_SEED_KEY || '', 'hex');
export function openPackage(file) {
  if (!existsSync(file)) return { skip: 'paket tidak ada' };
  const key = seedKey();
  if (key.length !== 32) return { skip: 'DATA_SEED_KEY belum diset' };
  const pkg = JSON.parse(readFileSync(file, 'utf8'));
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(pkg.iv, 'base64'));
    d.setAuthTag(Buffer.from(pkg.tag, 'base64'));
    return { pkg, data: JSON.parse(gunzipSync(Buffer.concat([d.update(Buffer.from(pkg.data, 'base64')), d.final()])).toString('utf8')) };
  } catch { return { skip: 'kunci tidak cocok / paket rusak' }; }
}
