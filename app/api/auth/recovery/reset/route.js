import { open, body, json, err } from '@/lib/http';
import { rateLimited } from '@/lib/security';
import { completeReset } from '@/lib/recovery';

// FR-REC-007/008/009/010: password baru, cabut sesi, notifikasi, audit
export const POST = open(async req => {
  const limited = await rateLimited(req);
  if (limited) return limited;
  const { token, password } = await body(req);
  const r = await completeReset(req, token, password);
  return r.error ? err(r.error, 400, { expired: !!r.expired }) : json(r);
});
