import { requirePage } from '@/lib/guard';
import OrSchedule from '@/components/orms/OrSchedule';

export const metadata = { title: 'Jadwal Operasi - RME NOTOPURO' };
export default async function Page({ searchParams }) {
  await requirePage('svc.ibs.jadwal');
  const s = (await searchParams) || {};
  return <OrSchedule initialTab={s.tab || ''} initialDay={s.day || ''} />;
}
