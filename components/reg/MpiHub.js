'use client';
import { GitMerge, IdCard } from 'lucide-react';
import TabHub from '../cts/TabHub';
import PatientsView, { ReconcileView } from './PatientsView';

// MPI (Identitas Pasien): Data Pasien · Rekonsiliasi & Merge (hak akses per tab tetap terpisah)
const TABS = [
  { key: 'pasien', label: 'Data Pasien (MPI)', hint: 'Cari & kelola identitas pasien', Icon: IdCard, code: 'master.mdi.mpi', tone: 'a', render: () => <PatientsView embedded /> },
  { key: 'rekonsiliasi', label: 'Rekonsiliasi & Merge', hint: 'Identitas sementara & RM ganda', Icon: GitMerge, code: 'master.mdi.mpi.merge', tone: 'b', render: () => <ReconcileView embedded /> },
];
export default function MpiHub() { return <TabHub title="MPI — Identitas Pasien" tabs={TABS} />; }
