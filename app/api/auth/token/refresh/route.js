import { open, body } from '@/lib/http';
import { refreshTokens } from '@/lib/login';

/* Perbarui access token. POST { "refresh_token": "..." } → token baru (refresh token dirotasi; yang lama tidak berlaku lagi). */
export const POST = open(async req => refreshTokens(req, (await body(req)).refresh_token));
