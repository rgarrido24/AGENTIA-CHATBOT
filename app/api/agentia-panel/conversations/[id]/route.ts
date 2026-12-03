import { NextRequest, NextResponse } from 'next/server';
import { isAgentiaPanelAuthenticated } from '@/lib/dashboard-auth';
import { AGENTIA_PANEL_CLIENT_ID } from '@/lib/agentia-panel';
import { getPanelConversationById, markPanelConversationRead, panelConversationPublicId } from '@/lib/panel-conversations';
import { serializePanelMessages } from '@/lib/panel-message-dto';
import { getMongoDb } from '@/lib/mongodb';
import { AGENTIA_EMBUDO_ETAPAS, computeAgentiaEmbudo } from '@/lib/agentia-cerrador';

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
      embudo: computeAgentiaEmbudo(conv),
      embudoManual: Boolean(conv.embudoManual),
      lastMessageAt: conv.lastMessageAt.toISOString(),
      messages: serializePanelMessages(conv),
    },
  });
}

/** Mueve la conversación de etapa del embudo a mano. { embudo: 'cliente' } o { embudo: null } para volver a automático. */
export async function PATCH(req: NextRequest, ctx: RouteCtx) {
  if (!isAgentiaPanelAuthenticated(req)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { embudo?: string | null };
  const etapa = typeof body.embudo === 'string' ? body.embudo.trim() : '';
  if (etapa && !AGENTIA_EMBUDO_ETAPAS.some((e) => e.id === etapa)) {
    return NextResponse.json({ error: 'Etapa no válida' }, { status: 400 });
  }
  const conv = await getPanelConversationById(AGENTIA_PANEL_CLIENT_ID, id);
  if (!conv?._id) {
    return NextResponse.json({ error: 'Conversación no encontrada' }, { status: 404 });
  }
  const db = await getMongoDb();
  await db
    .collection('conversations')
    .updateOne({ _id: conv._id }, etapa ? { $set: { embudoManual: etapa } } : { $unset: { embudoManual: '' } });
  const updated = { ...conv, embudoManual: etapa || undefined };
  return NextResponse.json({ ok: true, embudo: computeAgentiaEmbudo(updated), embudoManual: Boolean(etapa) });
}
