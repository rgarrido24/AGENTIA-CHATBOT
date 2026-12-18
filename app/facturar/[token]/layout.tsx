import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Genera tu factura',
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
