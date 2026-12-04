/**
 * Seguimiento automático del panel de RGO / izzi (WhatsApp por el bridge Baileys).
 *
 * Si el bot o un asesor fue lo último que se escribió y el contacto no contesta en 12 h, se le escribe UNA vez
 * por cada silencio (si vuelve a escribir y vuelve a callar, otra). El mensaje depende del tipo de conversación
 * (venta o reclutamiento). No toca chats en modo manual, ni etapas cerradas (cerrado, no interesado, contratado,
 * descartado), ni contactos que llevan más de 72 h sin escribir.
 *
 * Corre solo cada 10 min como mucho cuando el bridge pide mensajes salientes (/api/chat/outbound), y también en
 * /api/cron/izzi-seguimiento. IZZI_SEGUIMIENTO=off lo apaga.
 */
import { getMongoDb } from './mongodb';
import { normalizePanelConversation, type RawConversation } from './panel-conversations';
import { appendIzziMessages } from './izzi-conversations';
import { sendIzziWhatsAppText } from './izzi-whatsapp';
import { isIzziClient, normalizeIzziTipo, type IzziConversationTipo } from './izzi-panel';

const H = 3_600_000;
export const IZZI_SEGUIMIENTO_MS = 12 * H;
const MAX_SILENCIO_MS = 72 * H;
const MAX_POR_CORRIDA = 40;
const TERMINALES = new Set(['cerrado', 'no_interesado', 'contratado', 'descartado']);

type SeguimientoDoc = { paraUserAt?: Date; enviadoAt?: Date; total?: number; error?: string };
type RawConv = RawConversation & { seguimiento?: SeguimientoDoc; tipo?: unknown; etapa?: unknown };

export type IzziSeguimientoResultado = {
  revisadas: number;
  enviados: number;
  errores: Array<{ id: string; clientId: string; error: string }>;
  detalle: Array<{ id: string; clientId: string; tipo: IzziConversationTipo }>;
  simulado: boolean;
};

function primerNombre(nombre?: string): string {
  const n = (nombre || '').trim();
  if (!n || /^\+?\d[\d\s-]*$/.test(n)) return '';
  return n.split(/\s+/)[0];
}

export function mensajeIzziSeguimiento(tipo: IzziConversationTipo, nombre?: string): string {
  const n = primerNombre(nombre);
  const hola = n ? `Hola ${n} 👋` : 'Hola 👋';
  if (tipo === 'reclutamiento') {
    return `${hola} ¿Sigues interesado en la vacante de ventas? Es sin inversión, con capacitación gratis y pago 24 horas después de la instalación. Si quieres, te digo cómo empezar.`;
  }
  return `${hola} ¿Pudiste revisar la información? Si me compartes tu código postal, reviso la cobertura en tu domicilio.`;
}

type Info = { esperando: boolean; horasSinRespuesta: number; seguimientoEnviado: boolean };

/** Para el panel: si el contacto nos debe respuesta, desde hace cuánto, y si ya se le mandó el seguimiento. */
export function infoIzziSeguimiento(
  messages: Array<{ role: string; at: Date }>,
  seguimiento?: SeguimientoDoc | null,
  now = Date.now(),
): Info {
  const last = messages[messages.length - 1];
  if (!last || last.role === 'user') return { esperando: false, horasSinRespuesta: 0, seguimientoEnviado: false };
  let userAt = 0;
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === 'user') { userAt = new Date(messages[i].at).getTime(); break; }
  const para = seguimiento?.paraUserAt ? new Date(seguimiento.paraUserAt).getTime() : 0;
  return {
    esperando: true,
    horasSinRespuesta: Math.round(((now - new Date(last.at).getTime()) / H) * 10) / 10,
    seguimientoEnviado: Boolean(userAt && para === userAt),
  };
}

/** Qué le toca a una conversación ahora: null si nada. */
export function queTocaIzzi(raw: RawConv, clientId: string, now = Date.now()): { paraUserAt: Date; tipo: IzziConversationTipo } | null {
  const conv = normalizePanelConversation(raw, clientId);
  if (conv.botPaused || !conv.senderId) return null;
  const etapa = typeof raw.etapa === 'string' ? raw.etapa : '';
  if (TERMINALES.has(etapa)) return null;
  const msgs = conv.messages;
  const last = msgs[msgs.length - 1];
  if (!last || last.role === 'user') return null; // le toca contestar al bot/asesor, no es seguimiento
  if (now - new Date(last.at).getTime() < IZZI_SEGUIMIENTO_MS) return null;
  let userAt = 0;
  for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].role === 'user') { userAt = new Date(msgs[i].at).getTime(); break; }
  if (!userAt || now - userAt > MAX_SILENCIO_MS) return null;
  if (raw.seguimiento?.paraUserAt && new Date(raw.seguimiento.paraUserAt).getTime() === userAt) return null;
  return { paraUserAt: new Date(userAt), tipo: normalizeIzziTipo(raw.tipo) };
}

export async function procesarIzziSeguimiento(opts: { simular?: boolean; now?: Date } = {}): Promise<IzziSeguimientoResultado> {
  const now = opts.now ?? new Date();
  const db = await getMongoDb();
  const coll = db.collection<RawConv>('conversations');
  const extra = String(process.env.IZZI_CLIENT_IDS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const docs = await coll
    .find({
      $or: [{ clientId: { $regex: '^izzi(-|$)' } }, ...(extra.length ? [{ clientId: { $in: extra } }] : [])],
      lastMessageAt: { $gte: new Date(now.getTime() - MAX_SILENCIO_MS), $lte: new Date(now.getTime() - IZZI_SEGUIMIENTO_MS) },
      botPaused: { $ne: true },
    } as any)
    .sort({ lastMessageAt: 1 })
    .limit(400)
    .toArray();

  const res: IzziSeguimientoResultado = { revisadas: docs.length, enviados: 0, errores: [], detalle: [], simulado: !!opts.simular };

  for (const raw of docs) {
    if (res.enviados >= MAX_POR_CORRIDA) break;
    const clientId = String(raw.clientId || '').toLowerCase();
    if (!isIzziClient(clientId)) continue;
    const toca = queTocaIzzi(raw, clientId, now.getTime());
    if (!toca) continue;
    const conv = normalizePanelConversation(raw, clientId);
    const id = String(raw._id ?? conv.conversationId);
    res.detalle.push({ id, clientId, tipo: toca.tipo });
    if (opts.simular) continue;

    // se marca antes de enviar: si dos corridas coinciden, solo una manda
    const marca = await coll.updateOne(
      { _id: raw._id, 'seguimiento.paraUserAt': { $ne: toca.paraUserAt } } as any,
      { $set: { seguimiento: { paraUserAt: toca.paraUserAt, enviadoAt: now, total: (raw.seguimiento?.total ?? 0) + 1 } } },
    );
    if (!marca.modifiedCount) continue;

    const texto = mensajeIzziSeguimiento(toca.tipo, conv.senderName);
    try {
      const r = await sendIzziWhatsAppText(conv.senderId, texto, clientId);
      if (!r.ok) {
        res.errores.push({ id, clientId, error: r.error || 'envío fallido' });
        await coll.updateOne({ _id: raw._id } as any, { $set: { 'seguimiento.error': r.error || 'envío fallido' } });
        continue;
      }
      await appendIzziMessages(clientId, {
        senderId: conv.senderId,
        senderName: conv.senderName,
        pageId: conv.pageId,
        platform: conv.platform,
        entries: [{ role: 'assistant', content: texto, deliveryStatus: 'sent' }],
      });
      res.enviados += 1;
    } catch (e) {
      res.errores.push({ id, clientId, error: e instanceof Error ? e.message : String(e) });
    }
  }
  console.log(`[izzi-seguimiento] revisadas=${res.revisadas} enviados=${res.enviados} errores=${res.errores.length}${res.simulado ? ' (simulado)' : ''}`);
  return res;
}

/** Corre el seguimiento como mucho una vez cada 10 min, aunque se llame cada 5 s. */
export async function correrIzziSeguimientoSiToca(): Promise<void> {
  if ((process.env.IZZI_SEGUIMIENTO || '').trim().toLowerCase() === 'off') return;
  const db = await getMongoDb();
  const now = new Date();
  const locks = db.collection<{ _id: string; lastRunAt: Date }>('cron_locks');
  try {
    const r = await locks.updateOne(
      { _id: 'izzi-seguimiento', lastRunAt: { $lt: new Date(now.getTime() - 10 * 60_000) } },
      { $set: { lastRunAt: now } },
    );
    if (!r.modifiedCount) {
      const existe = await locks.findOne({ _id: 'izzi-seguimiento' });
      if (existe) return;
      await locks.insertOne({ _id: 'izzi-seguimiento', lastRunAt: now });
    }
  } catch {
    return; // otra corrida ganó el candado
  }
  await procesarIzziSeguimiento();
}
