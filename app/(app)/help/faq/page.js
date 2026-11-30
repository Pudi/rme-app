import { requirePage } from '@/lib/guard';
import { FaqView } from '@/components/help/HelpViews';

export const metadata = { title: 'FAQ - RME NOTOPURO' };
export default async function Page() { await requirePage('help.faq'); return <FaqView />; }
