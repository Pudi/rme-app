import { redirect } from 'next/navigation';

// Digabung ke halaman MPI (v0.33)
export default async function Page({ searchParams }) {
  const sp = new URLSearchParams(Object.entries((await searchParams) || {}).filter(([, v]) => typeof v === 'string'));
  sp.set('tab', 'rekonsiliasi');
  redirect(`/master/mpi?${sp}`);
}
