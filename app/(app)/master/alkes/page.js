import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import AlkesMaster from '@/components/cws/AlkesMaster';

export const metadata = { title: 'Alat Kesehatan - RME NOTOPURO' };
export default async function Page() { const { access } = await requirePage('master.pharmacy.alkes'); return <AlkesMaster canWrite={can(access, 'master.pharmacy.alkes', 'write')} />; }
