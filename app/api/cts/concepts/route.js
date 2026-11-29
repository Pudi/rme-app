import { authed, json } from '@/lib/http';
import { searchConcepts } from '@/lib/cts';

// FR-004: pencarian kode/istilah/sinonim lintas sistem, filter sistem & status
export const GET = authed(async req => {
  const sp = req.nextUrl.searchParams;
  return json(await searchConcepts({ q: sp.get('q') || '', system: sp.get('system') || '', status: sp.get('status') ?? 'active',
    limit: sp.get('limit'), offset: sp.get('offset') }));
}, 'master.cts.search');
