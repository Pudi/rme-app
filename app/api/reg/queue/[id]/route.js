import { regRoute, json, err } from '@/lib/reg-http';
import { one, tx } from '@/lib/db';

/* Ubah status antrean: call (panggil/panggil ulang) → serve (dilayani) → done (selesai) | skip (lewati) | requeue */
const NEXT = {
  call: { from: ['waiting', 'called', 'skipped'], to: 'called' },
  serve: { from: ['called'], to: 'serving' },
  done: { from: ['serving', 'called'], to: 'done' },
  skip: { from: ['waiting', 'called'], to: 'skipped' },
  requeue: { from: ['skipped'], to: 'waiting' },
};
export const POST = regRoute(async (req, { user, params }) => {
  const { action } = await req.json();
  const n = NEXT[action];
  if (!n) return err('Aksi antrean tidak dikenal.');
  const t = await one('SELECT * FROM reg.queue_ticket WHERE queue_id = $1', [params.id]);
  if (!t) return err('Tiket antrean tidak ditemukan.', 404);
  if (!n.from.includes(t.status)) return err(`Antrean berstatus "${t.status}" tidak dapat di-${action}.`, 409);
  const qs = [
    [`UPDATE reg.queue_ticket SET status = $2::varchar, called_at = CASE WHEN $2::varchar = 'called' THEN now() ELSE called_at END,
       completed_at = CASE WHEN $2::varchar = 'done' THEN now() ELSE completed_at END WHERE queue_id = $1 AND status = $3::varchar`, [t.queue_id, n.to, t.status]],
    [`INSERT INTO reg.queue_event (queue_id, event_type, actor_id) VALUES ($1,$2,$3)`, [t.queue_id, action, user.id]],
  ];
  if (action === 'serve' && t.encounter_id) qs.push([`UPDATE reg.encounter SET status = 'in-progress', period_start = COALESCE(period_start, now()) WHERE encounter_id = $1 AND status IN ('planned','arrived')`, [t.encounter_id]]);
  if (action === 'call' && t.encounter_id) qs.push([`UPDATE reg.encounter SET status = 'arrived', period_start = COALESCE(period_start, now()) WHERE encounter_id = $1 AND status = 'planned'`, [t.encounter_id]]);
  await tx(qs);
  return json({ ok: true, status: n.to });
}, ['svc.pendaftaran.mandiri.antrean']);
