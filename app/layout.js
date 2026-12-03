import './globals.css';
import { ToastProvider } from '@/components/ui';
import PwaManager from '@/components/pwa/PwaManager';
import TableLabels from '@/components/TableLabels';
import { APP_VERSION, BUILD_ID } from '@/lib/build';

export const metadata = {
  title: 'RME - Rekam Medis Elektronik',
  description: 'Rekam Medis Elektronik RSUD R.T. Notopuro Sidoarjo',
  applicationName: 'RME Notopuro',
  // iOS (Safari "Tambahkan ke Layar Utama"): layar penuh, judul & ikon
  appleWebApp: { capable: true, title: 'RME Notopuro', statusBarStyle: 'default' },
  formatDetection: { telephone: false },
  icons: {
    icon: [{ url: '/icons/favicon-32.png?v=29', sizes: '32x32', type: 'image/png' }, { url: '/icons/icon-192.png?v=29', sizes: '192x192', type: 'image/png' }],
    apple: [{ url: '/icons/apple-touch-icon.png?v=29', sizes: '180x180' }],
  },
  other: { 'mobile-web-app-capable': 'yes' },
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#1d4ed8' },
    { media: '(prefers-color-scheme: dark)', color: '#0f172a' },
  ],
};

export default function RootLayout({ children }) {
  return (
    <html lang="id">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" />
      </head>
      <body>
        <ToastProvider>{children}<PwaManager version={APP_VERSION} build={BUILD_ID} /><TableLabels /></ToastProvider>
      </body>
    </html>
  );
}
