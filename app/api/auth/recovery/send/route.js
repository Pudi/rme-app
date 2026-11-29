import { open, body, json, err } from '@/lib/http';
import { rateLimited } from '@/lib/security';
import { sendRecoveryOtp } from '@/lib/recovery';

// FR-REC-004: kirim OTP ke kanal terverifikasi
export const POST = open(async req => {
  const limited = await rateLimited(req);
  if (limited) return limited;
  const { requestId, channel } = await body(req);
  const r = await sendRecoveryOtp(req, requestId, channel);
  return r.error ? err(r.error, 400, { expired: !!r.expired }) : json(r);
});
