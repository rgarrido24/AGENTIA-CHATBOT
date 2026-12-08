import { NextResponse } from 'next/server';
import { getMongoDb } from '@/lib/mongodb';
import { activarSolicitud, SOLICITUDES } from '@/lib/lealtad-provision';
import { aplicarRenovacion } from '@/lib/lealtad-renovaciones';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Protegida por el login de /admin (middleware). GET: solicitudes y negocios. POST {ref}: confirma pago manual y activa. */
export async function GET(req: Request) {
  const db = await getMongoDb();
  const verArchivadas = new URL(req.url).searchParams.get('archivadas') === '1';
  const solicitudes = await db
    .collection(SOLICITUDES)
    .find(verArchivadas ? {} : { archivada: { $ne: true } })
    .sort({ createdAt: -1 })
    .limit(200)
    .toArray();
  const tenants = await db
    .collection('loyalty_tenants')
    .find({ isDemo: { $ne: true }, plan: { $ne: 'demo' } })
    .project({ key: 1, nombre: 1, plan: 1, panelActivo: 1, vigenteHasta: 1, whatsapp: 1, estadoSuscripcion: 1, createdAt: 1, collection: 1, origen: 1, desactivadoTotal: 1, bienvenida: 1, pais: 1, periodo: 1, sucursales: 1 })
    .sort({ createdAt: -1 })
    .toArray();
  // Uso real de cada negocio: clientes registrados y fecha de la última venta/visita.
  const uso = await Promise.all(
    tenants.map(async (t) => {
      try {
        const nombreCol = String(t.collection || `${t.key}_clientes`);
        const r = await db
          .collection(nombreCol)
          .aggregate([{ $group: { _id: null, n: { $sum: 1 }, ultima: { $max: '$ultimaVisita' } } }])
          .toArray();
        return { key: t.key, clientes: Number(r[0]?.n ?? 0), ultimaVenta: r[0]?.ultima ? String(r[0].ultima) : null };
      } catch {
        return { key: t.key, clientes: 0, ultimaVenta: null as string | null };
      }
    }),
  );
  const usoPorKey = new Map(uso.map((u) => [u.key, u]));
  return NextResponse.json({
    solicitudes: solicitudes.map((s) => ({
      ref: s.ref, tipo: s.tipo, trial: !!s.trial, estado: s.estado, negocio: s.negocio, whatsapp: s.whatsapp,
      pago: s.pago, total: s.total, periodo: s.periodo, concepto: s.concepto ?? null, createdAt: s.createdAt,
      error: s.error ?? null, tenantKey: s.tenantKey ?? null, archivada: s.archivada === true, src: s.src ?? null,
    })),
    tenants: tenants.map((t) => ({ ...t, clientes: usoPorKey.get(String(t.key))?.clientes ?? 0, ultimaVenta: usoPorKey.get(String(t.key))?.ultimaVenta ?? null })),
  });
}

/** Estados que se pueden borrar de verdad (nunca se cobró ni se activó nada). */
const BORRABLES = ['pendiente_spei', 'pendiente_pago', 'error_checkout', 'monto_no_coincide', 'error_activacion'];

export async function POST(req: Request) {
  const { ref, accion, dias } = (await req.json().catch(() => ({}))) as { ref?: string; accion?: string; dias?: number };
  const colS = (await getMongoDb()).collection(SOLICITUDES);

  // Limpieza masiva: borra los pendientes/errores con más de N días (por defecto 7) y archiva el historial cerrado viejo.
  if (accion === 'limpiar') {
    const n = Math.max(1, Math.min(365, Number(dias) || 7));
    const corte = new Date(Date.now() - n * 24 * 3600 * 1000);
    const borradas = await colS.deleteMany({ estado: { $in: BORRABLES }, createdAt: { $lt: corte } });
    const archivadas = await colS.updateMany(
      { estado: 'activada', createdAt: { $lt: corte }, archivada: { $ne: true } },
      { $set: { archivada: true } },
    );
    return NextResponse.json({ ok: true, borradas: borradas.deletedCount, archivadas: archivadas.modifiedCount });
  }

  if (!ref) return NextResponse.json({ error: 'ref requerido' }, { status: 400 });

  if (accion === 'borrar') {
    const r = await colS.deleteOne({ ref, estado: { $in: BORRABLES } });
    if (r.deletedCount === 0) {
      return NextResponse.json({ error: 'Solo se pueden borrar pendientes o con error. Las ya activadas se archivan.' }, { status: 409 });
    }
    return NextResponse.json({ ok: true });
  }
  if (accion === 'archivar') {
    const r = await colS.updateOne({ ref }, { $set: { archivada: true } });
    if (r.matchedCount === 0) return NextResponse.json({ error: 'No existe' }, { status: 404 });
    return NextResponse.json({ ok: true });
  }
  if (accion === 'desarchivar') {
    await colS.updateOne({ ref }, { $set: { archivada: false } });
    return NextResponse.json({ ok: true });
  }

  const col = colS;
  const sol = await col.findOne({ ref });
  if (!sol) return NextResponse.json({ error: 'No existe' }, { status: 404 });
  if (sol.estado === 'activada') return NextResponse.json({ error: 'Ya estaba activada' }, { status: 409 });

  await col.updateOne(
    { ref, estado: { $in: ['pendiente_spei', 'pendiente_pago', 'error_checkout', 'monto_no_coincide'] } },
    { $set: { estado: 'pagado', pagadoAt: new Date(), pagoConfirmadoManual: true } },
  );
  const r = sol.tipo === 'renovacion' ? await aplicarRenovacion(ref) : await activarSolicitud(ref);
  return NextResponse.json(r, { status: r.ok ? 200 : 500 });
}
