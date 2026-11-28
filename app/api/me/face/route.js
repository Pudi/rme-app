import { authed, body, json, err } from '@/lib/http';
import { q } from '@/lib/db';
import { enrollmentSamples } from '@/lib/face';

export const POST = authed(async (req, { user }) => {
  const samples = enrollmentSamples(await body(req));
  if (!samples) return err('Data wajah tidak valid. Ulangi pemindaian.');
  await q('UPDATE users SET face_descriptor = $1 WHERE id = $2', [JSON.stringify(samples), user.id]);
  return json({ ok: true });
});

export const DELETE = authed(async (req, { user }) => {
  await q('UPDATE users SET face_descriptor = NULL WHERE id = $1', [user.id]);
  return json({ ok: true });
});
