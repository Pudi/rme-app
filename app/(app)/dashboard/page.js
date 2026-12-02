import Link from 'next/link';
import { requirePage } from '@/lib/guard';
import { can, permMap } from '@/lib/access';
import { one } from '@/lib/db';
import { menuHref } from '@/lib/abac';
import Icon from '@/components/Icon';
import Notice from '@/components/Notice';

export const metadata = { title: 'Beranda - RME NOTOPURO' };

// Kumpulkan halaman per domain (GROUP) / section untuk ditampilkan sebagai kartu modul
function groupsOf(tree) {
  const out = [];
  const walk = (nodes, title) => {
    const pages = nodes.filter(n => n.kind === 'PAGE' && n.code !== 'home');
    if (pages.length) out.push({ title, pages });
    nodes.filter(n => n.kind !== 'PAGE').forEach(n => walk(n.children, n.kind === 'GROUP' ? `${title} › ${n.label}` : n.label));
  };
  walk(tree, 'Umum');
  return out;
}

export default async function Dashboard({ searchParams }) {
  const { user, access } = await requirePage();
  const denied = (await searchParams)?.denied;
  const perms = permMap(access);
  const s = can(access, 'master.iam.users', 'read') ? await one(`SELECT
      (SELECT COUNT(*)::int FROM users WHERE active) AS aktif,
      (SELECT COUNT(*)::int FROM user_groups) AS golongan,
      (SELECT COUNT(*)::int FROM auth_throttle WHERE locked_until > now()) AS dibatasi,
      (SELECT COUNT(*)::int FROM login_log WHERE status <> 'SUCCESS' AND created_at > now() - interval '24 hours') AS gagal`) : null;

  return (
    <>
      <h2>Selamat datang, {user.nama}</h2>
      {denied && <div style={{ marginBottom: 14 }}><Notice type="warning" title="Akses ditolak" message="Anda tidak memiliki hak membaca menu tersebut. Hubungi administrator bila memerlukan akses." code="ACC-403" /></div>}
      {s && (
        <div className="grid stats" style={{ marginBottom: 14 }}>
          {[['User aktif', s.aktif], ['Golongan / role', s.golongan], ['Login dibatasi', s.dibatasi], ['Login gagal (24 jam)', s.gagal]].map(([l, v]) => (
            <div key={l} className="card stat-box"><span className="muted small">{l}</span><b>{v}</b></div>
          ))}
        </div>
      )}
      {groupsOf(access.tree).map(g => (
        <section key={g.title} style={{ marginBottom: 18 }}>
          <h3 className="muted small" style={{ textTransform: 'uppercase', letterSpacing: '.06em' }}>{g.title}</h3>
          <div className="module-grid">
            {g.pages.map(p => (
              <Link key={p.code} href={menuHref(p)} className="module">
                <span className="mod-ic"><Icon name={p.icon} size={21} /></span>
                <div style={{ minWidth: 0, flex: 1 }}><b>{p.label}</b>
                  <small>{p.status === 'PLANNED' ? 'Dalam pengembangan · ' : ''}{perms[p.code] === 'RW' ? 'Baca & tulis' : 'Baca saja'}</small></div>
                <span className="mod-go" aria-hidden="true">›</span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
