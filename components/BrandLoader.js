/* Animasi memuat bergaya aplikasi mobile: maskot RSUD (melayang) di kartu dengan bingkai gradasi beranimasi, cincin berputar dengan titik, teks & bilah progres.
   overlay=true menutup layar (dipakai saat login & perpindahan halaman); delay mencegah kedip pada proses cepat. */
export default function BrandLoader({ text = 'Memuat data..', overlay = true, delay = 0 }) {
  return (
    <div className={overlay ? 'brand-loader overlay' : 'brand-loader'} style={delay ? { animationDelay: `${delay}ms` } : undefined} role="status" aria-live="polite">
      <div className="bl-orb">
        <svg className="bl-ring" viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r="54" className="bl-track" />
          <circle cx="60" cy="60" r="54" className="bl-arc" />
          <circle cx="114" cy="60" r="3.6" className="bl-dot" />
        </svg>
        <div className="bl-tile"><img src="/brand/mascot-256.png" alt="" width="62" height="96" /></div>
      </div>
      <b className="bl-text">{text}</b>
      <span className="bl-bar" aria-hidden="true"><i /></span>
    </div>
  );
}
