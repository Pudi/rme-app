import { regRoute, json, err } from '@/lib/reg-http';
import { q } from '@/lib/db';
import { audit, registrationDetail } from '@/lib/registration';
import { wristbandPurposes, wristbandZpl } from '@/lib/admission';

/* Router cetak: menentukan printer tujuan untuk dokumen + workstation ini.
   Gelang → menurut jenis kelamin pasien (L → printer gelang biru, P → printer gelang pink; anak <12 th → printer gelang anak bila dipetakan),
   disertai perintah ZPL siap kirim ke printer thermal lewat QZ Tray. */
export const GET = regRoute(async (req, { user }) => {
  const sp = req.nextUrl.searchParams;
  const kind = sp.get('kind'); const ws = String(sp.get('ws') || '').trim().toUpperCase();
  if (!['gelang', 'bukti', 'sep', 'skdp'].includes(kind)) return err('Jenis dokumen tidak dikenal.');
  const devices = ws ? await q(`SELECT purpose, printer_name, method, format FROM reg.print_device WHERE workstation = $1 AND is_active`, [ws]) : [];
  if (kind !== 'gelang') {
    const d = devices.find(x => x.purpose === kind) || null;
    return json({ kind, purposes: [kind], device: d });
  }
  const r = await registrationDetail(sp.get('id') || '');
  if (!r) return err('Registrasi tidak ditemukan.', 404);
  const purposes = wristbandPurposes(r.patient);
  const device = purposes.map(p => devices.find(x => x.purpose === p)).find(Boolean) || null;
  const zpl = device?.format === 'zpl' ? wristbandZpl(r) : null;
  if (zpl) await audit(user.id, 'PRINT_WRISTBAND', { patientId: r.patient_id, resourceType: 'registration', resourceId: r.registration_id, detail: { printer: device.printer_name, via: device.method } });
  return json({ kind, purposes, gender: r.patient.gender_code, device, zpl });
}, ['svc.pendaftaran.loket', 'svc.pendaftaran.igd']);
