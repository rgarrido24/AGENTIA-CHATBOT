// /api/facturacion/solicitudes  (panel, autenticado)
// GET  → últimos links de autofactura
// POST → crea un link: { cotizacionFolio } (CWF) o { marca, conceptos[] } (venta manual)

import { NextRequest, NextResponse } from 'next/server';
import { getMongoDb } from '@/lib/mongodb';
import { getCwfCotizacionByFolio } from '@/lib/cwf-cotizaciones-db';
import { isPanelAuthorized } from '@/src/lib/facturacion/auth';
import type { ConceptoCFDI, Marca } from '@/src/lib/facturacion/types';
import {
  conceptosDesdeCotizacion,
  crearSolicitud,
  solicitudesCol,
  urlSolicitud,
  totalesConceptos,
} from '@/src/lib/facturacion/solicitudes';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  if (!isPanelAuthorized(req)) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  try {
    const col = await solicitudesCol();
    const docs = await col.find({}, { projection: { conceptos: 0 } }).sort({ createdAt: -1 }).limit(40).toArray();
    const now = Date.now();
    const items = docs.map((d) => ({
      token: d.token,
      url: urlSolicitud(d.token),
      marca: d.marca,
      origen: d.origen,
      total: d.total,
      clienteHint: d.clienteHint,
      // Una pendiente vencida se muestra como vencida
      estado: d.estado === 'pendiente' && new Date(d.expiresAt).getTime() < now ? 'vencida' : d.estado,
      expiresAt: d.expiresAt,
      createdAt: d.createdAt,
      uuid: d.uuid,
      serie: d.serie,
      folioFactura: d.folioFactura,
      receptorNombre: d.receptorNombre,
      envio: d.envio,
    }));
    return NextResponse.json({ items });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Error interno' }, { status: 500 });
  }
}

type ManualConcepto = { descripcion?: string; cantidad?: number; valorUnitario?: number; claveProdServ?: string; claveUnidad?: string };

export async function POST(req: NextRequest) {
  if (!isPanelAuthorized(req)) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  let body: {
    cotizacionFolio?: string;
    marca?: Marca;
    conceptos?: ManualConcepto[];
    formaPago?: string;
    metodoPago?: string;
    nombre?: string;
    whatsapp?: string;
    diasVigencia?: number;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
  }

  try {
    const col = await solicitudesCol();

    // ── Desde cotización CWF (solo confirmadas) ─────────────────────────────
    if (body.cotizacionFolio) {
      const folio = String(body.cotizacionFolio).trim();
      const cot = await getCwfCotizacionByFolio(folio);
      if (!cot) return NextResponse.json({ error: `No existe la cotización ${folio}` }, { status: 404 });
      if (cot.estado !== 'confirmada') {
        return NextResponse.json(
          { error: `La cotización ${folio} está "${cot.estado}". Solo se puede autofacturar una venta confirmada; si quieres, fácturala tú desde el panel.` },
          { status: 409 },
        );
      }

      const db = await getMongoDb();
      const raw = await db.collection('cwf_cotizaciones').findOne({ folio });
      if (raw?.facturaUuid) {
        return NextResponse.json({ error: `La cotización ${folio} ya fue facturada.` }, { status: 409 });
      }

      const previa = await col.findOne({
        'origen.folio': folio,
        estado: { $in: ['pendiente', 'procesando', 'facturada'] },
      });
      if (previa) {
        if (previa.estado === 'pendiente' && new Date(previa.expiresAt).getTime() > Date.now()) {
          return NextResponse.json({ token: previa.token, url: urlSolicitud(previa.token), total: previa.total, yaExistia: true });
        }
        if (previa.estado === 'facturada') {
          return NextResponse.json({ error: `La cotización ${folio} ya fue facturada.` }, { status: 409 });
        }
        if (previa.estado === 'procesando') {
          return NextResponse.json({ error: `La cotización ${folio} se está facturando en este momento.` }, { status: 409 });
        }
        // pendiente pero vencida → se genera un link nuevo
        await col.updateOne({ token: previa.token }, { $set: { estado: 'cancelada', updatedAt: new Date() } });
      }

      const conceptos = conceptosDesdeCotizacion(cot);
      if (!conceptos.length) return NextResponse.json({ error: 'La cotización no tiene productos' }, { status: 400 });

      const s = await crearSolicitud({
        marca: 'cwf',
        origen: { tipo: 'cotizacion_cwf', folio },
        conceptos,
        formaPago: body.formaPago,
        metodoPago: body.metodoPago,
        clienteHint: { nombre: cot.cliente.negocio || cot.cliente.nombre, whatsapp: cot.cliente.whatsapp },
        diasVigencia: body.diasVigencia,
      });
      return NextResponse.json({
        token: s.token,
        url: urlSolicitud(s.token),
        total: s.total,
        diferenciaConCotizacion: Math.round((s.total - cot.total) * 100) / 100,
      });
    }

    // ── Venta manual (Agentia o CWF) ────────────────────────────────────────
    if (!body.marca || !['agentia', 'cwf'].includes(body.marca) || !Array.isArray(body.conceptos) || !body.conceptos.length) {
      return NextResponse.json({ error: 'Falta la marca y al menos un concepto' }, { status: 400 });
    }

    const conceptos: ConceptoCFDI[] = [];
    for (const c of body.conceptos.slice(0, 20)) {
      const descripcion = String(c.descripcion || '').trim().slice(0, 200);
      const cantidad = Number(c.cantidad);
      const valorUnitario = Number(c.valorUnitario);
      if (!descripcion || !(cantidad > 0) || !(valorUnitario > 0) || cantidad > 9999 || valorUnitario > 10_000_000) {
        return NextResponse.json({ error: 'Cada concepto necesita descripción, cantidad y precio mayores a 0' }, { status: 400 });
      }
      const esCwf = body.marca === 'cwf';
      const clave = /^\d{8}$/.test(String(c.claveProdServ || '')) ? String(c.claveProdServ) : esCwf ? '31211707' : '81112105';
      const unidad = /^[A-Z0-9]{2,3}$/.test(String(c.claveUnidad || '')) ? String(c.claveUnidad) : esCwf ? '5C' : 'E48';
      conceptos.push({
        claveProdServ: clave,
        claveUnidad: unidad,
        unidad: unidad === 'E48' ? 'Servicio' : unidad === 'H87' ? 'Pieza' : unidad === '5C' ? 'Galón' : 'Unidad',
        cantidad,
        descripcion,
        valorUnitario: Math.round(valorUnitario * 100) / 100,
      });
    }

    const s = await crearSolicitud({
      marca: body.marca,
      origen: { tipo: 'manual' },
      conceptos,
      formaPago: body.formaPago,
      metodoPago: body.metodoPago,
      clienteHint: { nombre: body.nombre?.trim().slice(0, 120) || undefined, whatsapp: body.whatsapp?.replace(/\D/g, '').slice(-10) || undefined },
      diasVigencia: body.diasVigencia,
    });
    return NextResponse.json({ token: s.token, url: urlSolicitud(s.token), total: totalesConceptos(conceptos).total });
  } catch (e) {
    console.error('[facturacion/solicitudes POST]', e);
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Error interno' }, { status: 500 });
  }
}
