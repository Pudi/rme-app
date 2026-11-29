import { notFound } from 'next/navigation';
import { requirePage } from '@/lib/guard';
import { can } from '@/lib/access';
import Icon from '@/components/Icon';
import Notice from '@/components/Notice';

/* Halaman modul yang terdaftar di menu tetapi belum dibangun (status PLANNED).
   Hak baca/tulis sudah bisa diatur sejak sekarang; ketika modul selesai, cukup isi path menu. */
export default async function PlannedModule({ params }) {
  const { code } = await params;
  const { access } = await requirePage(code);
  const byCode = Object.fromEntries(access.menus.map(m => [m.code, m]));
  const m = byCode[code];
  if (!m || m.kind !== 'PAGE') notFound();
  const trail = [];
  for (let c = m.parent_code; c; c = byCode[c]?.parent_code) if (byCode[c]) trail.unshift(byCode[c].label);
  const write = can(access, code, 'write');

  return (
    <>
      <div className="muted small">{trail.join(' › ')}</div>
      <h2 className="row" style={{ marginTop: 4 }}><Icon name={m.icon} size={24} /> {m.label}</h2>
      <div className="card" style={{ maxWidth: 760 }}>
        <Notice type="info" title="Modul dalam pengembangan" message={m.description || 'Menu ini sudah terdaftar dan hak aksesnya sudah dapat diatur. Fitur akan tersedia pada tahap pengembangan berikutnya.'} />
        <dl className="kv" style={{ marginTop: 14 }}>
          <dt>Kode menu</dt><dd><code>{m.code}</code></dd>
          <dt>Status</dt><dd>{m.status === 'PLANNED' ? 'Direncanakan' : m.status}</dd>
          {m.doc_ref && <><dt>Acuan dokumen</dt><dd>{m.doc_ref}</dd></>}
          <dt>Hak Anda</dt><dd>{write ? 'Baca & tulis' : 'Baca saja'}</dd>
        </dl>
      </div>
    </>
  );
}

export async function generateMetadata({ params }) {
  const { code } = await params;
  return { title: `${code} - RME NOTOPURO` };
}
