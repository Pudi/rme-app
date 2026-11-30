import { ncRoute, json } from '@/lib/nursing-http';
import { q } from '@/lib/db';
import { MENU } from '@/lib/nursing';

// Audit master (AC-12): create, update, submit, review, approve, publish, deprecate, revise, import
export const GET = ncRoute(async req => {
  const sp = req.nextUrl.searchParams;
  return json(await q(`SELECT a.*, u.nama AS actor_nama,
      COALESCE((SELECT code FROM nursing_sdki WHERE a.entity_type = 'SDKI' AND id = a.entity_id), (SELECT code FROM nursing_slki WHERE a.entity_type = 'SLKI' AND id = a.entity_id),
        (SELECT code FROM nursing_siki WHERE a.entity_type = 'SIKI' AND id = a.entity_id), a.detail->>'code', a.detail->>'sdki') AS ref
    FROM nursing_master_audit a LEFT JOIN users u ON u.id = a.actor_id
    WHERE ($1 = '' OR a.entity_type = $1) AND ($2 = '' OR a.action = $2) ORDER BY a.created_at DESC LIMIT 300`, [sp.get('entity') || '', sp.get('action') || '']));
}, [MENU.audit]);
