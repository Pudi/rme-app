export const metadata = { title: 'Offline - RME NOTOPURO' };
/* Halaman statis untuk PWA saat tidak ada koneksi (di-cache service worker). Tidak memuat data pasien. */
export default function Offline() {
  return (
    <main className="pwa-offline">
      <img src="/icons/icon-192.png" alt="" width={72} height={72} />
      <h1>Tidak ada koneksi</h1>
      <p>RME membutuhkan koneksi ke server rumah sakit. Data pasien tidak disimpan di perangkat demi keamanan.</p>
      <p className="muted">Periksa Wi-Fi/data seluler, lalu coba lagi.</p>
      <a className="btn primary" href="/dashboard">Coba lagi</a>
    </main>
  );
}
