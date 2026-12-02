'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { ClipboardList, ListTree, Scissors } from 'lucide-react';
import { useSystems } from './common';
import TabHub from './TabHub';
import BrowserView from './BrowserView';
import ClinicalDxView from './ClinicalDxView';

// ICD & Diagnosa Klinis: ICD-10 (diagnosis) · ICD-9-CM (prosedur) · Diagnosa Klinis (grouping ICD-10)
const TABS = [
  { key: 'icd10', label: 'ICD-10', hint: 'Diagnosis', Icon: ListTree, code: 'master.cts.icd10', tone: 'a', render: () => <BrowserView system="ICD10" embedded /> },
  { key: 'icd9', label: 'ICD-9-CM', hint: 'Prosedur / tindakan', Icon: Scissors, code: 'master.cts.icd10.icd9cm', tone: 'b', render: () => <BrowserView system="ICD9CM" embedded /> },
  { key: 'diagnosa', label: 'Diagnosa Klinis', hint: 'Grouping ICD-10', Icon: ClipboardList, code: 'master.cts.icd10.clinical_dx', tone: 'c', render: () => <ClinicalDxView embedded /> },
];
// Versi rilis ringkas untuk lencana tab (mis. "WHO 2019", "SATUSEHAT v4.0")
const rel = v => (v ? String(v).replace(/^SATUSEHAT mapping /, 'SATUSEHAT ').replace(/^SATUSEHAT Lampiran.*$/, 'SATUSEHAT') : null);
export default function IcdHub() {
  const systems = useSystems();
  const [dx, setDx] = useState(null);
  useEffect(() => { api('/api/cts/clinical-dx?status=ACTIVE&page=1&size=1').then(r => setDx(r.total)).catch(() => {}); }, []);
  const sys = c => systems.find(s => s.code === c);
  const fmt = (c, suffix) => (sys(c)?.concepts != null ? `${sys(c).concepts.toLocaleString('id-ID')} kode · ${suffix}` : null);
  const tags = { icd10: rel(sys('ICD10')?.release), icd9: rel(sys('ICD9CM')?.release), diagnosa: dx != null ? `${dx} aktif` : null };
  return <TabHub title="ICD & Diagnosa Klinis" tabs={TABS} tags={tags} counts={{ icd10: fmt('ICD10', 'diagnosis'), icd9: fmt('ICD9CM', 'prosedur') }} />;
}
