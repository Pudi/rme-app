/* Membuat pasangan kunci VAPID untuk Web Push. Jalankan: node scripts/vapid-keys.mjs
   Salin hasilnya ke Vercel → Settings → Environment Variables (JANGAN di-commit). */
import { generateKeyPairSync } from 'node:crypto';
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jp = publicKey.export({ format: 'jwk' }), jk = privateKey.export({ format: 'jwk' });
const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jp.x, 'base64url'), Buffer.from(jp.y, 'base64url')]).toString('base64url');
console.log(`VAPID_PUBLIC_KEY=${pub}\nVAPID_PRIVATE_KEY=${jk.d}\nVAPID_SUBJECT=mailto:<email-tim-IT-RS>`);
