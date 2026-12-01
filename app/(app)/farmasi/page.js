import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import Pharmacy from '@/components/cws/Pharmacy';

export const metadata = { title: 'Farmasi - RME NOTOPURO' };
export default async function Page() { const { access } = await requirePage('svc.resep'); return <Pharmacy canWrite={can(access, 'svc.resep', 'write')} />; }
