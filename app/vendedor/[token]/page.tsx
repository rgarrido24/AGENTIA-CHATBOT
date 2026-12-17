import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getMongoDb } from '@/lib/mongodb';
import { COMISIONES, linkVendedor, VENDEDORES, type Vendedor } from '@/lib/lealtad-vendedores';
import { CopiarLink } from './CopiarLink';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Mi panel de vendedor · Agentia', robots: { index: false } };

const fecha = (d?: Date | string | null) =>
  d ? new Date(d).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', timeZone: 'America/Mexico_City' }) : '—';
const pesos = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

function estadoNegocio(t: Record<string, any>, pagos: number): string {
  if (pagos >= 2) return 'Renovó';
  if (pagos === 1) return 'Pagó';
  if (t.plan === 'trial' && t.estadoSuscripcion !== 'vencida') return 'En prueba';
  if (t.estadoSuscripcion === 'vencida') return 'Prueba terminada';
  return 'Activo';
}

export default async function PanelVendedor({ params }: { params: { token: string } }) {
  const token = String(params.token || '').replace(/[^a-f0-9]/g, '');
  if (token.length < 32) notFound();
  const db = await getMongoDb();
  const v = (await db.collection(VENDEDORES).findOne({ token })) as Vendedor | null;
  if (!v) notFound();

  const [negocios, comisiones] = await Promise.all([
    db.collection('loyalty_tenants').find({ vendedor: v.codigo }).project({ key: 1, nombre: 1, giro: 1, plan: 1, estadoSuscripcion: 1, createdAt: 1 }).sort({ createdAt: -1 }).toArray(),
    db.collection(COMISIONES).find({ vendedor: v.codigo }).sort({ createdAt: -1 }).toArray(),
  ]);
  const pagosPor = new Map<string, number>();
  for (const c of comisiones) pagosPor.set(String(c.tenantKey), (pagosPor.get(String(c.tenantKey)) ?? 0) + 1);
  const ganado = comisiones.reduce((s, c) => s + Number(c.monto || 0), 0);
  const pagado = comisiones.filter((c) => c.estado === 'pagada').reduce((s, c) => s + Number(c.monto || 0), 0);

  return (
    <main className="min-h-screen bg-[#080D10] px-5 py-8 text-[#E8F5E9]">
      <div className="mx-auto max-w-xl">
        <p className="text-xs font-bold uppercase tracking-widest text-[#4CAF50]">Mi panel de vendedor</p>
        <h1 className="mt-1 text-2xl font-extrabold">Hola, {v.nombre.split(/\s+/)[0]} 💚</h1>

        <div className="mt-4 rounded-2xl border border-[#1E3524] bg-[#0F1C13] p-4">
          <p className="text-sm text-[#A5D6A7]">Tu link personal</p>
          <p className="mt-1 break-all font-mono text-[#5CF07A]">{linkVendedor(v.codigo)}</p>
          <CopiarLink link={linkVendedor(v.codigo)} />
          <a href="/vendedores/guia" className="ml-3 text-sm font-semibold text-[#5CF07A] underline">Guía de venta</a>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <Kpi n={String(negocios.length)} t="Negocios" />
          <Kpi n={pesos(ganado)} t="Ganado" />
          <Kpi n={pesos(ganado - pagado)} t="Por pagarte" />
        </div>

        <h2 className="mt-8 text-lg font-bold">Tus negocios</h2>
        {negocios.length === 0 && <p className="mt-2 text-sm text-[#A5D6A7]">Aún no hay negocios con tu link. Compártelo con el primero 💪</p>}
        <div className="mt-2 space-y-2">
          {negocios.map((t) => (
            <div key={String(t.key)} className="flex items-center justify-between rounded-xl border border-[#1E3524] bg-[#0F1C13] px-3 py-2">
              <div>
                <p className="font-semibold">{String(t.nombre)}</p>
                <p className="text-xs text-[#A5D6A7]">{String(t.giro || '')} · desde {fecha(t.createdAt)}</p>
              </div>
              <span className="rounded-full bg-[#12301A] px-2 py-1 text-xs font-bold text-[#5CF07A]">{estadoNegocio(t, pagosPor.get(String(t.key)) ?? 0)}</span>
            </div>
          ))}
        </div>

        <h2 className="mt-8 text-lg font-bold">Tus comisiones</h2>
        {comisiones.length === 0 && <p className="mt-2 text-sm text-[#A5D6A7]">Cuando un negocio tuyo pague, aquí aparece lo que ganaste.</p>}
        <div className="mt-2 space-y-2">
          {comisiones.map((c) => (
            <div key={String(c._id)} className="flex items-center justify-between rounded-xl border border-[#1E3524] bg-[#0F1C13] px-3 py-2">
              <div>
                <p className="font-semibold">{String(c.negocio)}</p>
                <p className="text-xs text-[#A5D6A7]">
                  {c.esquema === 'anual' ? 'Pago anual' : `Pago ${c.numeroPago}`} · {fecha(c.createdAt)}
                </p>
              </div>
              <div className="text-right">
                <p className="font-mono font-bold">{pesos(Number(c.monto))}</p>
                <p className={`text-xs font-bold ${c.estado === 'pagada' ? 'text-[#5CF07A]' : 'text-yellow-300'}`}>
                  {c.estado === 'pagada' ? `Pagada ${fecha(c.pagadaAt)}` : 'Por pagarte'}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}

function Kpi({ n, t }: { n: string; t: string }) {
  return (
    <div className="rounded-xl border border-[#1E3524] bg-[#0F1C13] p-3">
      <p className="font-mono text-lg font-bold text-[#5CF07A]">{n}</p>
      <p className="text-[11px] uppercase tracking-wide text-[#A5D6A7]">{t}</p>
    </div>
  );
}
