import type { Metadata } from 'next';
import { AltaVendedor } from './AltaVendedor';
import { COMISION } from '@/lib/lealtad-vendedores';

export const metadata: Metadata = {
  title: 'Vende tarjetas de lealtad con Agentia',
  description: 'Gana por cada negocio que active su tarjeta de lealtad con tu link. Sin invertir en producto.',
};

const total = COMISION.normal[0] + COMISION.normal[1];

export default function VendedoresPage() {
  return (
    <main className="min-h-screen bg-[#080D10] px-5 py-10 text-[#E8F5E9]">
      <div className="mx-auto max-w-md">
        <p className="text-xs font-bold uppercase tracking-widest text-[#4CAF50]">Agentia Lealtad · Vendedores</p>
        <h1 className="mt-2 text-3xl font-extrabold leading-tight">Gana dinero llevando la tarjeta de lealtad a los negocios de tu ciudad</h1>
        <p className="mt-3 text-[#A5D6A7]">Sin invertir en producto. Compartes tu link, el negocio se registra desde su celular y su tarjeta se activa sola en Google Wallet.</p>

        <div className="mt-6 space-y-2 rounded-2xl border border-[#1E3524] bg-[#0F1C13] p-4">
          <Fila t="Cuando tu negocio paga su primer mes" v={`$${COMISION.normal[0]}`} />
          <Fila t="Cuando renueva el segundo mes" v={`$${COMISION.normal[1].toFixed(2)}`} />
          <Fila t="Total por negocio" v={`$${total.toFixed(2)}`} fuerte />
          <p className="pt-1 text-xs text-[#A5D6A7]/80">
            En promociones va al revés: primero ${COMISION.promo[0]} y luego ${COMISION.promo[1]}. Ejemplo: 10 negocios que renuevan = $
            {(total * 10).toLocaleString('en-US')}. Lo que ganes depende de cuántos negocios vendas.
          </p>
        </div>

        <ol className="mt-6 space-y-2 text-sm text-[#E8F5E9]/90">
          <li>1. Te registras aquí y recibes tu link personal, tu panel y la guía de venta.</li>
          <li>2. Compartes tu link con cafeterías, barberías, taquerías, estéticas…</li>
          <li>3. El negocio prueba 15 días gratis; cuando paga, tu comisión aparece en tu panel.</li>
        </ol>

        <AltaVendedor />
      </div>
    </main>
  );
}

function Fila({ t, v, fuerte = false }: { t: string; v: string; fuerte?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-3 ${fuerte ? 'border-t border-[#1E3524] pt-2 font-bold' : ''}`}>
      <span className="text-sm">{t}</span>
      <span className={`font-mono text-lg ${fuerte ? 'text-[#5CF07A]' : 'text-[#E8F5E9]'}`}>{v}</span>
    </div>
  );
}
