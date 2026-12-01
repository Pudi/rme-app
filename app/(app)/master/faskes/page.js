import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import { FacilityMaster } from '@/components/mdi/MdiMasters';

export const metadata = { title: 'MSI Fasilitas Kesehatan - RME NOTOPURO' };
export default async function Page() { const { access } = await requirePage('master.mdi.msi'); return <FacilityMaster canWrite={can(access, 'master.mdi.msi', 'write')} />; }
