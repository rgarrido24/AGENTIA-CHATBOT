/**
 * Seguimiento automático de las conversaciones del panel de Agentia (WhatsApp, Facebook e Instagram).
 *
 * - Rescate: el cliente escribió y nadie le contestó (o solo recibió «en breve te atienden») hace 20 min o más.
 * - Seguimiento: el cliente dejó de contestar hace 12 h; el mensaje depende de su etapa del embudo
 *   (sin link → el link; link enviado → ¿ya la probaste?; probando → ¿dudas?).
 *
 * Todo dentro de la ventana de 24 h de Meta (después de 24 h sin que el cliente escriba no se puede mandar texto
 * libre). Un solo mensaje por cada silencio del cliente: si vuelve a escribir y vuelve a callar, otro.
 * No toca conversaciones en modo manual (bot pausado), clientes ni «no me interesa».
 */
import { getMongoDb } from './mongodb';
import { getAgentiaWhatsAppPhoneNumberId, AGENTIA_PANEL_CLIENT_ID } from './agentia-panel';
import { appendPanelMessages, normalizePanelConversation, type RawConversation } from './panel-conversations';
import { sendWhatsAppCloudText } from './whatsapp-cloud';
import { resolveBusinessConfigByPageId } from '@/src/lib/business-config';
import { buildAgentiaSeguimiento, computeAgentiaEmbudo, type AgentiaEmbudo } from './agentia-cerrador';

const H = 3_600_000;
const RESCATE_MIN_MS = 20 * 60_000;
const SEGUIMIENTO_MS = 12 * H;
const VENTANA_MS = 23.5 * H;
const MAX_POR_CORRIDA = 40;

type SeguimientoDoc = { paraUserAt?: Date; enviadoAt?: Date; tipo?: string; total?: number };
type RawConv = RawConversation & { seguimiento?: SeguimientoDoc; embudoManual?: string };

export type AgentiaSeguimientoResultado = {
  revisadas: number;
  enviados: number;
  rescates: number;
  errores: Array<{ id: string; canal: string; error: string }>;
  detalle: Array<{ id: string; canal: string; tipo: string }>;
  simulado: boolean;
};

async function enviar(conv: ReturnType<typeof normalizePanelConversation>, texto: string): Promise<{ ok: boolean; error?: string; waMessageId?: string }> {
  if (conv.channel === 'whatsapp') {
    const r = await sendWhatsAppCloudText({ to: conv.senderId, bodyText: texto, phoneNumberId: getAgentiaWhatsAppPhoneNumberId() });
    return { ok: r.ok, error: r.error, waMessageId: r.messageId };
  }
  const cfg = await resolveBusinessConfigByPageId(conv.pageId);
  if (!cfg?.accessToken) return { ok: false, error: 'Página sin token de acceso' };
  const gr = await fetch(`https://graph.facebook.com/v20.0/me/messages?access_token=${encodeURIComponent(cfg.accessToken)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_type: 'RESPONSE', recipient: { id: conv.senderId }, message: { text: texto } }),
  });
  if (!gr.ok) return { ok: false, error: `Meta ${gr.status}: ${(await gr.text().catch(() => '')).slice(0, 200)}` };
  return { ok: true };
}

/** Decide qué le toca a una conversación ahora: null si nada. */
export function queToca(raw: RawConv, now = Date.now()): { tipo: 'rescate' | AgentiaEmbudo; paraUserAt: Date } | null {
  const conv = normalizePanelConversation(raw, AGENTIA_PANEL_CLIENT_ID);
  if (conv.botPaused || !conv.senderId) return null;
  const msgs = conv.messages;
  let ultimoU: (typeof msgs)[number] | undefined;
  for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].role === 'user') { ultimoU = msgs[i]; break; }
  if (!ultimoU) return null;
  const userAt = new Date(ultimoU.at).getTime();
  const edad = now - userAt;
  if (edad > VENTANA_MS) return null;
  const yaHecho = raw.seguimiento?.paraUserAt && new Date(raw.seguimiento.paraUserAt).getTime() === userAt;
  if (yaHecho) return null;

  const embudo = computeAgentiaEmbudo({ messages: msgs, embudoManual: raw.embudoManual, seguimiento: raw.seguimiento });
  if (embudo === 'cliente' || embudo === 'perdido') return null;
  if (embudo === 'sin_contestar') return edad >= RESCATE_MIN_MS ? { tipo: 'rescate', paraUserAt: new Date(userAt) } : null;
  if (edad < SEGUIMIENTO_MS) return null;
  if (embudo === 'en_seguimiento') return null;
  return { tipo: embudo, paraUserAt: new Date(userAt) };
}

export async function procesarAgentiaSeguimiento(opts: { simular?: boolean; now?: Date } = {}): Promise<AgentiaSeguimientoResultado> {
  const now = opts.now ?? new Date();
  const db = await getMongoDb();
  const coll = db.collection<RawConv>('conversations');
  const docs = await coll
    .find({ clientId: AGENTIA_PANEL_CLIENT_ID, lastMessageAt: { $gte: new Date(now.getTime() - 26 * H) }, botPaused: { $ne: true } })
    .sort({ lastMessageAt: 1 })
    .limit(400)
    .toArray();

  const res: AgentiaSeguimientoResultado = { revisadas: docs.length, enviados: 0, rescates: 0, errores: [], detalle: [], simulado: !!opts.simular };

  for (const raw of docs) {
    if (res.enviados >= MAX_POR_CORRIDA) break;
    const toca = queToca(raw, now.getTime());
    if (!toca) continue;
    const conv = normalizePanelConversation(raw, AGENTIA_PANEL_CLIENT_ID);
    const texto = buildAgentiaSeguimiento(toca.tipo, conv.senderName, now);
    const id = String(raw._id ?? conv.conversationId);
    res.detalle.push({ id, canal: conv.channel, tipo: toca.tipo });
    if (opts.simular) continue;

    // se marca antes de enviar: si dos corridas coinciden, solo una manda
    const marca = await coll.updateOne(
      { _id: raw._id, 'seguimiento.paraUserAt': { $ne: toca.paraUserAt } },
      { $set: { seguimiento: { paraUserAt: toca.paraUserAt, enviadoAt: now, tipo: toca.tipo, total: (raw.seguimiento?.total ?? 0) + 1 } } }
    );
    if (!marca.modifiedCount) continue;

    try {
      const r = await enviar(conv, texto);
      if (!r.ok) {
        res.errores.push({ id, canal: conv.channel, error: r.error || 'envío fallido' });
        await coll.updateOne({ _id: raw._id }, { $set: { 'seguimiento.error': r.error || 'envío fallido' } });
        continue;
      }
      await appendPanelMessages({
        clientId: AGENTIA_PANEL_CLIENT_ID,
        senderId: conv.senderId,
        senderName: conv.senderName,
        pageId: conv.pageId,
        platform: conv.platform,
        channel: conv.channel,
        entries: [{ role: 'assistant', content: texto, deliveryStatus: 'sent', ...(r.waMessageId ? { waMessageId: r.waMessageId } : {}) }],
      });
      res.enviados += 1;
      if (toca.tipo === 'rescate') res.rescates += 1;
    } catch (e) {
      res.errores.push({ id, canal: conv.channel, error: e instanceof Error ? e.message : String(e) });
    }
  }
  console.log(`[agentia-seguimiento] revisadas=${res.revisadas} enviados=${res.enviados} rescates=${res.rescates} errores=${res.errores.length}${res.simulado ? ' (simulado)' : ''}`);
  return res;
}

/**
 * Corre el seguimiento como mucho una vez cada 10 min, aunque se llame en cada mensaje que entra.
 * Así funciona aunque no haya un cron externo configurado.
 */
export async function correrAgentiaSeguimientoSiToca(): Promise<void> {
  if ((process.env.AGENTIA_SEGUIMIENTO || '').trim().toLowerCase() === 'off') return;
  const db = await getMongoDb();
  const now = new Date();
  const locks = db.collection<{ _id: string; lastRunAt: Date }>('cron_locks');
  try {
    const r = await locks.updateOne(
      { _id: 'agentia-seguimiento', lastRunAt: { $lt: new Date(now.getTime() - 10 * 60_000) } },
      { $set: { lastRunAt: now } }
    );
    if (!r.modifiedCount) {
      const existe = await locks.findOne({ _id: 'agentia-seguimiento' });
      if (existe) return;
      await locks.insertOne({ _id: 'agentia-seguimiento', lastRunAt: now });
    }
  } catch {
    return; // otra corrida ganó el candado
  }
  await procesarAgentiaSeguimiento();
}
