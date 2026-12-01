import 'server-only';
import { neon } from '@neondatabase/serverless';
import pg from 'pg';

// Neon (produksi/Vercel) memakai driver HTTP serverless.
// Postgres lain (mis. lokal untuk pengembangan) memakai node-postgres.
let run, runTx;
function driver() {
  if (run) return run;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL belum diset');
  if (/\.neon\.tech/.test(url) && process.env.DB_DRIVER !== 'pg') {
    const sql = neon(url);
    run = (text, params) => sql.query(text, params);
    runTx = queries => sql.transaction(queries.map(([t, p]) => sql.query(t, p || [])));
  } else {
    const pool = (globalThis.__rmePool ||= new pg.Pool({ connectionString: url, max: 5 }));
    // DB_SIM_LATENCY_MS (khusus pengembangan lokal): meniru jeda jaringan per query seperti Neon HTTP untuk uji performa
    const lag = Number(process.env.DB_SIM_LATENCY_MS) || 0;
    const wait = () => (lag ? new Promise(r => setTimeout(r, lag)) : null);
    run = async (text, params) => { await wait(); return (await pool.query(text, params)).rows; };
    runTx = async queries => {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const out = [];
        await wait();
        for (const [t, p] of queries) out.push((await c.query(t, p || [])).rows);
        await c.query('COMMIT');
        return out;
      } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
    };
  }
  return run;
}
export const q = (text, params = []) => driver()(text, params);
export const one = async (text, params) => (await q(text, params))[0] ?? null;
/* Transaksi atomik: [[sql, params], ...] dijalankan dalam satu transaksi (semua atau tidak sama sekali).
   Query di dalamnya tidak boleh saling bergantung pada hasil (ID dibuat lebih dulu di aplikasi). */
export const tx = queries => { driver(); return runTx(queries); };
