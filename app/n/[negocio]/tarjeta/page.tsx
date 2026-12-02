import { TarjetaForm } from './TarjetaForm';

export default function TarjetaPage({ params }: { params: { negocio: string } }) {
  return <TarjetaForm tenantId={params.negocio} />;
}
