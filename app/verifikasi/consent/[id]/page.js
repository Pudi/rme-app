import { ShieldCheck, ShieldX, ShieldAlert } from 'lucide-react';
import { publicVerify } from '@/lib/dcms';

export const metadata = { title: 'Verifikasi Dokumen Persetujuan - RSUD R.T. Notopuro', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';
const fmt = t => (t ? new Date(t).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const LIFE = { ACTIVE: 'Berlaku', WITHDRAWN: 'Ditarik oleh pasien/wakil', REVOKED: 'Dibatalkan', EXPIRED: 'Kedaluwarsa', SUPERSEDED: 'Digantikan versi baru', DRAFT: 'Belum final' };

/* Verifikasi publik dari QR cetakan: hanya menampilkan data minimum (inisial pasien, nomor dokumen, status, hash) — tanpa isi rekam medis. */
export default async function Page({ params, searchParams }) {
  const { id } = await params; const { h } = (await searchParams) || {};
  const v = await publicVerify(id, h).catch(() => null);
  const ok = v?.found && v.integrity && v.lifecycle === 'ACTIVE';
  const tone = !v?.found ? 'bad' : !v.integrity ? 'bad' : ok ? 'ok' : 'warn';
  const Icon = tone === 'ok' ? ShieldCheck : tone === 'warn' ? ShieldAlert : ShieldX;
  return (
    <main className="dc-verify">
      <div className={`dc-verify-card ${tone}`}>
        <span className="dc-verify-ic"><Icon size={40} /><i /></span>
        <small>RSUD R.T. Notopuro Sidoarjo · Digital Consent Management</small>
        <h1>{!v?.found ? 'Dokumen tidak dikenali' : !v.integrity ? 'Integritas dokumen TIDAK valid' : ok ? 'Dokumen asli & berlaku' : `Dokumen asli — ${LIFE[v.lifecycle] || v.lifecycle}`}</h1>
        {v?.found ? <dl>
          <dt>No. dokumen</dt><dd>{v.number}</dd><dt>Jenis</dt><dd>{v.template} (v{v.version}) · {v.domain}</dd><dt>Pasien</dt><dd>{v.initials}</dd>
          <dt>Difinalisasi</dt><dd>{fmt(v.finalized_at)}</dd><dt>Status</dt><dd>{LIFE[v.lifecycle] || v.lifecycle}</dd><dt>SHA-256</dt><dd><code>{v.hash}</code></dd>
        </dl> : <p>Tautan verifikasi tidak cocok dengan dokumen mana pun. Hubungi unit Rekam Medis RSUD R.T. Notopuro.</p>}
        <p className="dc-verify-note">Halaman ini hanya mengonfirmasi keaslian dokumen. Isi rekam medis tidak ditampilkan dan hanya dapat diakses petugas berwenang.</p>
      </div>
    </main>
  );
}
