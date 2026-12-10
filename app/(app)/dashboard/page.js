import Link from 'next/link';
import { requirePage } from '@/lib/guard';
import { can, permMap } from '@/lib/access';
import { menuHref } from '@/lib/abac';
import Icon from '@/components/Icon';
import Notice from '@/components/Notice';
import HomeHero from '@/components/home/HomeHero';
import ExecDashboard from '@/components/home/ExecDashboard';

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
  // Dashboard eksekutif (angka agregat) untuk pemilik hak baca Laporan & Statistik / administrator
  const exec = can(access, 'svc.laporan', 'read');
  const groups = groupsOf(access.tree);
  let k = 0;
  return (
    <div className="hx-home">
      <HomeHero name={user.nama} role={user.group_nama} exec={exec} />
      {denied && <div style={{ marginBottom: 14 }}><Notice type="warning" title="Akses ditolak" message="Anda tidak memiliki hak membaca menu tersebut. Hubungi administrator bila memerlukan akses." code="ACC-403" /></div>}
      {exec && <ExecDashboard />}
      <details className="hx-quick" open={!exec}>
        <summary><h2 className="hx-qt"><span>Akses cepat</span><small>{groups.reduce((a, g) => a + g.pages.length, 0)} modul sesuai hak akses Anda{exec ? ' · klik untuk membuka' : ''}</small></h2></summary>
        {groups.map(g => (
          <div key={g.title} className="hx-qg">
            <h3>{g.title}</h3>
            <div className="module-grid">
              {g.pages.map(p => (
                <Link key={p.code} href={menuHref(p)} className="module hx-mod" style={{ '--i': Math.min(k++, 24) }}>
                  <span className="mod-ic"><Icon name={p.icon} size={21} /></span>
                  <div style={{ minWidth: 0, flex: 1 }}><b>{p.label}</b>
                    <small>{p.status === 'PLANNED' ? 'Dalam pengembangan · ' : ''}{perms[p.code] === 'RW' ? 'Baca & tulis' : 'Baca saja'}</small></div>
                  <span className="mod-go" aria-hidden="true">›</span>
                </Link>
              ))}
            </div>
          </div>
        ))}
      </details>
    </div>
  );
}
