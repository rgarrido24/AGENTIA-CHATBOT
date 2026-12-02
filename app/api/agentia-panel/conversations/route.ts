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

export async function GET(req: NextRequest) {
  if (!isAgentiaPanelAuthenticated(req)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const channel = parseChannel(req.nextUrl.searchParams.get('channel'));
  const conversations = await listPanelConversations(AGENTIA_PANEL_CLIENT_ID, {
    channel,
    limit: 300,
  });
  const db = await getMongoDb();
  const cfg: any = await db.collection('business_configs').findOne({ clientId: 'agentia' });
  const rules: SocialRule[] = Array.isArray(cfg?.socialRules) ? cfg.socialRules : [];

  return NextResponse.json({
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
      ...(c.channel === 'whatsapp'
        ? { stage: 'lead' as const, replies: 0 }
        : computeStage(c.messages, rules)),
    })),
  });
}
