import { authed, body, json, err } from '@/lib/http';
import { q } from '@/lib/db';
import { validDescriptor } from '@/lib/face';

export const POST = authed(async (req, { user }) => {
  const { descriptor } = await body(req);
  if (!validDescriptor(descriptor)) return err('Data wajah tidak valid.');
  await q('UPDATE users SET face_descriptor = $1 WHERE id = $2', [JSON.stringify(descriptor), user.id]);
  return json({ ok: true });
});

export const DELETE = authed(async (req, { user }) => {
  await q('UPDATE users SET face_descriptor = NULL WHERE id = $1', [user.id]);
  return json({ ok: true });
});
