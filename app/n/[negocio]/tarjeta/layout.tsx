import type { ReactNode } from 'react';
import TenantAuthGuard from '../TenantAuthGuard';

type Props = { children: ReactNode; params: { negocio: string } };

export default function TarjetaLayout({ children, params }: Props) {
  return (
    <TenantAuthGuard negocio={params.negocio} seccion="tarjeta">
      {children}
    </TenantAuthGuard>
  );
}
