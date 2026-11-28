import './globals.css';
import { ToastProvider } from '@/components/ui';

export const metadata = {
  title: 'RME - Rekam Medis Elektronik',
  description: 'Rekam Medis Elektronik: login biometrik & manajemen user',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#0e7c86' },
    { media: '(prefers-color-scheme: dark)', color: '#0f1b21' },
  ],
};

export default function RootLayout({ children }) {
  return (
    <html lang="id">
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
