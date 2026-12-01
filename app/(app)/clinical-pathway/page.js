import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import { PathwayMaster } from '@/components/cws/Masters';

export const metadata = { title: 'Clinical Pathway - RME NOTOPURO' };
export default async function Page() { const { access } = await requirePage('svc.clinical_pathway'); return <PathwayMaster canWrite={can(access, 'svc.clinical_pathway', 'write')} />; }
