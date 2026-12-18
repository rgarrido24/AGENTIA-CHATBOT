// DELETE /api/facturacion/solicitudes/[token]  → cancela un link pendiente (deja de funcionar)

import { NextRequest, NextResponse } from 'next/server';
import { isPanelAuthorized } from '@/src/lib/facturacion/auth';
import { solicitudesCol } from '@/src/lib/facturacion/solicitudes';

export const runtime = 'nodejs';

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  if (!isPanelAuthorized(req)) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const { token } = await params;
  try {
    const col = await solicitudesCol();
    const r = await col.updateOne({ token, estado: 'pendiente' }, { $set: { estado: 'cancelada', updatedAt: new Date() } });
    if (!r.matchedCount) {
      return NextResponse.json({ error: 'Solo se puede cancelar un link pendiente' }, { status: 409 });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Error interno' }, { status: 500 });
  }
}
