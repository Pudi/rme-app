import { requirePage } from '@/lib/guard';
import { ConsentTemplates } from '@/components/dcms/ConsentAdmin';

export const metadata = { title: 'Template Persetujuan - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.consent.template'); return <ConsentTemplates />; }
