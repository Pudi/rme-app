import { requirePage } from '@/lib/guard';
import Validation from '@/components/ppi/Validation';

export const metadata = { title: 'Validasi HAIs - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.ppi.validation'); return <Validation />; }
