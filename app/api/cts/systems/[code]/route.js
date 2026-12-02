import { authed, body, json, err } from '@/lib/http';
import { q } from '@/lib/db';
import { audit, getSystem } from '@/lib/cts';

// Ubah metadata sistem (URI kanonis, status verifikasi URI, penerbit, referensi lisensi)
export const PUT = authed(async (req, { user, params }) => {
  const s = await getSystem(params.code);
  if (!s) return err('Sistem tidak ditemukan.', 404);
  const b = await body(req);
  const uri = String(b.canonical_uri ?? s.canonical_uri).trim();
  if (!/^(https?|urn):/.test(uri)) return err('URI kanonis harus diawali http(s):// atau urn:.');
  const st = ['TERVERIFIKASI', 'PERLU_VERIFIKASI'].includes(b.uri_status) ? b.uri_status : s.uri_status;
  await q(`UPDATE cts_systems SET canonical_uri=$2, uri_status=$3, publisher=$4, license_ref=$5, description=$6 WHERE code=$1`,
    [s.code, uri, st, String(b.publisher ?? s.publisher), String(b.license_ref ?? s.license_ref), String(b.description ?? s.description)]);
  await audit(user.id, 'SYSTEM_UPDATE', 'system', s.code, `URI ${uri} (${st})`);
  return json({ ok: true });
}, 'master.cts.search.systems');
