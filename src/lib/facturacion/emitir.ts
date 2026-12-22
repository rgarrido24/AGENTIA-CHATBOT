// Emisión + guardado compartido: lo usan el panel (/api/facturacion/emitir)
// y la autofactura del cliente (/api/facturar/[token]).

import { buildCFDIPayload } from './cfdi-builder';
import { csplugEmitir, csplugDemoActivo } from './csplug-client';
import type { EmitirCFDIRequest, FacturaRecord } from './types';
import { getMongoClient } from '@/lib/mongodb';

export class EmitirError extends Error {
  detalle?: string;
  constructor(message: string, detalle?: string) {
    super(message);
    this.detalle = detalle;
  }
}

export type EmitirResultado = {
  uuid: string;
  serie: string;
  folio: string;
  subtotal: number;
  iva: number;
  total: number;
  xmlUrl?: string;
  pdfUrl?: string;
  xml?: string;
};

export async function emitirYGuardar(
  body: EmitirCFDIRequest,
  createdBy: string,
  extra: Partial<FacturaRecord> = {},
): Promise<EmitirResultado> {
  const payload = buildCFDIPayload(body);
  const result = await csplugEmitir(payload);

  if (result.status === 'error') {
    throw new EmitirError(result.error || 'Error al timbrar', result.detalleError);
  }

  const subtotal = payload.subtotal;
  const iva = payload.impuestos.totalImpuestosTrasladados;
  const total = payload.total;

  const record: FacturaRecord = {
    marca: body.marca,
    uuid: result.uuid!,
    folio: result.folio!,
    serie: result.serie!,
    fechaEmision: new Date(),
    fechaTimbrado: result.fechaTimbrado!,
    receptorRFC: body.receptor.rfc,
    receptorNombre: body.receptor.nombre,
    subtotal,
    iva,
    total,
    estado: 'vigente',
    xmlUrl: result.xmlUrl,
    pdfUrl: result.pdfUrl,
    xml: result.cfdiSellado, // para generar el PDF con el diseño de la marca
    clientId: body.clientId,
    createdBy,
    ...(csplugDemoActivo() ? { demo: true } : {}),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...extra,
  };

  const client = await getMongoClient();
  const db = client.db(process.env.MONGODB_DB);
  await db.collection('facturas').insertOne(record as any);

  return {
    uuid: result.uuid!,
    serie: result.serie!,
    folio: result.folio!,
    subtotal,
    iva,
    total,
    xmlUrl: result.xmlUrl,
    pdfUrl: result.pdfUrl,
    xml: result.cfdiSellado,
  };
}
