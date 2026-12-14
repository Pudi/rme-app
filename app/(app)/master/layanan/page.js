import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import ServiceMaster from '@/components/hcs/ServiceMaster';

export const metadata = { title: 'Master Layanan - RME NOTOPURO' };
export default async function Page() { const { access } = await requirePage('master.services.layanan'); return <ServiceMaster canWrite={can(access, 'master.services.layanan', 'write')} />; }
