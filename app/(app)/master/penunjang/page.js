import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import { ServiceCatalog } from '@/components/cws/Masters';

export const metadata = { title: 'Katalog Penunjang - RME NOTOPURO' };
export default async function Page() { const { access } = await requirePage('master.services.penunjang'); return <ServiceCatalog canWrite={can(access, 'master.services.penunjang', 'write')} />; }
