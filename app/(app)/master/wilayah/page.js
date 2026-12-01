import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import { RegionMaster } from '@/components/mdi/MdiMasters';

export const metadata = { title: 'Wilayah - RME NOTOPURO' };
export default async function Page() { const { access } = await requirePage('master.mdi.wilayah'); return <RegionMaster canWrite={can(access, 'master.mdi.wilayah', 'write')} />; }
