import { open, json } from '@/lib/http';
import { endSession } from '@/lib/auth';

export const POST = open(async () => {
  await endSession();
  return json({ ok: true });
});
