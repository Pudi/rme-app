import { redirect } from 'next/navigation';

// Digabung ke halaman MSI & Wilayah (v0.33)
export default function Page() { redirect('/master/faskes?tab=wilayah'); }
