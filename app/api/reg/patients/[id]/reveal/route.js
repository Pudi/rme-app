import { regRoute, json, err } from '@/lib/reg-http';
import { revealIdentifier, audit } from '@/lib/registration';

/* Tampilkan nilai identifier asli (NIK/BPJS) untuk petugas berwenang — selalu diaudit (Blueprint 8). */
export const POST = regRoute(async (req, { user, params }) => {
  const { type, purpose } = await req.json();
  if (!['NIK', 'BPJS'].includes(type)) return err('Jenis identitas tidak valid.');
  if (String(purpose || '').trim().length < 3) return err('Sebutkan keperluan menampilkan data.');
  const value = await revealIdentifier(params.id, type);
  await audit(user.id, `IDENTIFIER_REVEAL_${type}`, { patientId: params.id, resourceType: 'patient_identifier', outcome: value ? 'success' : 'not_found', purpose: String(purpose).slice(0, 50) });
  if (!value) return err('Data tidak tersedia.', 404);
  return json({ value });
}, ['svc.pendaftaran.loket', 'svc.pendaftaran.pasien']);
