/* Web App Manifest (PWA) — Android/Chrome memakai ini untuk "Pasang aplikasi"; iOS memakai apple-touch-icon & meta di layout */
export default function manifest() {
  return {
    id: '/',
    name: 'RME RSUD R.T. Notopuro',
    short_name: 'RME Notopuro',
    description: 'Rekam Medis Elektronik RSUD R.T. Notopuro Sidoarjo',
    lang: 'id',
    start_url: '/dashboard?source=pwa',
    scope: '/',
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    orientation: 'any',
    background_color: '#f1f5f9',
    theme_color: '#1e3a8a',
    categories: ['medical', 'health', 'productivity'],
    icons: [
      { src: '/icons/icon-192.png?v=28', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png?v=28', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-192.png?v=28', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/icon-maskable-512.png?v=28', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Worklist Pasien', url: '/rme/worklist', icons: [{ src: '/icons/icon-192.png?v=28', sizes: '192x192' }] },
      { name: 'Loket IGD', url: '/pendaftaran/igd', icons: [{ src: '/icons/icon-192.png?v=28', sizes: '192x192' }] },
      { name: 'Bed Management', url: '/bed', icons: [{ src: '/icons/icon-192.png?v=28', sizes: '192x192' }] },
    ],
  };
}
