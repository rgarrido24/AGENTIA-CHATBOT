import { NextRequest, NextResponse } from 'next/server';
import { isAgentiaPanelAuthenticated } from '@/lib/dashboard-auth';
import { AGENTIA_PANEL_CLIENT_ID } from '@/lib/agentia-panel';
import { getPanelConversationById, markPanelConversationRead, panelConversationPublicId } from '@/lib/panel-conversations';
import { serializePanelMessages } from '@/lib/panel-message-dto';

export const dynamic = 'force-dynamic';

type RouteCtx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: RouteCtx) {
  if (!isAgentiaPanelAuthenticated(req)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { id } = await ctx.params;
  const conv = await getPanelConversationById(AGENTIA_PANEL_CLIENT_ID, id);
  if (!conv) {
    return NextResponse.json({ error: 'Conversación no encontrada' }, { status: 404 });
  }

  await markPanelConversationRead(AGENTIA_PANEL_CLIENT_ID, conv).catch(() => {});

  return NextResponse.json({
    conversation: {
      id: panelConversationPublicId(conv),
      conversationId: conv.conversationId,
      senderId: conv.senderId,
      senderName: conv.senderName ?? conv.senderId,
      channel: conv.channel,
      platform: conv.platform,
      pageId: conv.pageId,
      botPaused: conv.botPaused,
      lastMessageAt: conv.lastMessageAt.toISOString(),
      messages: serializePanelMessages(conv),
    },
  });
}
