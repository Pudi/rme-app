import 'server-only';
import { neon } from '@neondatabase/serverless';
import pg from 'pg';

// Neon (produksi/Vercel) memakai driver HTTP serverless.
// Postgres lain (mis. lokal untuk pengembangan) memakai node-postgres.
let run;
function driver() {
  if (run) return run;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL belum diset');
  if (/\.neon\.tech/.test(url) && process.env.DB_DRIVER !== 'pg') {
    const sql = neon(url);
    run = (text, params) => sql.query(text, params);
  } else {
    const pool = (globalThis.__rmePool ||= new pg.Pool({ connectionString: url, max: 5 }));
    run = async (text, params) => (await pool.query(text, params)).rows;
  }
  return run;
}
export const q = (text, params = []) => driver()(text, params);
export const one = async (text, params) => (await q(text, params))[0] ?? null;
