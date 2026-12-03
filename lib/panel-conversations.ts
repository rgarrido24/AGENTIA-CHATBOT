import { ObjectId } from 'mongodb';
import { getMongoDb } from './mongodb';
import { makeLeadIdFromParams } from '@/src/lib/leads';
import { isIzziClient } from '@/lib/izzi-panel';

/** Canales soportados en el panel (extensible a Meta DMs). */
export type PanelChannel = 'whatsapp' | 'facebook' | 'instagram';

export const PANEL_CHANNELS: PanelChannel[] = ['whatsapp', 'facebook', 'instagram'];

export type PanelMessageRole = 'user' | 'assistant' | 'agent';

export type PanelMediaType = 'image' | 'document';

/** Estado de entrega estilo WhatsApp (solo salientes). */
export type PanelDeliveryStatus = 'pending' | 'sent' | 'delivered' | 'read' | 'failed';

export type PanelConversationMessage = {
  role: PanelMessageRole;
  content: string;
  at: Date;
  mediaType?: PanelMediaType;
  mediaUrl?: string;
  fileName?: string;
  waMessageId?: string;
  deliveryStatus?: PanelDeliveryStatus;
};

export type PanelConversation = {
  _id?: ObjectId;
  clientId: string;
  channel: PanelChannel;
  conversationId: string;
  senderId: string;
  senderName?: string;
  pageId: string;
  platform: string;
  messages: PanelConversationMessage[];
  lastMessage?: string;
  lastMessageAt: Date;
  botPaused: boolean;
  lastReadAt?: Date;
  createdAt: Date;
  updatedAt: Date;
  /** Etapa del embudo puesta a mano desde el panel (Agentia). */
  embudoManual?: string;
  /** Último seguimiento automático enviado (Agentia). */
  seguimiento?: { paraUserAt?: Date; enviadoAt?: Date; tipo?: string; total?: number };
};

type RawMessage = {
  role?: string;
  content?: string;
  at?: Date | string;
  timestamp?: Date | string;
  createdAt?: Date | string;
  mediaType?: string;
  mediaUrl?: string;
  fileName?: string;
  waMessageId?: string;
  deliveryStatus?: string;
};

export type RawConversation = {
  _id?: ObjectId;
  clientId?: string;
  channel?: string;
  conversationId?: string;
  senderId?: string;
  senderName?: string;
  pageId?: string;
  platform?: string;
  messages?: RawMessage[];
  history?: RawMessage[];
  lastMessage?: string;
  lastMessageAt?: Date | string;
  botPaused?: boolean;
  bot_status?: string;
  lastReadAt?: Date | string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
  embudoManual?: string;
  seguimiento?: { paraUserAt?: Date; enviadoAt?: Date; tipo?: string; total?: number };
};

export function platformToChannel(platform: string): PanelChannel {
  const p = String(platform || '').toLowerCase();
  if (p === 'facebook' || p === 'fb') return 'facebook';
  if (p === 'instagram' || p === 'ig') return 'instagram';
  return 'whatsapp';
}

function parseDate(v: unknown): Date {
  if (v instanceof Date) return v;
  if (typeof v === 'string' || typeof v === 'number') {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date(0);
}

function normalizeRole(raw: unknown): PanelMessageRole {
  const r = String(raw || '').toLowerCase();
  if (r === 'user' || r === 'customer' || r === 'cliente') return 'user';
  if (r === 'agent' || r === 'human' || r === 'manual' || r === 'vendedor') return 'agent';
  return 'assistant';
}

function normalizeMediaType(raw: unknown): PanelMediaType | undefined {
  const t = String(raw || '').toLowerCase();
  if (t === 'image' || t === 'document') return t;
  return undefined;
}

function normalizeDeliveryStatus(raw: unknown): PanelDeliveryStatus | undefined {
  const s = String(raw || '').toLowerCase();
  if (s === 'pending' || s === 'sent' || s === 'delivered' || s === 'read' || s === 'failed') return s;
  return undefined;
}

function normalizeMessages(doc: RawConversation): PanelConversationMessage[] {
  const raw = Array.isArray(doc.messages) ? doc.messages : Array.isArray(doc.history) ? doc.history : [];
  return raw
    .map((m) => ({
      role: normalizeRole(m.role),
      content: typeof m.content === 'string' ? m.content : '',
      at: parseDate(m.at ?? m.timestamp ?? m.createdAt),
      mediaType: normalizeMediaType(m.mediaType),
      mediaUrl: typeof m.mediaUrl === 'string' ? m.mediaUrl : undefined,
      fileName: typeof m.fileName === 'string' ? m.fileName : undefined,
      waMessageId: typeof m.waMessageId === 'string' ? m.waMessageId : undefined,
      deliveryStatus: normalizeDeliveryStatus(m.deliveryStatus),
    }))
    .filter((m) => m.content.trim() || m.mediaUrl);
}

export function normalizePanelConversation(doc: RawConversation, defaultClientId: string): PanelConversation {
  const senderId = String(doc.senderId || '').trim();
  const pageId = String(doc.pageId || 'whatsapp-cloud').trim();
  const clientId = String(doc.clientId || defaultClientId).trim();
  const channel = doc.channel ? platformToChannel(doc.channel) : platformToChannel(doc.platform || 'whatsapp');
  const conversationId =
    String(doc.conversationId || '').trim() ||
    (senderId ? makeLeadIdFromParams(senderId, pageId, clientId) : String(doc._id || ''));

  return {
    _id: doc._id,
    clientId,
    channel,
    conversationId,
    senderId,
    senderName: typeof doc.senderName === 'string' ? doc.senderName : undefined,
    pageId,
    platform: String(doc.platform || channel),
    messages: normalizeMessages(doc),
    lastMessage: typeof doc.lastMessage === 'string' ? doc.lastMessage : undefined,
    lastMessageAt: parseDate(doc.lastMessageAt ?? doc.updatedAt ?? doc.createdAt),
    botPaused: doc.botPaused === true || doc.bot_status === 'paused',
    lastReadAt: doc.lastReadAt ? parseDate(doc.lastReadAt) : undefined,
    createdAt: parseDate(doc.createdAt),
    updatedAt: parseDate(doc.updatedAt ?? doc.lastMessageAt),
    ...(typeof doc.embudoManual === 'string' && doc.embudoManual ? { embudoManual: doc.embudoManual } : {}),
    ...(doc.seguimiento && typeof doc.seguimiento === 'object' ? { seguimiento: doc.seguimiento } : {}),
  };
}

export function panelConversationPublicId(doc: PanelConversation): string {
  return doc._id ? String(doc._id) : doc.conversationId;
}

async function conversationsColl() {
  const db = await getMongoDb();
  return db.collection<RawConversation>('conversations');
}

export type ListPanelOptions = {
  channel?: PanelChannel | 'all';
  limit?: number;
};

export async function listPanelConversations(
  clientId: string,
  opts: ListPanelOptions = {}
): Promise<PanelConversation[]> {
  const coll = await conversationsColl();
  const filter: Record<string, unknown> = { clientId: clientId.trim().toLowerCase() };
  if (opts.channel && opts.channel !== 'all') {
    filter.channel = opts.channel;
  }
  const docs = await coll
    .find(filter)
    .sort({ lastMessageAt: -1, updatedAt: -1 })
    .limit(opts.limit ?? 100)
    .toArray();
  return docs.map((d) => normalizePanelConversation(d, clientId));
}

export async function getPanelConversationById(
  clientId: string,
  id: string
): Promise<PanelConversation | null> {
  const coll = await conversationsColl();
  const cid = clientId.trim().toLowerCase();
  let doc: RawConversation | null = null;

  if (ObjectId.isValid(id)) {
    doc = await coll.findOne({ _id: new ObjectId(id), clientId: cid });
  }
  if (!doc) {
    doc = await coll.findOne({
      clientId: cid,
      $or: [{ conversationId: id }, { senderId: id }],
    });
  }
  return doc ? normalizePanelConversation(doc, cid) : null;
}

function defaultPageId(channel: PanelChannel, pageId?: string): string {
  if (pageId?.trim()) return pageId.trim();
  if (channel === 'facebook') return 'facebook-dm';
  if (channel === 'instagram') return 'instagram-dm';
  return 'whatsapp-cloud';
}

async function upsertConversationBase(params: {
  clientId: string;
  senderId: string;
  senderName?: string;
  pageId?: string;
  platform?: string;
  channel?: PanelChannel;
}): Promise<{ conversationId: string; filter: Record<string, unknown> }> {
  const clientId = params.clientId.trim().toLowerCase();
  const senderId = params.senderId.trim();
  const channel = params.channel ?? platformToChannel(params.platform || 'whatsapp');
  const pageId = defaultPageId(channel, params.pageId);
  const conversationId = makeLeadIdFromParams(senderId, pageId, clientId);
  const coll = await conversationsColl();
  const now = new Date();

  await coll.updateOne(
    { clientId, conversationId },
    {
      $setOnInsert: {
        clientId,
        conversationId,
        senderId,
        pageId,
        channel,
        platform: params.platform || channel,
        messages: [],
        botPaused: false,
        createdAt: now,
        ...(isIzziClient(clientId)
          ? { tipo: 'venta', etapa: 'nuevo_contacto', notas: '', atendidoPor: '' }
          : {}),
      },
      $set: {
        ...(params.senderName ? { senderName: params.senderName } : {}),
        updatedAt: now,
      },
    },
    { upsert: true }
  );

  return { conversationId, filter: { clientId, conversationId } };
}

export async function appendPanelMessages(params: {
  clientId: string;
  senderId: string;
  senderName?: string;
  pageId?: string;
  platform?: string;
  channel?: PanelChannel;
  /** Evita push duplicado cuando el webhook Cloud API ya llamó sendPushNotification */
  skipPushNotification?: boolean;
  entries: Array<{
    role: PanelMessageRole;
    content: string;
    mediaType?: PanelMediaType;
    mediaUrl?: string;
    fileName?: string;
    waMessageId?: string;
    deliveryStatus?: PanelDeliveryStatus;
  }>;
}): Promise<void> {
  const entries = params.entries
    .map((e) => ({
      role: e.role,
      content: e.content.trim(),
      at: new Date(),
      ...(e.mediaType ? { mediaType: e.mediaType } : {}),
      ...(e.mediaUrl ? { mediaUrl: e.mediaUrl } : {}),
      ...(e.fileName ? { fileName: e.fileName } : {}),
      ...(e.waMessageId ? { waMessageId: e.waMessageId } : {}),
      ...(e.deliveryStatus ? { deliveryStatus: e.deliveryStatus } : {}),
    }))
    .filter((e) => e.content || e.mediaUrl);

  if (!entries.length) return;

  const { filter } = await upsertConversationBase(params);
  const coll = await conversationsColl();
  const last = entries[entries.length - 1]!;
  const now = new Date();
  const lastMessage =
    last.content ||
    (last.mediaType === 'image' ? '📷 Imagen' : `📎 ${last.fileName || 'Documento'}`);

  await coll.updateOne(filter, {
    $push: { messages: { $each: entries } },
    $set: {
      lastMessage,
      lastMessageAt: now,
      updatedAt: now,
      ...(params.senderName ? { senderName: params.senderName } : {}),
    },
  });

  const userEntry = entries.find((e) => e.role === 'user');
  if (userEntry && !params.skipPushNotification) {
    void import('./panel-push')
      .then(({ sendPushNotification }) =>
        sendPushNotification({
          clientId: params.clientId,
          senderId: params.senderId,
          senderName: params.senderName,
          message: userEntry.content || lastMessage,
        }),
      )
      .catch(() => {});
  }
}

export async function appendPanelConversationTurn(params: {
  clientId: string;
  senderId: string;
  senderName?: string;
  pageId?: string;
  platform?: string;
  channel?: PanelChannel;
  skipPushNotification?: boolean;
  userMessage: string;
  botReply: string;
}): Promise<void> {
  const entries: Array<{ role: PanelMessageRole; content: string }> = [
    { role: 'user', content: params.userMessage },
  ];
  if (params.botReply.trim()) {
    entries.push({ role: 'assistant', content: params.botReply });
  }
  await appendPanelMessages({ ...params, entries });
}

export async function recordPanelInboundWhilePaused(params: {
  clientId: string;
  senderId: string;
  senderName?: string;
  pageId?: string;
  platform?: string;
  channel?: PanelChannel;
  skipPushNotification?: boolean;
  message: string;
}): Promise<void> {
  await appendPanelMessages({
    ...params,
    entries: [{ role: 'user', content: params.message }],
  });
}

export async function setPanelConversationPaused(
  clientId: string,
  conversationRef: string,
  paused: boolean
): Promise<boolean> {
  const coll = await conversationsColl();
  const cid = clientId.trim().toLowerCase();
  const now = new Date();
  const filter: Record<string, unknown> = { clientId: cid };
  if (ObjectId.isValid(conversationRef)) {
    filter._id = new ObjectId(conversationRef);
  } else {
    filter.$or = [{ conversationId: conversationRef }, { senderId: conversationRef }];
  }

  const result = await coll.updateOne(filter, {
    $set: {
      botPaused: paused,
      bot_status: paused ? 'paused' : 'active',
      updatedAt: now,
    },
  });
  return result.matchedCount > 0;
}

const DELIVERY_RANK: Record<PanelDeliveryStatus, number> = {
  pending: 0,
  sent: 1,
  delivered: 2,
  read: 3,
  failed: 4,
};

/** Actualiza deliveryStatus de un mensaje saliente por waMessageId (webhook statuses). */
export async function updatePanelMessageDeliveryStatus(params: {
  waMessageId: string;
  status: PanelDeliveryStatus;
}): Promise<boolean> {
  const waMessageId = params.waMessageId.trim();
  if (!waMessageId) return false;

  const coll = await conversationsColl();
  const doc = await coll.findOne(
    { 'messages.waMessageId': waMessageId },
    { projection: { messages: 1 } }
  );
  if (!doc || !Array.isArray(doc.messages) || !doc._id) return false;

  const msg = doc.messages.find((m) => m.waMessageId === waMessageId);
  const current = normalizeDeliveryStatus(msg?.deliveryStatus) || 'pending';
  if (params.status !== 'failed' && DELIVERY_RANK[params.status] < DELIVERY_RANK[current]) {
    return true;
  }

  const result = await coll.updateOne(
    { _id: doc._id, 'messages.waMessageId': waMessageId },
    {
      $set: {
        'messages.$.deliveryStatus': params.status,
        updatedAt: new Date(),
      },
    }
  );
  return result.matchedCount > 0;
}

/** Clientes que persisten en colección `conversations` para el panel. */
export function usesPanelConversations(clientId: string): boolean {
  const c = clientId.trim().toLowerCase();
  return c === 'cwf' || c === 'agentia-ventas' || isIzziClient(c);
}


/** Marca la conversación como leída (la abrió el agente en el panel). */
export async function markPanelConversationRead(clientId: string, conv: PanelConversation): Promise<void> {
  if (!conv._id) return;
  const coll = await conversationsColl();
  await coll.updateOne({ _id: conv._id, clientId: clientId.trim().toLowerCase() } as any, {
    $set: { lastReadAt: new Date() },
  });
}
