import { ShieldCheck, ShieldX, ShieldAlert } from 'lucide-react';
import { publicVerify } from '@/lib/hdm';

export const metadata = { title: 'Verifikasi Surat - RSUD R.T. Notopuro', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';
const fmt = t => (t ? new Date(t).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const ST = { ISSUED: 'Berlaku', REVOKED: 'Dicabut — tidak berlaku', SUPERSEDED: 'Digantikan surat yang lebih baru' };

/* Verifikasi publik surat (QR): data minimum — nomor, jenis, inisial pasien, penandatangan, status, hash. Tanpa isi rekam medis. */
export default async function Page({ params }) {
  const { token } = await params;
  const v = await publicVerify(token).catch(() => ({ found: false }));
  const ok = v.found && v.integrity && v.status === 'ISSUED';
  const tone = !v.found || !v.integrity ? 'bad' : ok ? 'ok' : 'warn';
  const Icon = tone === 'ok' ? ShieldCheck : tone === 'warn' ? ShieldAlert : ShieldX;
  return (
    <main className="dc-verify">
      <div className={`dc-verify-card ${tone}`}>
        <span className="dc-verify-ic"><Icon size={40} /><i /></span>
        <small>RSUD R.T. Notopuro Sidoarjo · Dokumen & Surat Pasien</small>
        <h1>{!v.found ? 'Surat tidak dikenali' : !v.integrity ? 'Integritas surat TIDAK valid' : ok ? 'Surat asli & berlaku' : `Surat asli — ${ST[v.status] || v.status}`}</h1>
        {v.found ? <dl>
          <dt>Nomor</dt><dd>{v.number}</dd><dt>Jenis</dt><dd>{v.type}</dd><dt>Pasien</dt><dd>{v.initials}</dd>
          <dt>Penandatangan</dt><dd>{v.signer}</dd><dt>Terbit</dt><dd>{fmt(v.issued_at)}</dd><dt>Status</dt><dd>{ST[v.status] || v.status}</dd><dt>SHA-256</dt><dd><code>{v.hash}</code></dd>
        </dl> : <p>Kode verifikasi tidak cocok dengan surat mana pun. Hubungi unit Rekam Medis RSUD R.T. Notopuro.</p>}
        <p className="dc-verify-note">Halaman ini hanya mengonfirmasi keaslian surat. Isi rekam medis tidak ditampilkan.</p>
      </div>
    </main>
  );
}
