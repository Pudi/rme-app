import { open, body, json, err } from '@/lib/http';
import { rateLimited } from '@/lib/security';
import { verifyRecoveryOtp } from '@/lib/recovery';

// FR-REC-005/006: validasi OTP, masa berlaku, dan batas percobaan
export const POST = open(async req => {
  const limited = await rateLimited(req);
  if (limited) return limited;
  const { requestId, otp } = await body(req);
  const r = await verifyRecoveryOtp(req, requestId, otp);
  return r.error ? err(r.error, 400, { expired: !!r.expired }) : json(r);
});
