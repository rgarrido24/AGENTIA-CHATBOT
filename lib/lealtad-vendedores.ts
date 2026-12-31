/**
 * Programa de vendedores de Agentia Lealtad. Solo servidor.
 *
 * - Cada vendedor tiene un código y su link personal: agentia.software/v/<codigo>. Ese link deja una cookie
 *   (90 días) y manda a /lealtad. Cuando el negocio arranca su prueba o paga, la solicitud guarda al vendedor y al
 *   activarse pasa al negocio (`loyalty_tenants.vendedor`). La atribución es del primer vendedor y no cambia sola.
 * - Comisiones (`lealtad_comisiones`), una por pago confirmado del negocio, solo los dos primeros:
 *     normal: 1er pago $399, 2º pago $199.50
 *     promo (el 1er pago fue con la promo del primer mes): 1er pago $199, 2º pago $399
 *     anual: el 1er pago anual paga las dos de golpe ($598.50) y ya no hay 2º.
 *   Se crean en estado 'pendiente' y se marcan 'pagada' desde /admin/vendedores.
 */
import { randomBytes } from 'crypto';
import { getMongoDb } from '@/lib/mongodb';
import { notifyOwner } from '@/lib/loyalty-security';
import { bridgeSendMessage } from '@/lib/baileys-bridge-client';

export const VENDEDORES = 'lealtad_vendedores';
export const COMISIONES = 'lealtad_comisiones';
export const COOKIE_VENDEDOR = 'agv';
export const COOKIE_DIAS = 90;

export const COMISION = {
  normal: [399, 199.5],
  promo: [199, 399],
  anual: 598.5,
} as const;
export type Esquema = 'normal' | 'promo' | 'anual';

export type Vendedor = {
  codigo: string;
  nombre: string;
  whatsapp: string;
  ciudad?: string;
  clabe?: string;
  token: string; // para su panel: /vendedor/<token>
  activo: boolean;
  createdAt: Date;
};

export function publicBaseVend(): string {
  return (process.env.PUBLIC_BASE_URL || 'https://agentia.software').replace(/\/$/, '');
}
export const linkVendedor = (codigo: string) => `${publicBaseVend()}/v/${codigo}`;
export const panelVendedor = (token: string) => `${publicBaseVend()}/vendedor/${token}`;

export function limpiarCodigo(s: unknown): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 20);
}

const wa10 = (s: unknown) => String(s ?? '').replace(/\D/g, '').slice(-10);
const waIntl = (s: unknown) => {
  const d = String(s ?? '').replace(/\D/g, '');
  return d.length === 10 ? `52${d}` : d;
};

async function codigoLibre(nombre: string): Promise<string> {
  const db = await getMongoDb();
  const base = limpiarCodigo(nombre.split(/\s+/).slice(0, 2).join('')) || 'vendedor';
  for (let i = 0; i < 50; i++) {
    const cand = i === 0 ? base : `${base}${i + 1}`;
    if (!(await db.collection(VENDEDORES).findOne({ codigo: cand }))) return cand;
  }
  return `${base}${Date.now().toString(36)}`;
}

/** Alta de un vendedor (desde /vendedores o el admin). Un WhatsApp = un vendedor: si ya existe, lo regresa. */
export async function crearVendedor(input: { nombre: string; whatsapp: string; ciudad?: string; codigo?: string }): Promise<{ vendedor: Vendedor; nuevo: boolean }> {
  const db = await getMongoDb();
  const col = db.collection<Vendedor>(VENDEDORES);
  const nombre = String(input.nombre).trim().slice(0, 80);
  const w = wa10(input.whatsapp);
  const ya = await col.findOne({ whatsapp: { $regex: `${w}$` } });
  if (ya) return { vendedor: ya, nuevo: false };

  let codigo = limpiarCodigo(input.codigo);
  if (!codigo || (await col.findOne({ codigo }))) codigo = await codigoLibre(nombre);
  const vendedor: Vendedor = {
    codigo,
    nombre,
    whatsapp: waIntl(input.whatsapp),
    ciudad: String(input.ciudad ?? '').trim().slice(0, 60) || undefined,
    token: randomBytes(16).toString('hex'),
    activo: true,
    createdAt: new Date(),
  };
  await col.insertOne(vendedor);
  return { vendedor, nuevo: true };
}

/** El mensaje de bienvenida por WhatsApp, con su link, su panel y la guía. */
export function mensajeBienvenida(v: Pick<Vendedor, 'nombre' | 'codigo' | 'token'>): string {
  const n = v.nombre.split(/\s+/)[0] || '';
  return [
    `¡Bienvenido${n ? `, ${n}` : ''} al equipo de vendedores de Agentia Lealtad! 💚`,
    '',
    `🔗 Tu link personal (compártelo con los negocios): ${linkVendedor(v.codigo)}`,
    `📊 Tu panel (tus negocios y tus comisiones): ${panelVendedor(v.token)}`,
    `📘 Tu guía de venta: ${publicBaseVend()}/vendedores/guia`,
    '',
    'Así ganas: $399 cuando tu negocio paga su primer mes y $199.50 cuando renueva el segundo ($598.50 por negocio).',
    'En promociones va al revés: primero $199 y luego $399.',
    'El negocio entra por tu link, prueba 15 días gratis y, cuando paga, la comisión aparece en tu panel.',
    '',
    'Cualquier duda, responde este mensaje.',
  ].join('\n');
}

export async function enviarBienvenida(v: Vendedor): Promise<boolean> {
  try {
    await bridgeSendMessage(process.env.AGENTIA_ALERTS_SENDER_CLIENT_ID || 'agentia-ventas', v.whatsapp, mensajeBienvenida(v));
    return true;
  } catch (e) {
    console.error('[vendedores] WhatsApp de bienvenida falló', e);
    return false;
  }
}

// ─── Atribución ──────────────────────────────────────────────────────────────

export function leerCookie(req: Request, nombre: string): string {
  const raw = req.headers.get('cookie') || '';
  for (const parte of raw.split(';')) {
    const [k, ...v] = parte.trim().split('=');
    if (k === nombre) return decodeURIComponent(v.join('='));
  }
  return '';
}

/** El vendedor que trajo esta solicitud (cookie del link o `vendedor` en el cuerpo), si existe y está activo. */
export async function vendedorDeRequest(req: Request, body?: Record<string, unknown>): Promise<string | null> {
  const codigo = limpiarCodigo(body?.vendedor) || limpiarCodigo(leerCookie(req, COOKIE_VENDEDOR));
  if (!codigo) return null;
  const db = await getMongoDb();
  const v = await db.collection(VENDEDORES).findOne({ codigo, activo: { $ne: false } });
  return v ? codigo : null;
}

// ─── Comisiones ──────────────────────────────────────────────────────────────

/**
 * Registra la comisión de un pago ya confirmado (alta pagada o renovación). Idempotente por solicitud.
 * Nunca lanza: un fallo aquí no puede romper la activación del negocio.
 */
export async function registrarComision(sol: Record<string, any>, tenantKey: string): Promise<void> {
  try {
    if (!sol || sol.trial) return;
    const db = await getMongoDb();
    const t = (await db.collection('loyalty_tenants').findOne({ key: tenantKey })) as Record<string, any> | null;
    const codigo = String(t?.vendedor || sol.vendedor || '');
    if (!codigo) return;
    const vend = (await db.collection(VENDEDORES).findOne({ codigo })) as Vendedor | null;
    if (!vend) return;

    const col = db.collection(COMISIONES);
    if (await col.findOne({ solicitudRef: sol.ref })) return;
    const previas = await col.find({ tenantKey }).sort({ numeroPago: 1 }).toArray();
    if (previas.some((c) => c.esquema === 'anual') || previas.length >= 2) return;

    const numeroPago = previas.length + 1;
    let esquema: Esquema;
    let monto: number;
    if (numeroPago === 1) {
      esquema = sol.periodo === 'anual' ? 'anual' : sol.promoMes ? 'promo' : 'normal';
      monto = esquema === 'anual' ? COMISION.anual : COMISION[esquema][0];
    } else {
      esquema = previas[0].esquema === 'promo' ? 'promo' : 'normal';
      monto = COMISION[esquema][1];
    }

    await col.insertOne({
      vendedor: codigo,
      tenantKey,
      negocio: String(t?.nombre || sol.negocio || tenantKey),
      solicitudRef: sol.ref,
      numeroPago,
      esquema,
      monto,
      pagoNegocio: Number(sol.total) || 0,
      estado: 'pendiente',
      createdAt: new Date(),
    });
    await notifyOwner(
      `💸 Comisión de vendedor: ${vend.nombre} (${codigo}) gana $${monto} por ${t?.nombre || sol.negocio} (pago ${numeroPago}${esquema !== 'normal' ? `, ${esquema}` : ''}). Págala en ${publicBaseVend()}/admin/vendedores`,
    );
    try {
      await bridgeSendMessage(
        process.env.AGENTIA_ALERTS_SENDER_CLIENT_ID || 'agentia-ventas',
        vend.whatsapp,
        `🎉 ¡${t?.nombre || sol.negocio} pagó! Ganaste $${monto} (pago ${numeroPago}). Míralo en tu panel: ${panelVendedor(vend.token)}`,
      );
    } catch (e) {
      console.error('[vendedores] aviso al vendedor falló', e);
    }
  } catch (e) {
    console.error('[vendedores] registrarComision falló', e);
    await notifyOwner(`⚠️ No se pudo registrar la comisión de la solicitud ${sol?.ref}: ${String(e).slice(0, 160)}`).catch(() => {});
  }
}
