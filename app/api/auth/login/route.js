import { open, body } from '@/lib/http';
import { passwordLogin } from '@/lib/login';

// FR-001: login dengan username atau NIP + password (sesi cookie untuk aplikasi web)
export const POST = open(async req => passwordLogin(req, await body(req)));
