import { redirect } from 'next/navigation';

// Digabung ke halaman ICD & Diagnosa Klinis (v0.27); ?id= tetap dibawa untuk membuka panel diagnosa
export default async function Page({ searchParams }) {
  const id = (await searchParams)?.id;
  redirect(`/cts/icd?tab=diagnosa${id ? `&id=${encodeURIComponent(id)}` : ''}`);
}
