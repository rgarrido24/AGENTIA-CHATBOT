import { NextRequest, NextResponse } from 'next/server';
import { isAgentiaPanelAuthenticated } from '@/lib/dashboard-auth';
import {
  AGENTIA_PANEL_CLIENT_ID,
  AGENTIA_PANEL_PHONE_DISPLAY,
} from '@/lib/agentia-panel';
import { getMongoDb } from '@/lib/mongodb';
import { matchSocialRule, type SocialRule } from '@/src/lib/social-rules';
import {
  listPanelConversations,
  panelConversationPublicId,
  platformToChannel,
  type PanelChannel,
} from '@/lib/panel-conversations';
import { AGENTIA_EMBUDO_ETAPAS, computeAgentiaEmbudo } from '@/lib/agentia-cerrador';

export const dynamic = 'force-dynamic';

function parseChannel(raw: string | null): PanelChannel | 'all' {
  if (!raw || raw === 'all') return 'all';
  const c = platformToChannel(raw);
  if (c === 'whatsapp' || c === 'facebook' || c === 'instagram') return c;
  return 'all';
}

/**
 * Embudo: 'lead' = el contacto escribió algo más allá de la palabra clave/comentario
 * (un DM que no dispara ninguna regla activa). 'keyword' = solo comentó o mandó la palabra clave.
 */
function computeStage(messages: Array<{ role: string; content: string }>, rules: SocialRule[]) {
  let replies = 0;
  for (const m of messages) {
    if (m.role !== 'user') continue;
    const text = String(m.content ?? '').trim();
    if (!text || text.startsWith('💬 Comentario:')) continue;
    if (matchSocialRule(rules, text, 'dm')) continue;
    replies += 1;
  }
  return { stage: replies > 0 ? ('lead' as const) : ('keyword' as const), replies };
}

/** Mensajes anteriores a esta fecha se consideran leídos (el campo lastReadAt se estrenó ese día). */
const UNREAD_EPOCH_MS = Date.parse(process.env.PANEL_UNREAD_EPOCH || '2026-12-02T09:00:00Z');

/** No leída = el contacto escribió después de la última vez que se abrió la conversación. */
function isUnread(c: { messages: Array<{ role: string; at: Date }>; lastReadAt?: Date }): boolean {
  const base = Math.max(UNREAD_EPOCH_MS, c.lastReadAt ? c.lastReadAt.getTime() : 0);
  for (let i = c.messages.length - 1; i >= 0; i--) {
    const m = c.messages[i];
    if (m.role === 'user') return new Date(m.at).getTime() > base;
  }
  return false;
}

export async function GET(req: NextRequest) {
  if (!isAgentiaPanelAuthenticated(req)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const channel = parseChannel(req.nextUrl.searchParams.get('channel'));
  const allConversations = await listPanelConversations(AGENTIA_PANEL_CLIENT_ID, {
    channel: 'all',
    limit: 500,
  });
  const conversations = channel === 'all' ? allConversations : allConversations.filter((c) => c.channel === channel);
  const db = await getMongoDb();
  const cfg: any = await db.collection('business_configs').findOne({ clientId: 'agentia' });
  const rules: SocialRule[] = Array.isArray(cfg?.socialRules) ? cfg.socialRules : [];

  const unreadByChannel: Record<string, number> = { all: 0, whatsapp: 0, facebook: 0, instagram: 0 };
  for (const c of allConversations) {
    if (isUnread(c)) {
      unreadByChannel.all += 1;
      unreadByChannel[c.channel] = (unreadByChannel[c.channel] ?? 0) + 1;
    }
  }

  const embudoCount: Record<string, number> = { all: conversations.length };
  const embudoById = new Map<string, string>();
  for (const c of conversations) {
    const e = computeAgentiaEmbudo(c);
    embudoById.set(panelConversationPublicId(c), e);
    embudoCount[e] = (embudoCount[e] ?? 0) + 1;
  }

  return NextResponse.json({
    embudoEtapas: AGENTIA_EMBUDO_ETAPAS,
    embudoCount,
    unreadByChannel,
    phoneDisplay: AGENTIA_PANEL_PHONE_DISPLAY,
    channel,
    conversations: conversations.map((c) => ({
      id: panelConversationPublicId(c),
      conversationId: c.conversationId,
      senderId: c.senderId,
      senderName: c.senderName ?? c.senderId,
      channel: c.channel,
      platform: c.platform,
      lastMessage: c.lastMessage ?? c.messages[c.messages.length - 1]?.content ?? '',
      lastMessageAt: c.lastMessageAt.toISOString(),
      messageCount: c.messages.length,
      botPaused: c.botPaused,
      unread: isUnread(c),
      embudo: embudoById.get(panelConversationPublicId(c)),
      embudoManual: Boolean(c.embudoManual),
      seguimientoAt: c.seguimiento?.enviadoAt ? new Date(c.seguimiento.enviadoAt).toISOString() : null,
      ...(c.channel === 'whatsapp'
        ? { stage: 'lead' as const, replies: 0 }
        : computeStage(c.messages, rules)),
    })),
  });
}
