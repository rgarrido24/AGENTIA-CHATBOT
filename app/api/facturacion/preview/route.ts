// POST /api/facturacion/preview
// Vista previa en PDF (con el diseño de la marca) ANTES de timbrar. No toca el SAT ni guarda nada.

import { NextRequest, NextResponse } from 'next/server';
import { renderFacturaBorrador } from '@/src/lib/facturacion/factura-pdf';
import type { EmitirCFDIRequest } from '@/src/lib/facturacion/types';

export const runtime = 'nodejs';

function isAuthorized(req: NextRequest): boolean {
  const adminPass = process.env.ADMIN_PASSWORD;
  const auth = req.headers.get('x-admin-token');
  if (adminPass && auth === adminPass) return true;
  return !!req.cookies.get('agentia-auth')?.value;
}

export async function POST(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  let body: EmitirCFDIRequest;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Body JSON inválido' }, { status: 400 });
  }

  if (!['agentia', 'cwf'].includes(body.marca) || !body.receptor || !body.conceptos?.length) {
    return NextResponse.json({ error: 'Faltan marca, receptor o conceptos' }, { status: 400 });
  }

  try {
    const pdf = await renderFacturaBorrador(body);
    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="vista-previa-factura-${body.marca}.pdf"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err: unknown) {
    console.error('[facturacion/preview]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error interno' }, { status: 500 });
  }
}
