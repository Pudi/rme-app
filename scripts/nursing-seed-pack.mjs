/* Kemas paket data (JSON hasil scripts/tools/*-build.py) menjadi berkas terenkripsi untuk repo publik.
   Pakai: DATA_SEED_KEY=<64 hex> node scripts/nursing-seed-pack.mjs <payload.json> [data/<nama>.enc]
   Kunci TIDAK disimpan di repo: simpan sebagai environment variable sensitif di Vercel (DATA_SEED_KEY). */
import crypto from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
const [src, out = 'data/nursing-seed.enc'] = process.argv.slice(2);
const key = Buffer.from(process.env.DATA_SEED_KEY || process.env.NURSING_SEED_KEY || '', 'hex');
if (!src || key.length !== 32) { console.error('Butuh <payload.json> dan DATA_SEED_KEY (32 byte hex).'); process.exit(1); }
const raw = readFileSync(src);
const iv = crypto.randomBytes(12);
const c = crypto.createCipheriv('aes-256-gcm', key, iv);
const data = Buffer.concat([c.update(gzipSync(raw, { level: 9 })), c.final()]);
const hash = crypto.createHash('sha256').update(raw).digest('hex');
writeFileSync(out, JSON.stringify({ v: 1, alg: 'aes-256-gcm', hash, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') }));
console.log(`terkemas: ${out} (${Math.round(data.length / 1024)} KB, sha256 ${hash.slice(0, 16)})`);
