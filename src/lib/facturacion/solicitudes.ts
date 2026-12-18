// Solicitudes de factura: "links de autofactura".
// Tú generas un link por venta; el cliente captura sus datos fiscales y se factura solo.

import crypto from 'crypto';
import { getMongoClient } from '@/lib/mongodb';
import type { CwfCotizacion } from '@/lib/cwf-cotizaciones';
import type { ConceptoCFDI, Marca } from './types';

export const SOLICITUDES_COLLECTION = 'solicitudes_factura';
export const DIAS_VIGENCIA_DEFAULT = 30;
const IVA = 0.16;

// Claves SAT para ventas de CWF (ajustables sin tocar código; confirmar con el contador)
const CLAVE_PRODUCTO_CWF = process.env.CFDI_CLAVE_PRODUCTO_CWF || '31211707';
// Galón (3.79 L) → 5C Galón (US) · Cubeta 19 L → H87 Pieza (ajustable por env)
const UNIDAD_GALON_CWF = process.env.CFDI_UNIDAD_GALON_CWF || '5C';
const UNIDAD_CUBETA_CWF = process.env.CFDI_UNIDAD_CUBETA_CWF || 'H87';
const CLAVE_ENVIO = process.env.CFDI_CLAVE_ENVIO || '78101800';

export type SolicitudEstado = 'pendiente' | 'procesando' | 'facturada' | 'cancelada';

export interface SolicitudFactura {
  token: string;
  marca: Marca;
  estado: SolicitudEstado;
  origen: { tipo: 'cotizacion_cwf' | 'manual'; folio?: string };
  conceptos: ConceptoCFDI[]; // valorUnitario SIN IVA
  formaPago: string;
  metodoPago: string;
  subtotal: number;
  iva: number;
  total: number;
  clienteHint?: { nombre?: string; whatsapp?: string };
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
  // Resultado
  uuid?: string;
  serie?: string;
  folioFactura?: string;
  facturadaAt?: Date;
  receptorRFC?: string;
  receptorNombre?: string;
  envio?: { email?: string; whatsapp?: string };
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function newToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

/** Mismos totales que calcula cfdi-builder (para mostrar lo que se va a timbrar). */
export function totalesConceptos(conceptos: ConceptoCFDI[]) {
  let subtotal = 0;
  let iva = 0;
  for (const c of conceptos) {
    const importe = c.valorUnitario * c.cantidad - (c.descuento || 0);
    subtotal += importe;
    iva += importe * IVA;
  }
  return {
    subtotal: round2(subtotal),
    iva: round2(iva),
    total: round2(subtotal + iva),
  };
}

function envioConcepto(valorUnitario: number): ConceptoCFDI {
  return {
    claveProdServ: CLAVE_ENVIO,
    claveUnidad: 'E48',
    unidad: 'Servicio',
    cantidad: 1,
    descripcion: 'Servicio de envío',
    valorUnitario,
  };
}

/** Cotización CWF (precios con IVA incluido) → conceptos CFDI (valor unitario sin IVA). */
export function conceptosDesdeCotizacion(cot: CwfCotizacion): ConceptoCFDI[] {
  const conceptos: ConceptoCFDI[] = cot.productos
    .filter((p) => p.cantidad > 0)
    .map((p) => ({
      claveProdServ: CLAVE_PRODUCTO_CWF,
      claveUnidad: p.presentacion === 'Cubeta 19L' ? UNIDAD_CUBETA_CWF : UNIDAD_GALON_CWF,
      unidad: (p.presentacion === 'Cubeta 19L' ? UNIDAD_CUBETA_CWF : UNIDAD_GALON_CWF) === '5C' ? 'Galón' : 'Pieza',
      cantidad: p.cantidad,
      descripcion: `${p.producto} ${p.presentacion} ${p.color}`.trim(),
      valorUnitario: round2(p.precioUnitario / (1 + IVA)),
    }));

  if (cot.envio > 0) {
    // El envío se cobró con IVA incluido. Se busca el valor unitario (a 2 decimales) con el que el
    // total del CFDI cuadre al centavo con lo que pagó el cliente (el redondeo de las líneas puede
    // desviar 1-2 centavos).
    const base = round2(cot.envio / (1 + IVA));
    let mejor = base;
    let dif = Infinity;
    for (let k = -3; k <= 3; k++) {
      const vu = round2(base + k / 100);
      const d = Math.abs(totalesConceptos([...conceptos, envioConcepto(vu)]).total - cot.total);
      if (d < dif - 1e-9) {
        dif = d;
        mejor = vu;
      }
    }
    conceptos.push(envioConcepto(mejor));
  }
  return conceptos;
}

export function siteBaseUrl(): string {
  const env = (process.env.NEXT_PUBLIC_SITE_URL ?? '').trim().replace(/\/$/, '');
  return env || 'https://agentia.software';
}

export function urlSolicitud(token: string): string {
  return `${siteBaseUrl()}/facturar/${token}`;
}

export async function solicitudesCol() {
  const client = await getMongoClient();
  const db = client.db(process.env.MONGODB_DB);
  const col = db.collection<SolicitudFactura>(SOLICITUDES_COLLECTION);
  // Índices idempotentes (barato si ya existen)
  await col.createIndex({ token: 1 }, { unique: true }).catch(() => {});
  await col.createIndex({ 'origen.folio': 1 }).catch(() => {});
  return col;
}

export async function crearSolicitud(input: {
  marca: Marca;
  origen: SolicitudFactura['origen'];
  conceptos: ConceptoCFDI[];
  formaPago?: string;
  metodoPago?: string;
  clienteHint?: SolicitudFactura['clienteHint'];
  diasVigencia?: number;
}): Promise<SolicitudFactura> {
  const { subtotal, iva, total } = totalesConceptos(input.conceptos);
  const now = new Date();
  const dias = Math.min(Math.max(input.diasVigencia ?? DIAS_VIGENCIA_DEFAULT, 1), 90);
  const doc: SolicitudFactura = {
    token: newToken(),
    marca: input.marca,
    estado: 'pendiente',
    origen: input.origen,
    conceptos: input.conceptos,
    formaPago: input.formaPago || '03',
    metodoPago: input.metodoPago || 'PUE',
    subtotal,
    iva,
    total,
    clienteHint: input.clienteHint,
    expiresAt: new Date(now.getTime() + dias * 24 * 60 * 60 * 1000),
    createdAt: now,
    updatedAt: now,
  };
  const col = await solicitudesCol();
  await col.insertOne(doc as any);
  return doc;
}

export const MARCA_NOMBRE: Record<Marca, string> = {
  agentia: 'Agentia Software',
  cwf: 'CWF México',
};
