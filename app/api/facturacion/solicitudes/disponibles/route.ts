// GET /api/facturacion/solicitudes/disponibles
// Cotizaciones CWF confirmadas que todavía no se han facturado ni tienen link activo.

import { NextRequest, NextResponse } from 'next/server';
import { getMongoDb } from '@/lib/mongodb';
import { isPanelAuthorized } from '@/src/lib/facturacion/auth';
import { solicitudesCol } from '@/src/lib/facturacion/solicitudes';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  if (!isPanelAuthorized(req)) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  try {
    const db = await getMongoDb();
    const cots = await db
      .collection('cwf_cotizaciones')
      .find({ estado: 'confirmada', facturaUuid: { $exists: false } })
      .sort({ fecha: -1 })
      .limit(60)
      .toArray();

    const col = await solicitudesCol();
    const usadas = await col
      .find({ 'origen.folio': { $in: cots.map((c) => String(c.folio)) }, estado: { $in: ['procesando', 'facturada'] } }, { projection: { 'origen.folio': 1 } })
      .toArray();
    const bloqueadas = new Set(usadas.map((u) => u.origen.folio));

    const items = cots
      .filter((c) => !bloqueadas.has(String(c.folio)))
      .map((c) => ({
        folio: String(c.folio),
        fecha: c.fecha,
        cliente: String(c.cliente?.negocio || c.cliente?.nombre || ''),
        total: Number(c.total),
      }));
    return NextResponse.json({ items });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Error interno' }, { status: 500 });
  }
}
