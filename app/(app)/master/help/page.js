import { requirePage } from '@/lib/guard';
import ManageHelpView from '@/components/help/ManageHelpView';

export const metadata = { title: 'Kelola Panduan & FAQ - RME NOTOPURO' };
export default async function Page() { await requirePage('master.help.articles'); return <ManageHelpView />; }
