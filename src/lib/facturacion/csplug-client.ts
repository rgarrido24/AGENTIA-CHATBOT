// CSPlug REST API client (CSFacturación)
// Docs: https://docs.csfacturacion.com/emision/csplug/api-rest/
//   Producción: POST https://csplug.csfacturacion.com/cfdi
//   Demo:       POST https://csplug.csfacturacion.com/demo/cfdi   (sin validez fiscal, no se almacena)
//   Auth:       HTTP Basic (usuario:contraseña)
//   Respuesta:  201 { message, data: { xml (base64), qr (base64), pdf? (base64) } } · 422 errores de validación · 401 credenciales

import { CSPlugEmitirResponse, CSPlugConsultarResponse } from './types';

const BASE = (process.env.CSPLUG_URL || 'https://csplug.csfacturacion.com').replace(/\/$/, '');

/** CSPLUG_DEMO=true → usa el ambiente de pruebas (no genera facturas con validez fiscal). */
export function csplugDemoActivo(): boolean {
  return /^(1|true|si|yes)$/i.test(process.env.CSPLUG_DEMO || '');
}

function cfdiUrl(): string {
  return `${BASE}${csplugDemoActivo() ? '/demo' : ''}/cfdi`;
}

function authHeader(): string {
  const user = process.env.CSPLUG_USER;
  const pass = process.env.CSPLUG_PASSWORD;
  if (!user || !pass) {
    throw new Error('CSPlug: faltan CSPLUG_USER o CSPLUG_PASSWORD en variables de entorno');
  }
  return 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
}

const f2 = (n: number) => (Math.round((n + Number.EPSILON) * 100) / 100).toFixed(2);

// ─── Conversión del payload interno → estructura JSON de CSPlug ──────────────

type PayloadInterno = ReturnType<typeof import('./cfdi-builder').buildCFDIPayload>;

export function toCSPlugJson(p: PayloadInterno, opts: { includePdf?: boolean } = {}) {
  const conceptos: Record<string, unknown> = {};
  p.conceptos.forEach((c, i) => {
    const traslados = (c.impuestos?.traslados || []).map((t) => ({
      Base: f2(t.base),
      Impuesto: t.impuesto,
      TipoFactor: t.tipoFactor,
      TasaOCuota: Number(t.tasaOCuota).toFixed(6),
      Importe: f2(t.importe),
    }));
    conceptos[String(i)] = {
      ClaveProdServ: c.claveProdServ,
      Cantidad: f2(c.cantidad),
      ClaveUnidad: c.claveUnidad,
      Descripcion: c.descripcion,
      ValorUnitario: f2(c.valorUnitario),
      Importe: f2(c.importe),
      ...(c.descuento ? { Descuento: f2(c.descuento) } : {}),
      ObjetoImp: '02',
      Impuestos: { Traslados: { Traslado: traslados } },
    };
  });

  // Totales: CSPlug no los calcula. Deben cuadrar con la suma de los conceptos ya redondeados.
  let subtotal = 0;
  let descuento = 0;
  let base = 0;
  let ivaTotal = 0;
  for (const c of p.conceptos) {
    subtotal += Math.round(c.importe * 100) / 100;
    descuento += c.descuento ? Math.round(c.descuento * 100) / 100 : 0;
    for (const t of c.impuestos?.traslados || []) {
      base += Math.round(t.base * 100) / 100;
      ivaTotal += Math.round(t.importe * 100) / 100;
    }
  }
  const total = subtotal - descuento + ivaTotal;

  return {
    Version: '4.0',
    // include_pdf se omite: el PAC lo rechazó como atributo del Comprobante. Por defecto CSPlug devuelve el PDF también.
    Serie: p.serie,
    FormaPago: p.formaPago,
    Moneda: p.moneda,
    TipoDeComprobante: p.tipoDeComprobante,
    SubTotal: f2(subtotal),
    ...(descuento ? { Descuento: f2(descuento) } : {}),
    Total: f2(total),
    Exportacion: '01',
    MetodoPago: p.metodoPago,
    LugarExpedicion: p.lugarExpedicion,
    ...('condicionesDePago' in p && p.condicionesDePago ? { CondicionesDePago: p.condicionesDePago } : {}),
    Receptor: {
      Rfc: p.receptor.rfc,
      Nombre: p.receptor.nombre,
      DomicilioFiscalReceptor: p.receptor.domicilioFiscalReceptor,
      RegimenFiscalReceptor: p.receptor.regimenFiscalReceptor,
      UsoCFDI: p.receptor.usoCFDI,
    },
    Emisor: {
      Nombre: p.emisor.nombre,
      RegimenFiscal: p.emisor.regimenFiscal,
      Rfc: p.emisor.rfc,
    },
    Conceptos: { Concepto: conceptos },
    Impuestos: {
      TotalImpuestosTrasladados: f2(ivaTotal),
      Traslados: {
        Traslado: [
          { Base: f2(base), Impuesto: '002', TipoFactor: 'Tasa', TasaOCuota: '0.160000', Importe: f2(ivaTotal) },
        ],
      },
    },
  };
}

function attr(xml: string, tag: string, name: string): string | undefined {
  const m = xml.match(new RegExp(`<${tag}\\b[^>]*?\\b${name}="([^"]*)"`, 's'));
  return m?.[1];
}

function mensajeError(data: any, fallback: string): string {
  if (!data) return fallback;
  const partes: string[] = [];
  if (typeof data.message === 'string') partes.push(data.message);
  if (typeof data.error === 'string') partes.push(data.error);
  const det = data.errors ?? data.errores ?? data.details ?? data.detalle;
  if (det) partes.push(typeof det === 'string' ? det : JSON.stringify(det));
  return partes.length ? partes.join(' · ') : fallback;
}

// ─── Emitir CFDI ──────────────────────────────────────────────────────────────

export async function csplugEmitir(payload: PayloadInterno): Promise<CSPlugEmitirResponse> {
  const res = await fetch(cfdiUrl(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: authHeader(),
    },
    body: JSON.stringify(toCSPlugJson(payload)),
  });

  const text = await res.text();
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    data = undefined;
  }

  if (res.status === 401) {
    return { status: 'error', error: 'Credenciales de CSPlug incorrectas (revisa CSPLUG_USER y CSPLUG_PASSWORD)' };
  }

  if (res.status !== 201 && res.status !== 200) {
    return {
      status: 'error',
      error: mensajeError(data, `CSPlug respondió HTTP ${res.status}`),
      detalleError: text.slice(0, 2000),
    };
  }

  const xmlB64: string | undefined = data?.data?.xml;
  if (!xmlB64) {
    return { status: 'error', error: 'CSPlug no devolvió el XML timbrado', detalleError: text.slice(0, 2000) };
  }

  const xml = Buffer.from(xmlB64, 'base64').toString('utf8');
  const uuid = attr(xml, 'tfd:TimbreFiscalDigital', 'UUID');
  if (!uuid) {
    return { status: 'error', error: 'El XML devuelto no trae timbre fiscal (UUID)', detalleError: xml.slice(0, 1000) };
  }

  return {
    status: 'success',
    uuid,
    folio: attr(xml, 'cfdi:Comprobante', 'Folio') ?? '',
    serie: attr(xml, 'cfdi:Comprobante', 'Serie') ?? payload.serie,
    fechaTimbrado: attr(xml, 'tfd:TimbreFiscalDigital', 'FechaTimbrado') ?? '',
    cfdiSellado: xml,
  };
}

// ─── Consultar CFDI por UUID ──────────────────────────────────────────────────

export async function csplugConsultar(uuid: string): Promise<CSPlugConsultarResponse> {
  const res = await fetch(`${BASE}/cfdi/${encodeURIComponent(uuid)}`, {
    headers: { Accept: 'application/json', Authorization: authHeader() },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`CSPlug consulta HTTP ${res.status}: ${text.slice(0, 500)}`);
  let data: any = {};
  try {
    data = JSON.parse(text);
  } catch {}
  return { status: 'success', uuid, estado: data?.data?.estado || data?.estado || 'vigente' };
}

// ─── Cancelar CFDI ───────────────────────────────────────────────────────────
// OJO: el cuerpo de /cfdi/cancelar aún no está verificado contra la referencia JSON de CSFacturación.

export async function csplugCancelar(
  uuid: string,
  motivo: '01' | '02' | '03' | '04' = '02',
  uuidSustitucion?: string
): Promise<{ status: 'success' | 'error'; mensaje?: string }> {
  const body: Record<string, string> = { uuid, motivo };
  if (motivo === '01' && uuidSustitucion) body.folioSustitucion = uuidSustitucion;

  const res = await fetch(`${BASE}/cfdi/cancelar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: authHeader() },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {}
  if (!res.ok) return { status: 'error', mensaje: mensajeError(data, `HTTP ${res.status}`) };
  return { status: 'success', mensaje: data?.message };
}
