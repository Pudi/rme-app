import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import { OrganizationMaster } from '@/components/mdi/MdiMasters';

export const metadata = { title: 'Organisasi - RME NOTOPURO' };
export default async function Page() { const { access } = await requirePage('master.mdi.organization'); return <OrganizationMaster canWrite={can(access, 'master.mdi.organization', 'write')} />; }
