import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';

// Daftar sistem ringkas untuk filter/pemilih (cukup login; isi konsep tetap dijaga hak menu masing-masing)
export const GET = authed(async () => json(await q(`SELECT s.code, s.name, s.canonical_uri,
  (SELECT COUNT(*)::int FROM cts_concepts c WHERE c.system_code = s.code) AS concepts,
  (SELECT r.version FROM cts_releases r WHERE r.system_code = s.code AND r.status = 'ACTIVE' ORDER BY r.id DESC LIMIT 1) AS release FROM cts_systems s ORDER BY sort_order`)));
