import { redirect } from 'next/navigation';
import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import { DEPTS, DEPT_MENU } from '@/lib/cws';
import DeptWorklist from '@/components/cws/DeptWorklist';

export const metadata = { title: 'Penunjang Medis - RME NOTOPURO' };
export default async function Page({ searchParams }) {
  const { access } = await requirePage(null);
  const allowed = DEPTS.filter(([k]) => can(access, DEPT_MENU[k], 'read'));
  if (!allowed.length) redirect('/dashboard?denied=svc.penunjang_medis');
  const want = String((await searchParams)?.dept || '').toUpperCase();
  const dept = allowed.find(([k]) => k === want)?.[0] || allowed[0][0];
  return <DeptWorklist key={dept} dept={dept} depts={allowed.map(([k, short]) => [k, short])} />;
}
