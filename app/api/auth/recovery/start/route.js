import { open, body, json, err } from '@/lib/http';
import { rateLimited } from '@/lib/security';
import { startRecovery } from '@/lib/recovery';

// FR-REC-001/002/003: terima username/NIP, tampilkan kanal (tersamar) tanpa membocorkan keberadaan akun
export const POST = open(async req => {
  const limited = await rateLimited(req);
  if (limited) return limited;
  const identifier = String((await body(req)).username || '').trim().slice(0, 100);
  if (!identifier) return err('Isi username atau NIP.');
  return json(await startRecovery(req, identifier));
});
