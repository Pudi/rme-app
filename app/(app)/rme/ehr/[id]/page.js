import { requirePage } from '@/lib/guard';
import Ehr from '@/components/cws/Ehr';

export const metadata = { title: 'EHR Pasien - RME NOTOPURO' };
export default async function Page({ params }) { await requirePage('svc.rekam_medis.worklist'); const { id } = await params; return <Ehr id={id} />; }
