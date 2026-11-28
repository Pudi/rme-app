import { requirePage } from '@/lib/guard';
import { one } from '@/lib/db';
import { moduleName } from '@/lib/modules';

export const metadata = { title: 'Beranda - RME' };

export default async function Dashboard() {
  const me = await requirePage();
  const isAdmin = me.permissions.includes('master_user');
  const s = isAdmin ? await one(`SELECT
      (SELECT COUNT(*)::int FROM users WHERE active) AS aktif,
      (SELECT COUNT(*)::int FROM user_groups) AS golongan,
      (SELECT COUNT(*)::int FROM users WHERE locked_until > now()) AS terkunci,
      (SELECT COUNT(*)::int FROM login_log WHERE NOT success AND created_at > now() - interval '24 hours') AS gagal`) : null;

  return (
    <>
      <h2>Selamat datang, {me.nama}</h2>
      {s && (
        <div className="grid stats">
          {[['User aktif', s.aktif], ['Golongan', s.golongan], ['Akun terkunci', s.terkunci], ['Login gagal (24 jam)', s.gagal]].map(([l, v]) => (
            <div key={l} className="card stat-box"><span className="muted small">{l}</span><b>{v}</b></div>
          ))}
        </div>
      )}
      <div className="card" style={{ marginTop: 14 }}>
        <b>Hak akses golongan {me.group_nama}</b>
        <div className="row" style={{ marginTop: 8 }}>
          {me.permissions.length
            ? me.permissions.map(p => <span key={p} className="badge">{moduleName(p)}</span>)
            : <span className="muted">Belum ada hak akses.</span>}
        </div>
      </div>
    </>
  );
}
