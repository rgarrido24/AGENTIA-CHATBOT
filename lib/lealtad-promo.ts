/**
 * Promo Navidad (anual $1,990, primeros 50). Solo servidor.
 * El cupo se cuenta en Mongo desde el inicio de la promo: pagadas/activadas + reservas pendientes de las últimas 48 h.
 * Las compras de promociones anteriores (Buen Fin) no cuentan: 50 lugares nuevos.
 * Configurable: LEALTAD_PROMO_CUPO (default 50), LEALTAD_PROMO_INICIO (ISO, default 1-dic-2026 00:00 CDMX),
 * LEALTAD_PROMO_FIN (ISO, default 6-ene-2027 23:59:59 CDMX), LEALTAD_PROMO_ACTIVA=0 la apaga.
 */
import { getMongoDb } from '@/lib/mongodb';
import { PRECIO_PROMO_ANUAL, PRECIO_PROMO_MES, type Periodo, type PromoTipo } from '@/lib/lealtad-pricing';
import { SOLICITUDES } from '@/lib/lealtad-provision';

const RESERVA_MS = 48 * 3600 * 1000;

export function cupoPromo(): number {
  const n = Number(process.env.LEALTAD_PROMO_CUPO);
  return n > 0 ? Math.floor(n) : 50;
}
const INICIO_PROMO = '2026-12-01T00:00:00-06:00';
const FIN_PROMO = '2027-01-06T23:59:59-06:00';
export function inicioPromo(): Date {
  const d = new Date(process.env.LEALTAD_PROMO_INICIO || INICIO_PROMO);
  return Number.isNaN(d.getTime()) ? new Date(INICIO_PROMO) : d;
}
export function finPromo(): Date {
  const d = new Date(process.env.LEALTAD_PROMO_FIN || FIN_PROMO);
  return Number.isNaN(d.getTime()) ? new Date(FIN_PROMO) : d;
}

export type EstadoPromo = { activa: boolean; restantes: number; cupo: number; precio: number; fin: string };

export async function estadoPromo(): Promise<EstadoPromo> {
  const cupo = cupoPromo();
  const fin = finPromo();
  const base = { cupo, precio: PRECIO_PROMO_ANUAL, fin: fin.toISOString() };
  const inicio = inicioPromo();
  if (process.env.LEALTAD_PROMO_ACTIVA === '0' || Date.now() > fin.getTime() || Date.now() < inicio.getTime()) {
    return { ...base, activa: false, restantes: 0 };
  }
  const col = (await getMongoDb()).collection(SOLICITUDES);
  const desde = new Date(Math.max(Date.now() - RESERVA_MS, inicio.getTime()));
  const usados = await col.countDocuments({
    promo: true,
    $or: [
      { estado: { $in: ['pagado', 'activando', 'activada', 'aplicando', 'error_activacion', 'monto_no_coincide'] }, createdAt: { $gte: inicio } },
      { estado: { $in: ['pendiente_pago', 'pendiente_spei'] }, createdAt: { $gt: desde } },
    ],
  });
  const restantes = Math.max(0, cupo - usados);
  return { ...base, activa: restantes > 0, restantes };
}

/**
 * Bloque para el bot de ventas: la promo vigente, leída del servidor (fechas, precios y lugares reales).
 * Si no hay promo activa, devuelve '' y el bot no menciona ninguna.
 */
export async function textoPromoParaBot(): Promise<string> {
  let anual: EstadoPromo | null = null;
  try { anual = await estadoPromo(); } catch { anual = null; }
  const mes = estadoPromoMes();
  if (!(anual && anual.activa) && !mes.activa) return '';
  const fmt = (iso: string) => new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', timeZone: 'America/Mexico_City' });
  const fin = fmt((anual && anual.activa ? anual.fin : mes.fin));
  const lineas = [
    `## PROMO NAVIDAD VIGENTE (dato real del servidor; termina el ${fin})`,
  ];
  if (mes.activa) lineas.push(`- Primer mes a $${PRECIO_PROMO_MES} MXN (antes $399). Después $399/mes, sin permanencia. Una vez por negocio.`);
  if (anual && anual.activa) lineas.push(`- Plan anual a $1,990 MXN el primer año (antes $3,990), equivale a ~$166/mes. Solo ${anual.cupo} lugares y QUEDAN ${anual.restantes}. Una vez por negocio. El lugar se asegura al pagar.`);
  lineas.push(
    `- Antes de pagar puede usar 15 días de prueba gratis, sin tarjeta (la prueba no aparta el precio ni el lugar).`,
    `- Precios con IVA incluido y factura. Por SPEI u OXXO es el precio publicado; con tarjeta vía Mercado Pago se suma 5%.`,
    `- Para contratar o probar: https://agentia.software/lealtad#buenmes`,
    `CÓMO USARLA: menciona la promo navideña de forma natural en tu primera respuesta a quien pregunte por la tarjeta, por LEALTAD, por precio o por una demo. ` +
      `Puedes decir cuántos lugares quedan (es el número real de arriba) y la fecha de cierre para dar urgencia, sin presionar ni inventar. ` +
      `Nunca prometas descuentos, fechas ni lugares distintos a estos. Cierra pidiendo su giro y su WhatsApp, o mandando el link.`,
  );
  return lineas.join('\n');
}

/** ¿Este negocio existente puede usar la promo anual al renovar? Solo con cupo y una vez por negocio (de por vida). */
export async function promoParaNegocio(tenantKey: string): Promise<boolean> {
  const ya = await (await getMongoDb())
    .collection(SOLICITUDES)
    .countDocuments({ tenantKey, promo: true, estado: { $in: ['pagado', 'activando', 'activada', 'aplicando'] } });
  if (ya > 0) return false;
  return (await estadoPromo()).activa;
}

/**
 * Primer mes a $199 (Promo Navidad). Solo por fechas, sin cupo.
 * LEALTAD_PROMO_MES_INICIO / LEALTAD_PROMO_MES_FIN (ISO). Default: 1-dic-2026 00:00 a 6-ene-2027 23:59:59 CDMX.
 * LEALTAD_PROMO_MES_ACTIVA=0 la apaga.
 */
function fecha(raw: string | undefined, def: string): Date {
  const d = new Date(raw || def);
  return Number.isNaN(d.getTime()) ? new Date(def) : d;
}
export type EstadoPromoMes = { activa: boolean; precio: number; inicio: string; fin: string };

export function estadoPromoMes(): EstadoPromoMes {
  const inicio = fecha(process.env.LEALTAD_PROMO_MES_INICIO, INICIO_PROMO);
  const fin = fecha(process.env.LEALTAD_PROMO_MES_FIN, FIN_PROMO);
  const ahora = Date.now();
  const activa = process.env.LEALTAD_PROMO_MES_ACTIVA !== '0' && ahora >= inicio.getTime() && ahora <= fin.getTime();
  return { activa, precio: PRECIO_PROMO_MES, inicio: inicio.toISOString(), fin: fin.toISOString() };
}

const PAGADOS = ['pagado', 'activando', 'activada', 'aplicando'];

/** Una vez por WhatsApp (altas) o por negocio (renovaciones). */
async function yaUsoPromoMes(filtro: Record<string, unknown>): Promise<boolean> {
  const n = await (await getMongoDb()).collection(SOLICITUDES).countDocuments({ ...filtro, promoMes: true, estado: { $in: PAGADOS } });
  return n > 0;
}

/** Qué oferta aplica a un alta nueva (checkout). */
export async function promoTipoAlta(periodo: Periodo, whatsapp: string): Promise<PromoTipo> {
  if (periodo === 'anual') return (await estadoPromo()).activa ? 'anual' : null;
  if (!estadoPromoMes().activa) return null;
  return (await yaUsoPromoMes({ whatsapp })) ? null : 'mes';
}

/** Qué oferta aplica a un negocio existente (renovación / paso de prueba a pago). */
export async function promoTipoNegocio(periodo: Periodo, tenantKey: string): Promise<PromoTipo> {
  if (periodo === 'anual') return (await promoParaNegocio(tenantKey)) ? 'anual' : null;
  if (!estadoPromoMes().activa) return null;
  return (await yaUsoPromoMes({ tenantKey })) ? null : 'mes';
}
