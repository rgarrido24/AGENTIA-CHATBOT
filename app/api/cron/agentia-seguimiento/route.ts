import { NextRequest, NextResponse } from 'next/server';
import { procesarAgentiaSeguimiento } from '@/lib/agentia-seguimiento';

export const dynamic = 'force-dynamic';

function hasCronSecret(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const auth = req.headers.get('authorization');
  const qs = req.nextUrl.searchParams.get('secret');
  return auth === `Bearer ${secret}` || qs === secret;
}

/**
 * Seguimiento automático del panel de Agentia (rescate de chats sin contestar + seguimiento a las 12 h).
 * GET /api/cron/agentia-seguimiento?secret=CRON_SECRET          → envía
 * GET /api/cron/agentia-seguimiento?secret=CRON_SECRET&simular=1 → solo dice a quién le escribiría
 * También corre solo (cada 10 min como mucho) cuando entran mensajes por los webhooks.
 */
export async function GET(req: NextRequest) {
  if (!hasCronSecret(req)) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  try {
    const simular = req.nextUrl.searchParams.get('simular') === '1';
    const result = await procesarAgentiaSeguimiento({ simular });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error('[cron/agentia-seguimiento]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  return GET(req);
}
