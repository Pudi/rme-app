'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { HeartHandshake } from 'lucide-react';
import { api } from '@/lib/client';
import { useCan } from '@/components/Shell';

const ST = { NORMAL: 'ok', WARNING: 'warn', OVER: 'over', ESCALATE: 'esc' };
const CASE = { SCREENING: 'Skrining', PENDING_REVIEW: 'Menunggu validasi', ACTIVE: 'Case aktif', MONITORING: 'Monitoring', ON_HOLD: 'Ditunda', REJECTED: 'Ditolak', CLOSED: 'Ditutup' };

/* Chip MPP di header EHR rawat inap: LOS vs target & status case, tautan ke Patient Case Workspace.
   Hanya tampil untuk pengguna yang punya akses Sensus MPP (tidak menambah data klinis baru di EHR). */
export function MppChip({ id }) {
  const can = useCan('svc.mpp.census').read;
  const [e, setE] = useState(null);
  useEffect(() => { if (can && id) api(`/api/mpp/cases/${id}?brief=1`, 'GET', null, { background: true }).then(d => setE(d.episode)).catch(() => {}); }, [can, id]);
  if (!can || !e) return null;
  return (
    <Link href={`/mpp/kasus/${id}`} className={`chip mp-chip s-${ST[e.los_state] || 'ok'}`} title={`MPP: LOS ${e.actual_los}/${e.expected_los} hari${e.case_status ? ` · ${CASE[e.case_status]}` : ''}${e.barriers_open ? ` · ${e.barriers_open} hambatan` : ''} · klaim ${e.claim_pct}%`}>
      <HeartHandshake size={12} aria-hidden="true" /> MPP {e.actual_los}/{e.expected_los} hr{e.variance > 0 ? ` (+${e.variance})` : ''}{e.case_status ? ` · ${CASE[e.case_status]}` : ''}
    </Link>
  );
}
