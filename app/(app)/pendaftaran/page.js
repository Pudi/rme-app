import { redirect } from 'next/navigation';
import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';

// /pendaftaran → halaman pertama yang boleh diakses
export default async function Page() {
  const { access } = await requirePage();
  const to = [['svc.pendaftaran.loket', 'loket'], ['svc.pendaftaran.igd', 'igd'], ['svc.pendaftaran.mandiri', 'mandiri'], ['svc.pendaftaran.antrean', 'antrean'], ['svc.pendaftaran.pasien', 'pasien'], ['svc.pendaftaran.integrasi', 'integrasi']]
    .find(([m]) => can(access, m, 'read'));
  redirect(to ? `/pendaftaran/${to[1]}` : '/dashboard?denied=svc.pendaftaran');
}
