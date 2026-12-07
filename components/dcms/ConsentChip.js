'use client';
import { useEffect, useState } from 'react';
import { FileSignature } from 'lucide-react';
import { api } from '@/lib/client';
import { useCan } from '../Shell';

/* Chip header EHR: status Persetujuan Umum episode ini (klik → tab Persetujuan) */
export default function ConsentChip({ id, onClick, tick }) {
  const can = useCan('svc.consent.dashboard').read;
  const [s, setS] = useState(null);
  useEffect(() => { if (!can) return; api(`/api/dcms/encounters/${id}?chip=1`, 'GET', undefined, { background: true }).then(setS).catch(() => setS(null)); }, [id, can, tick]);
  if (!can || !s) return null;
  const t = s.general === 'VALID' ? ['ok', 'GC valid'] : s.general === 'DRAFT' ? ['warn', 'GC draft'] : ['bad', 'GC belum'];
  return <button type="button" className={`chip dc-chip ${t[0]}`} onClick={onClick} title="Persetujuan pasien (DCMS)"><FileSignature size={12} /> {t[1]}{s.special ? ` · ${s.special} tindakan` : ''}</button>;
}
