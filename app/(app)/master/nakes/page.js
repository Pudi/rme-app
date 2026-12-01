import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import { PractitionerMaster } from '@/components/mdi/MdiMasters';

export const metadata = { title: 'Tenaga Kesehatan - RME NOTOPURO' };
export default async function Page() { const { access } = await requirePage('master.mdi.practitioner'); return <PractitionerMaster canWrite={can(access, 'master.mdi.practitioner', 'write')} />; }
