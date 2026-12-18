import type { Metadata, Viewport } from 'next';
import AdminAuthGuard from '@/components/AdminAuthGuard';
import AdminPwa from '@/components/AdminPwa';

export const metadata: Metadata = {
  title: 'Agentia Admin',
  manifest: '/admin-app.webmanifest',
  icons: { icon: '/pwa/agentia/icon-192.png', apple: '/pwa/agentia/icon-192.png' },
  appleWebApp: { capable: true, title: 'Agentia Admin', statusBarStyle: 'black-translucent' },
};

export const viewport: Viewport = { themeColor: '#0a0f1a' };

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AdminAuthGuard fromPath="/admin/dashboard">
      <AdminPwa />
      {children}
    </AdminAuthGuard>
  );
}
