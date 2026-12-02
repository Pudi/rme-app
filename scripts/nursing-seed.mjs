/* Impor paket Master Asuhan Keperawatan (SDKI–SLKI–SIKI, mapping, template CTS) saat build.
   - Paket terenkripsi: data/nursing-seed.enc; kunci NURSING_SEED_KEY (env sensitif Vercel). Tanpa kunci → dilewati.
   - Sekali per paket (nursing_import_log.payload_hash); seluruh impor dalam SATU transaksi (semua atau tidak sama sekali).
   - Tidak menimpa entri yang sudah ada (kode yang sudah ada pada versi standar dilewati & dilaporkan).
   - Data operasional RS → status Terbit; entri dengan kode bermasalah → Review klinis + catatan untuk Komite.
   - Kueri massal (jsonb_to_recordset) agar cepat walau build jauh dari database. */
import crypto from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { existsSync, readFileSync } from 'node:fs';
import { pool } from './_db.mjs';
import { importNursingWithClient } from './nursing-import.mjs';

const FILE = new URL('../data/nursing-seed.enc', import.meta.url);
const log = (...a) => console.log('[nursing-seed]', ...a);
const db = pool();
if (!db) { log('DATABASE_URL belum diset, dilewati.'); process.exit(0); }
if (!existsSync(FILE)) { log('paket tidak ada, dilewati.'); process.exit(0); }
// Kunci dekripsi: DATA_SEED_KEY dan/atau NURSING_SEED_KEY (env sensitif Vercel) — dicoba satu per satu
const keys = [process.env.DATA_SEED_KEY, process.env.NURSING_SEED_KEY].map(k => Buffer.from(k || '', 'hex')).filter(k => k.length === 32);
if (!keys.length) { log('DATA_SEED_KEY / NURSING_SEED_KEY belum diset, impor dilewati (gunakan Master Keperawatan › Impor paket SIMRS).'); process.exit(0); }

const pkg = JSON.parse(readFileSync(FILE, 'utf8'));
let P;
for (const key of keys) {
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(pkg.iv, 'base64'));
    d.setAuthTag(Buffer.from(pkg.tag, 'base64'));
    P = JSON.parse(gunzipSync(Buffer.concat([d.update(Buffer.from(pkg.data, 'base64')), d.final()])).toString('utf8'));
    break;
  } catch { /* coba kunci berikutnya */ }
}
if (!P) { log('kunci tidak cocok / paket rusak, dilewati.'); process.exit(0); }
if (P.format !== 'rme-nursing-seed/1') { log('format paket tidak dikenal, dilewati.'); process.exit(0); }

const c = await db.connect();
const Q = (sql, params = []) => c.query(sql, params).then(r => r.rows);
const J = v => JSON.stringify(v);
try {
  const r = await importNursingWithClient(c, P, pkg.hash);
  if (r.already) { log(`paket ${pkg.hash.slice(0, 12)} sudah diimpor sebelumnya.`); process.exit(0); }
  const sum = r.summary, t0 = Date.now() - r.ms;
  const skipped = Object.entries(sum.dilewati).map(([k, v]) => `${k} ${v.length}`).join(', ');
  log(`selesai ${Math.round((Date.now() - t0) / 100) / 10} dtk: SDKI ${sum.sdki}, SLKI ${sum.slki}, SIKI ${sum.siki} (review klinis ${sum.review_klinis}), mapping ${sum.mapping} (review ${sum.mapping_review}), template CTS ${sum.template}, indikator ${sum.indikator}, aktivitas ${sum.aktivitas}, komponen SDKI ${sum.komponen_sdki}${skipped ? `; dilewati karena sudah ada: ${skipped}` : ''}`);
} catch (e) {
  await c.query('ROLLBACK').catch(() => {});
  // Deploy tetap berjalan; impor dibatalkan utuh dan dicoba lagi pada deploy berikutnya
  console.error('[nursing-seed] GAGAL, seluruh impor dibatalkan (tidak ada perubahan):', e.message);
} finally { c.release(); await db.end(); }
