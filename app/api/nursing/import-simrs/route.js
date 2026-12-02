import crypto from 'node:crypto';
import pg from 'pg';
import { authed, body, json, err } from '@/lib/http';
import { buildAskepPayload, FILE_KINDS } from '@/lib/askep-build';
import { importNursingWithClient } from '../../../../scripts/nursing-import.mjs';

/* Impor paket master askep dari 5 berkas CSV ekspor SIMRS (kategori, sdki, slki_siki, sdki_slki_siki_ket, mapping).
   Server mengolah ulang berkas (tidak memercayai hasil olahan browser), lalu mengimpor dalam SATU transaksi.
   Entri yang sudah ada tidak ditimpa; paket yang sama (hash) tidak diimpor dua kali. */
export const maxDuration = 60;
export const POST = authed(async (req, { user }) => {
  const b = await body(req);
  const files = b.files || {};
  const missing = Object.keys(FILE_KINDS).filter(k => !String(files[k] || '').trim());
  if (missing.length) return err(`Berkas belum lengkap: ${missing.map(k => FILE_KINDS[k].label).join(', ')}.`);
  if (Object.values(files).reduce((a, t) => a + String(t).length, 0) > 4_000_000) return err('Total ukuran berkas terlalu besar (maks. ±4 MB).');
  let built;
  try { built = buildAskepPayload(files); } catch (e) { return err(`Berkas tidak dapat diolah: ${e.message}`); }
  if (!built.summary.sdki) return err('Tidak ada data SDKI yang dapat dibaca. Pastikan berkas yang dipilih adalah ekspor master askep.');
  if (built.leak.length) return err('Pengaman privasi: nama staf terdeteksi di isi paket, impor dibatalkan.');
  const hash = crypto.createHash('sha256').update(built.raw).digest('hex');
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const r = await importNursingWithClient(client, built.payload, hash, { actorId: user.id });
    if (r.already) return json({ ok: true, already: true, hash, summary: built.summary });
    return json({ ok: true, already: false, hash, ms: r.ms, result: r.summary, summary: built.summary });
  } catch (e) {
    return err(`Impor dibatalkan seluruhnya (tidak ada perubahan): ${e.message}`, 500);
  } finally { await client.end().catch(() => {}); }
}, { menu: 'master.nursing.terms', action: 'write' });
