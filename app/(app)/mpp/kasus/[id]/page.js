import { requirePage } from '@/lib/guard';
import CaseWorkspace from '@/components/mpp/CaseWorkspace';

export const metadata = { title: 'Patient Case MPP - RME NOTOPURO' };
export default async function Page({ params }) { await requirePage('svc.mpp.census'); const { id } = await params; return <CaseWorkspace id={id} />; }
