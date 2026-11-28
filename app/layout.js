import './globals.css';
import { ToastProvider } from '@/components/ui';

export const metadata = {
  title: 'RME - Rekam Medis Elektronik',
  description: 'Rekam Medis Elektronik: login biometrik & manajemen user',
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
