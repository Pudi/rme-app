import { ShieldCheck, ShieldX, ShieldAlert } from 'lucide-react';
import { publicVerify } from '@/lib/icu';
import { RESP_KIND } from '@/lib/icu-const';

export const metadata = { title: 'Verifikasi Alat Bantu Napas - RSUD R.T. Notopuro', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';
const fmt = t => (t ? new Date(t).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');

/* Verifikasi publik QR tanda tangan dokter pada pengkajian alat bantu napas: data minimum + cek integritas, tanpa isi rekam medis. */
export default async function Page({ params }) {
  const { token } = await params;
  const v = await publicVerify(token).catch(() => ({ found: false }));
  const ok = v.found && v.integrity && v.status === 'VALIDATED';
  const tone = !v.found ? 'bad' : ok ? 'ok' : v.status === 'VALIDATED' ? 'bad' : 'warn';
  const Icon = tone === 'ok' ? ShieldCheck : tone === 'warn' ? ShieldAlert : ShieldX;
  const title = !v.found ? 'Dokumen tidak dikenali' : ok ? 'Tanda tangan dokter asli & data tidak berubah'
    : v.status === 'VALIDATED' ? 'Integritas data TIDAK valid' : v.status === 'ENTERED_IN_ERROR' ? 'Dokumen ditandai salah input — tidak berlaku' : 'Data telah dikoreksi setelah ditandatangani — menunggu validasi ulang';
  return (
    <main className="dc-verify">
      <div className={`dc-verify-card ${tone}`}>
        <span className="dc-verify-ic"><Icon size={40} /><i /></span>
        <small>RSUD R.T. Notopuro Sidoarjo · Pengkajian Alat Bantu Napas</small>
        <h1>{title}</h1>
        {v.found ? <dl>
          <dt>Jenis</dt><dd>{RESP_KIND[v.kind] || v.kind}</dd><dt>Pasien</dt><dd>{v.initials}</dd>
          <dt>Mulai</dt><dd>{fmt(v.start_at)}</dd><dt>Selesai</dt><dd>{v.end_at ? fmt(v.end_at) : 'Masih terpasang saat ditandatangani'}</dd>
          <dt>Dokter</dt><dd>{v.signer || '-'}</dd><dt>Ditandatangani</dt><dd>{fmt(v.validated_at)}</dd>
          {v.hash && <><dt>SHA-256</dt><dd><code>{v.hash}</code></dd></>}
        </dl> : <p>Kode verifikasi tidak cocok dengan dokumen mana pun. Hubungi unit Rekam Medis RSUD R.T. Notopuro.</p>}
        <p className="dc-verify-note">Halaman ini hanya mengonfirmasi keaslian tanda tangan. Isi rekam medis tidak ditampilkan.</p>
      </div>
    </main>
  );
}
