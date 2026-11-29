import { requirePage } from '@/lib/guard';
import AuditView from '@/components/cts/AuditView';

export const metadata = { title: 'Audit & Monitoring CTS - RME NOTOPURO' };

export default async function Page() {
  await requirePage('master.cts.audit');
  return <AuditView />;
}
