import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import ProcedureMaster from '@/components/hcs/ProcedureMaster';

export const metadata = { title: 'Master Tindakan - RME NOTOPURO' };
export default async function Page() { const { access } = await requirePage('master.services.tindakan'); return <ProcedureMaster canWrite={can(access, 'master.services.tindakan', 'write')} />; }
