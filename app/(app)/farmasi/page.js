import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import PharmacyHub from '@/components/imms/PharmacyHub';

export const metadata = { title: 'Farmasi - RME NOTOPURO' };
export default async function Page() { const { access } = await requirePage('svc.resep'); return <PharmacyHub canWrite={can(access, 'svc.resep', 'write')} />; }
