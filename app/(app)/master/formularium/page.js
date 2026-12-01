import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import { Formulary } from '@/components/cws/Masters';

export const metadata = { title: 'Formularium - RME NOTOPURO' };
export default async function Page() { const { access } = await requirePage('master.pharmacy.obat'); return <Formulary canWrite={can(access, 'master.pharmacy.obat', 'write')} />; }
