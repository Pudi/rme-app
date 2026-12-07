import { requirePage } from '@/lib/guard';
import { ConsentReview } from '@/components/dcms/ConsentAdmin';

export const metadata = { title: 'Review Persetujuan - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.consent.review'); return <ConsentReview />; }
