import { regRoute, json, err } from '@/lib/reg-http';
import { mergePreview, mergePatients } from '@/lib/registration';

// Pratinjau dampak merge (wajib sebelum eksekusi, Blueprint 8)
export const GET = regRoute(async req => {
  const sp = req.nextUrl.searchParams;
  if (!sp.get('survivor') || !sp.get('merged')) return err('Pilih pasien survivor dan pasien yang digabung.');
  return json(await mergePreview(sp.get('survivor'), sp.get('merged')));
}, ['svc.pendaftaran.merge']);

export const POST = regRoute(async (req, { user }) => {
  const b = await req.json();
  return json({ ok: true, ...(await mergePatients(b.survivor_id, b.merged_id, b, user)) });
}, ['svc.pendaftaran.merge']);
