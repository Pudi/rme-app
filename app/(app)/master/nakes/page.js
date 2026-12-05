import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import PractitionerView from '@/components/mdi/PractitionerView';

export const metadata = { title: 'Tenaga Kesehatan - RME NOTOPURO' };
export default async function Page() { const { access } = await requirePage('master.mdi.practitioner'); return <PractitionerView canWrite={can(access, 'master.mdi.practitioner', 'write')} />; }
