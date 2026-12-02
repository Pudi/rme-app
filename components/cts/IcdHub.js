'use client';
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
export default function IcdHub() {
  const systems = useSystems();
  const n = c => systems.find(s => s.code === c)?.concepts;
  const fmt = (c, suffix) => (n(c) != null ? `${n(c).toLocaleString('id-ID')} kode · ${suffix}` : null);
  return <TabHub title="ICD & Diagnosa Klinis" tabs={TABS} counts={{ icd10: fmt('ICD10', 'diagnosis'), icd9: fmt('ICD9CM', 'prosedur') }} />;
}
