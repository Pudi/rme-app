import { mppRoute, json, err, deny } from '@/lib/mpp-http';
import { body } from '@/lib/http';
import { one, tx } from '@/lib/db';
import { scopeOf, auditQ } from '@/lib/mpp';

/* Alert: acknowledge, assign, resolve (FR-011-02) */
export const PATCH = mppRoute(async (req, { user, access, params }) => {
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) return err('ID alert tidak valid.', 400);
  const a = await one('SELECT * FROM mpp.alert WHERE alert_id = $1', [params.id]);
  if (!a) return err('Alert tidak ditemukan.', 404);
  const scope = await scopeOf(user, access);
  if (!scope.full && a.assignee_id !== user.id) return deny();
  const b = await body(req);
  if (b.action === 'ack') await tx([[`UPDATE mpp.alert SET status = 'ACK', ack_by = $2, ack_at = now() WHERE alert_id = $1 AND status = 'OPEN'`, [a.alert_id, user.id]], auditQ(user.id, 'ALERT_ACK', 'alert', a.alert_id, a.encounter_id)]);
  else if (b.action === 'assign') {
    const uid = Number(b.user_id) || null;
    await tx([[`UPDATE mpp.alert SET assignee_id = $2 WHERE alert_id = $1`, [a.alert_id, uid]], auditQ(user.id, 'ALERT_ASSIGN', 'alert', a.alert_id, a.encounter_id, { assignee_id: a.assignee_id }, { assignee_id: uid }),
      ['INSERT INTO notifications (user_id, level, title, message) SELECT $1,$2,$3,$4 WHERE $1::int IS NOT NULL AND $1::int <> $5', [uid, 'warning', 'MPP: ' + a.title, a.message, user.id]]]);
  } else if (b.action === 'resolve') {
    const note = String(b.resolution || '').trim().slice(0, 1000);
    if (!note) return err('Tuliskan tindak lanjut/penyelesaian alert.', 400, { code: 'MPP-REQ', field: 'resolution' });
    await tx([[`UPDATE mpp.alert SET status = 'RESOLVED', resolved_by = $2, resolved_at = now(), resolution = $3 WHERE alert_id = $1 AND status <> 'RESOLVED'`, [a.alert_id, user.id, note]],
      auditQ(user.id, 'ALERT_RESOLVE', 'alert', a.alert_id, a.encounter_id, { status: a.status }, { status: 'RESOLVED', resolution: note })]);
  } else return err('Aksi tidak dikenal.', 400);
  return json({ ok: true });
}, ['svc.mpp.tasks', 'svc.mpp.census']);
