import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import TariffMaster from '@/components/hcs/TariffMaster';

export const metadata = { title: 'Master Tarif - RME NOTOPURO' };
export default async function Page() {
  const { access } = await requirePage('master.services.tarif');
  return <TariffMaster canWrite={can(access, 'master.services.tarif', 'write')} canApprove={can(access, 'master.services.tarif.approve', 'write')} />;
}
