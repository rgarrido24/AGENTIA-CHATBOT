/**
 * Acompañamiento de negocios (prueba y pago): mensajes por WhatsApp según cómo usan la tarjeta, para que no la dejen.
 * Corre en el barrido diario. Máximo un mensaje por negocio al día; cada aviso se marca en `acompana.*`.
 */
import { getMongoDb } from '@/lib/mongodb';
import { bridgeSendMessage } from '@/lib/baileys-bridge-client';
import { notifyOwner } from '@/lib/loyalty-security';
import { publicBase } from '@/lib/lealtad-provision';
import { vigenciaVencida } from '@/lib/lealtad-suscripcion';

const DIA = 24 * 3600 * 1000;

export type StatsNegocio = {
  total: number;
  nuevos: number; // registrados en los últimos 7 días
  visitas: number; // ventas/canjes en los últimos 7 días
  ultimaVisita: Date | null; // última venta/canje (sin contar el bono de bienvenida)
  dormidos: number; // clientes con más de 21 días sin venir
};

const aFecha = (campo: string) => ({ $convert: { input: campo, to: 'date', onError: null, onNull: null } });

/** Números de la tarjeta de un negocio (fechas guardadas como texto o como Date). */
export async function statsNegocio(t: Record<string, any>, now = new Date()): Promise<StatsNegocio> {
  const db = await getMongoDb();
  const coll = db.collection(String(t.collection || `${t.key}_clientes`));
  const hace7 = new Date(now.getTime() - 7 * DIA);
  const hace21 = new Date(now.getTime() - 21 * DIA);
  const [r] = (await coll
    .aggregate([
      {
        $facet: {
          total: [{ $count: 'n' }],
          nuevos: [{ $match: { $expr: { $gte: [aFecha('$created_at'), hace7] } } }, { $count: 'n' }],
          visitas: [
            { $unwind: '$historial' },
            { $match: { 'historial.tipo': { $ne: 'bienvenida' } } },
            { $project: { f: aFecha('$historial.fecha') } },
            { $match: { f: { $ne: null } } },
            { $group: { _id: null, ult: { $max: '$f' }, semana: { $sum: { $cond: [{ $gte: ['$f', hace7] }, 1, 0] } } } },
          ],
          dormidos: [
            { $project: { u: aFecha('$ultimaVisita') } },
            { $match: { u: { $ne: null, $lt: hace21 } } },
            { $count: 'n' },
          ],
        },
      },
    ])
    .toArray()) as Array<Record<string, any[]>>;
  const n = (k: string) => Number(r?.[k]?.[0]?.n ?? 0);
  const v = r?.visitas?.[0];
  return { total: n('total'), nuevos: n('nuevos'), visitas: Number(v?.semana ?? 0), ultimaVisita: v?.ult ?? null, dormidos: n('dormidos') };
}

function wa(raw: unknown): string {
  const d = String(raw ?? '').replace(/\D/g, '');
  return d.length === 10 ? `52${d}` : d;
}

async function mandar(t: Record<string, any>, texto: string): Promise<boolean> {
  try {
    await bridgeSendMessage(process.env.AGENTIA_ALERTS_SENDER_CLIENT_ID || 'agentia-ventas', wa(t.whatsapp), texto);
    return true;
  } catch (e) {
    console.error('[lealtad-acompana] WhatsApp falló', t.key, e);
    return false;
  }
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Barrido diario. Seguro de correr varias veces: cada aviso tiene su marca. */
export async function acompanarNegocios(now = new Date()): Promise<Record<string, number>> {
  const db = await getMongoDb();
  const tenants = db.collection('loyalty_tenants');
  const lista = (await tenants
    .find({ isDemo: { $ne: true }, desactivadoTotal: { $ne: true }, panelActivo: { $ne: false }, whatsapp: { $exists: true, $ne: '' } })
    .toArray()) as Array<Record<string, any>>;
  const res = { revisados: 0, cartel: 0, bio: 0, sinRegistros: 0, caja: 0, semanal: 0, inactivos: 0 };

  for (const t of lista) {
    if (vigenciaVencida(t)) continue;
    res.revisados++;
    const flags = (t.acompana ?? {}) as Record<string, Date>;
    const marcar = (k: string) => tenants.updateOne({ key: t.key }, { $set: { [`acompana.${k}`]: now } });
    const base = publicBase();
    const cartel = `${base}/api/loyalty/${t.key}/cartel`;
    const caja = `${base}/n/${t.key}/caja`;
    const dias = t.createdAt ? (now.getTime() - new Date(t.createdAt).getTime()) / DIA : 999;
    const sellos = t.recompensa?.modelo === 'sellos';

    let st: StatsNegocio;
    try {
      st = await statsNegocio(t, now);
    } catch (e) {
      console.error('[lealtad-acompana] stats', t.key, e);
      continue;
    }

    // Día 1: el cartel (si nadie se ha registrado) o el link para la bio (si ya hay clientes).
    if (dias >= 1 && dias < 7 && !flags.dia1) {
      if (st.total === 0) {
        await mandar(t, `Hola ${t.nombre} 👋 ¿Ya pegaste tu cartel junto a la caja?\nEs lo que hace que tus clientes se registren solos: lo ven justo cuando pagan.\nImprímelo aquí: ${cartel}`);
        res.cartel++;
      } else {
        await mandar(
          t,
          `¡Ya tienes ${plural(st.total, 'cliente', 'clientes')} con tu tarjeta! 🎉\nSiguiente paso: pon este link en la bio de tu Instagram, Facebook o TikTok para que se registren desde ahí:\n${base}/l/${t.key}`,
        );
        res.bio++;
      }
      await marcar('dia1');
      continue;
    }

    // Día 3: nadie registrado → le ofrecemos ayuda (y te aviso). Registrados pero sin ventas en caja → cómo sumar.
    if (dias >= 3 && dias < 10 && !flags.dia3) {
      if (st.total === 0) {
        await mandar(t, `Hola ${t.nombre}, vi que todavía no se registra nadie en tu tarjeta.\n¿Te ayudo a dejarla lista? Responde este mensaje y en 5 minutos lo vemos juntos 🙌`);
        await notifyOwner(`🆘 ${t.nombre} lleva 3 días sin clientes registrados en su tarjeta. WhatsApp: ${wa(t.whatsapp)}`);
        res.sinRegistros++;
      } else if (!st.ultimaVisita) {
        await mandar(
          t,
          `Ya tienes ${plural(st.total, 'cliente registrado', 'clientes registrados')} 🙌 El truco para que regresen:\n` +
            `cada vez que te paguen, abre tu Caja, escanea su tarjeta y se ${sellos ? 'suma su sello' : 'suman sus puntos'} solo.\n${caja}`,
        );
        res.caja++;
      }
      await marcar('dia3');
      continue;
    }

    // Cada 7 días: su resumen (lo que la tarjeta le dio) o, si dejó de usarla, una mano.
    const ultSemanal = flags.semanal ? new Date(flags.semanal).getTime() : 0;
    if (dias >= 7 && now.getTime() - ultSemanal >= 7 * DIA - 3600 * 1000 && st.total > 0) {
      if (st.visitas > 0 || st.nuevos > 0) {
        await mandar(
          t,
          `📊 Tu semana con tu tarjeta de lealtad:\n` +
            `• ${plural(st.nuevos, 'cliente nuevo', 'clientes nuevos')}\n` +
            `• ${plural(st.visitas, 'visita registrada', 'visitas registradas')}\n` +
            `• ${plural(st.total, 'cliente', 'clientes')} en total` +
            (st.dormidos > 0
              ? `\n\n${plural(st.dormidos, 'cliente lleva', 'clientes llevan')} más de 3 semanas sin venir. Escríbele${st.dormidos === 1 ? '' : 's'} desde aquí para que regresen:\n${base}/n/${t.key}/clientes`
              : ''),
        );
        res.semanal++;
      } else {
        await mandar(
          t,
          `Hola ${t.nombre}, esta semana no se registraron visitas en tu tarjeta.\n` +
            `Tus ${plural(st.total, 'cliente la tiene', 'clientes la tienen')} en su celular 📲: si les ${sellos ? 'pones su sello' : 'registras su compra'} al pagar, regresan.\n` +
            `Si algo se te complicó, responde este mensaje y te ayudo.`,
        );
        await notifyOwner(`😴 ${t.nombre} lleva una semana sin registrar visitas (${st.total} clientes). WhatsApp: ${wa(t.whatsapp)}`);
        res.inactivos++;
      }
      await marcar('semanal');
    }
  }
  return res;
}
