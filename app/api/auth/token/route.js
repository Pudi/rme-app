import { open, body } from '@/lib/http';
import { passwordLogin } from '@/lib/login';

/* Login REST → JWT.
   POST { "username": "<username/NIP>", "password": "..." }
   200 { token_type: "Bearer", access_token, expires_in, expires_at, refresh_token, refresh_idle_minutes, session_max_hours, user }
   Pakai: header "Authorization: Bearer <access_token>" ke semua endpoint /api/... (hak akses sama dengan akun tsb).
   Aturan sama dengan login web: pembatasan laju & percobaan, pesan gagal seragam, 1 akun 1 perangkat, audit login. */
export const POST = open(async req => passwordLogin(req, await body(req), { jwt: true }));
