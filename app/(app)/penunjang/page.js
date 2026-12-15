import { redirect } from 'next/navigation';
import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import { DEPTS, DEPT_MENU } from '@/lib/cws';
import DeptWorklist from '@/components/cws/DeptWorklist';
import RisApp from '@/components/ris/RisApp';

export const metadata = { title: 'Penunjang Medis - RME NOTOPURO' };
export default async function Page({ searchParams }) {
  const { access } = await requirePage(null);
  const allowed = DEPTS.filter(([k]) => can(access, DEPT_MENU[k], 'read'));
  if (!allowed.length) redirect('/dashboard?denied=svc.penunjang_medis');
  const sp = (await searchParams) || {};
  const want = String(sp.dept || '').toUpperCase();
  const dept = allowed.find(([k]) => k === want)?.[0] || allowed[0][0];
  // v0.93.0: Radiologi memakai RIS (jadwal & antrian modalitas); tab "Order & Hasil" memuat worklist penunjang yang sama
  if (dept === 'RAD') return <RisApp key="RAD" initialTab={String(sp.tab || '')} depts={allowed.map(([k, short]) => [k, short])} />;
  return <DeptWorklist key={dept} dept={dept} depts={allowed.map(([k, short]) => [k, short])} />;
}
