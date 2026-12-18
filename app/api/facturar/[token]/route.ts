// /api/facturar/[token]  (PÚBLICO — el acceso lo da el token del link)
// GET  → datos seguros de la venta para mostrar al cliente
// POST → el cliente captura sus datos fiscales y se timbra la factura

import { NextRequest, NextResponse } from 'next/server';
import { getMongoDb } from '@/lib/mongodb';
import { emitirYGuardar, EmitirError } from '@/src/lib/facturacion/emitir';
import { enviarPorCorreo, enviarPorWhatsApp } from '@/src/lib/facturacion/entrega';
import { MARCA_NOMBRE, solicitudesCol } from '@/src/lib/facturacion/solicitudes';

export const runtime = 'nodejs';
export const maxDuration = 60;

const RFC_RE = /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/;
const USOS = new Set(['G01', 'G02', 'G03', 'I01', 'I02', 'I03', 'I04', 'I05', 'I06', 'I07', 'I08', 'D01', 'D02', 'D03', 'D04', 'D05', 'D06', 'D07', 'D08', 'D09', 'D10', 'S01', 'CP01', 'CN01']);
const REGIMENES = new Set(['601', '603', '605', '606', '607', '608', '610', '611', '612', '614', '615', '616', '620', '621', '622', '623', '624', '625', '626']);

// Freno básico contra abuso (por instancia): 12 intentos/hora por IP
const intentos = new Map<string, { n: number; t: number }>();
function limitado(ip: string): boolean {
  const now = Date.now();
  const e = intentos.get(ip);
  if (!e || now - e.t > 3600_000) {
    intentos.set(ip, { n: 1, t: now });
    return false;
  }
  e.n += 1;
  return e.n > 12;
}

function vista(s: any) {
  const vencida = s.estado === 'pendiente' && new Date(s.expiresAt).getTime() < Date.now();
  return {
    marca: s.marca,
    marcaNombre: MARCA_NOMBRE[s.marca as 'agentia' | 'cwf'],
    estado: vencida ? 'vencida' : s.estado,
    referencia: s.origen?.folio || null,
    conceptos: (s.conceptos || []).map((c: any) => ({
      descripcion: c.descripcion,
      cantidad: c.cantidad,
      valorUnitario: c.valorUnitario,
    })),
    subtotal: s.subtotal,
    iva: s.iva,
    total: s.total,
    clienteHint: s.clienteHint?.nombre ? { nombre: s.clienteHint.nombre } : undefined,
    expiresAt: s.expiresAt,
    factura:
      s.estado === 'facturada'
        ? { serie: s.serie, folio: s.folioFactura, uuid: s.uuid, receptorNombre: s.receptorNombre }
        : undefined,
  };
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  try {
    const col = await solicitudesCol();
    const s = await col.findOne({ token });
    if (!s || s.estado === 'cancelada') {
      return NextResponse.json({ error: 'Este link no existe o fue cancelado.' }, { status: 404 });
    }
    return NextResponse.json(vista(s));
  } catch {
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'x';
  if (limitado(ip)) {
    return NextResponse.json({ error: 'Demasiados intentos. Intenta más tarde.' }, { status: 429 });
  }

  let b: any;
  try {
    b = await req.json();
  } catch {
    return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
  }

  const rfc = String(b.rfc || '').toUpperCase().replace(/\s/g, '');
  const nombre = String(b.nombre || '').trim().toUpperCase().replace(/\s+/g, ' ');
  const codigoPostal = String(b.codigoPostal || '').trim();
  const regimenFiscal = String(b.regimenFiscal || '').trim();
  const usoCFDI = String(b.usoCFDI || '').trim().toUpperCase();
  const email = String(b.email || '').trim().toLowerCase();
  const whatsapp = String(b.whatsapp || '').replace(/\D/g, '').slice(-10);

  if (!RFC_RE.test(rfc)) return NextResponse.json({ error: 'El RFC no tiene un formato válido.' }, { status: 400 });
  if (nombre.length < 3 || nombre.length > 200) return NextResponse.json({ error: 'Escribe tu nombre o razón social tal como aparece en tu constancia.' }, { status: 400 });
  if (!/^\d{5}$/.test(codigoPostal)) return NextResponse.json({ error: 'El código postal fiscal debe tener 5 dígitos.' }, { status: 400 });
  if (!REGIMENES.has(regimenFiscal)) return NextResponse.json({ error: 'Selecciona tu régimen fiscal.' }, { status: 400 });
  if (!USOS.has(usoCFDI)) return NextResponse.json({ error: 'Selecciona el uso del CFDI.' }, { status: 400 });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: 'El correo no es válido.' }, { status: 400 });

  const col = await solicitudesCol();

  // Candado atómico: solo una petición puede pasar de pendiente → procesando
  const s = await col.findOneAndUpdate(
    { token, estado: 'pendiente', expiresAt: { $gt: new Date() } },
    { $set: { estado: 'procesando', updatedAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!s) {
    const actual = await col.findOne({ token });
    if (!actual || actual.estado === 'cancelada') return NextResponse.json({ error: 'Este link no existe o fue cancelado.' }, { status: 404 });
    if (actual.estado === 'facturada') return NextResponse.json({ error: 'Esta venta ya fue facturada.', ...vista(actual) }, { status: 409 });
    if (actual.estado === 'procesando') return NextResponse.json({ error: 'Tu factura se está generando. Espera unos segundos y recarga.' }, { status: 409 });
    return NextResponse.json({ error: 'Este link venció. Pídele uno nuevo a tu proveedor.' }, { status: 410 });
  }

  const liberar = () => col.updateOne({ token, estado: 'procesando' }, { $set: { estado: 'pendiente', updatedAt: new Date() } });

  try {
    // Si es de una cotización CWF, verificar que siga confirmada y sin facturar
    const db = await getMongoDb();
    if (s.origen.tipo === 'cotizacion_cwf' && s.origen.folio) {
      const cot = await db.collection('cwf_cotizaciones').findOne({ folio: s.origen.folio });
      if (!cot || cot.estado !== 'confirmada' || cot.facturaUuid) {
        await col.updateOne({ token }, { $set: { estado: 'cancelada', updatedAt: new Date() } });
        return NextResponse.json({ error: 'Esta venta ya no está disponible para facturar. Contacta a tu proveedor.' }, { status: 409 });
      }
    }

    const r = await emitirYGuardar(
      {
        marca: s.marca,
        receptor: { rfc, nombre, regimenFiscal, codigoPostal, usoCFDI },
        conceptos: s.conceptos,
        formaPago: s.formaPago,
        metodoPago: s.metodoPago,
        observaciones: s.origen.folio ? `Ref. ${s.origen.folio}` : undefined,
      },
      'autofactura',
      { solicitudToken: token },
    );

    await col.updateOne(
      { token },
      {
        $set: {
          estado: 'facturada',
          uuid: r.uuid,
          serie: r.serie,
          folioFactura: r.folio,
          facturadaAt: new Date(),
          receptorRFC: rfc,
          receptorNombre: nombre,
          updatedAt: new Date(),
        },
      },
    );
    if (s.origen.tipo === 'cotizacion_cwf' && s.origen.folio) {
      await db.collection('cwf_cotizaciones').updateOne(
        { folio: s.origen.folio },
        { $set: { facturaUuid: r.uuid, facturaFolio: `${r.serie}-${r.folio}`, facturadaAt: new Date() } },
      ).catch(() => {});
    }

    // Entrega best-effort (la descarga en pantalla es el camino principal)
    const envio: { email?: string; whatsapp?: string } = {};
    const tareas: Promise<void>[] = [];
    if (email && r.xml) {
      tareas.push(
        enviarPorCorreo({ marca: s.marca, to: email, xml: r.xml, serie: r.serie, folio: r.folio, uuid: r.uuid, total: r.total }).then((x) => {
          if (x.ok) envio.email = email;
        }),
      );
    }
    if (whatsapp.length === 10) {
      tareas.push(
        enviarPorWhatsApp({ marca: s.marca, whatsapp, token, serie: r.serie, folio: r.folio, total: r.total }).then((x) => {
          if (x.ok) envio.whatsapp = whatsapp;
        }),
      );
    }
    await Promise.allSettled(tareas);
    if (envio.email || envio.whatsapp) await col.updateOne({ token }, { $set: { envio } });

    return NextResponse.json({
      success: true,
      factura: { serie: r.serie, folio: r.folio, uuid: r.uuid, total: r.total },
      enviado: envio,
    });
  } catch (err) {
    await liberar().catch(() => {});
    if (err instanceof EmitirError) {
      return NextResponse.json(
        { error: `No se pudo timbrar: ${err.message}. Revisa que tus datos coincidan con tu constancia de situación fiscal.` },
        { status: 422 },
      );
    }
    console.error('[facturar POST]', err);
    return NextResponse.json({ error: 'No se pudo generar la factura. Intenta de nuevo en un momento.' }, { status: 500 });
  }
}
