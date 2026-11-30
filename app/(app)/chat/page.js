import { Suspense } from 'react';
import { requirePage } from '@/lib/guard';
import ChatView from '@/components/help/ChatView';

export const metadata = { title: 'Chat & Helpdesk - RME NOTOPURO' };
export default async function Page() { await requirePage('help.chat'); return <Suspense><ChatView /></Suspense>; }
