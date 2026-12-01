import { redirect } from 'next/navigation';
import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import DeptWorklist from '@/components/cws/DeptWorklist';

export const metadata = { title: 'Worklist Penunjang - RME NOTOPURO' };
const D = [['LAB', 'svc.lab', 'Laboratorium'], ['RAD', 'svc.radiologi', 'Radiologi'], ['OTHER', 'svc.penunjang', 'Penunjang lain']];
export default async function Page({ searchParams }) {
  const { access } = await requirePage(null);
  const allowed = D.filter(([, m]) => can(access, m, 'read'));
  if (!allowed.length) redirect('/dashboard?denied=svc.lab');
  const want = String((await searchParams)?.dept || '').toUpperCase();
  const dept = allowed.find(([k]) => k === want)?.[0] || allowed[0][0];
  return <DeptWorklist key={dept} dept={dept} depts={allowed.map(([k, , l]) => [k, l])} />;
}
