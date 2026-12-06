import { requirePage } from '@/lib/guard';
import TaskCenter from '@/components/mpp/TaskCenter';

export const metadata = { title: 'Alert & Tugas MPP - RME NOTOPURO' };
export default async function Page() { await requirePage('svc.mpp.tasks'); return <TaskCenter />; }
