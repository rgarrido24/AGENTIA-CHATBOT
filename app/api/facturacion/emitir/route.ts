// POST /api/facturacion/emitir
// Emite un CFDI 4.0 vía CSPlug para las marcas Agentia o CWF

import { NextRequest, NextResponse } from 'next/server';
import { EmitirCFDIRequest } from '@/src/lib/facturacion/types';
import { emitirYGuardar, EmitirError } from '@/src/lib/facturacion/emitir';
import { isPanelAuthorized } from '@/src/lib/facturacion/auth';

export async function POST(req: NextRequest) {
  if (!isPanelAuthorized(req)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  let body: EmitirCFDIRequest;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Body JSON inválido' }, { status: 400 });
  }

  if (!body.marca || !body.receptor || !body.conceptos?.length) {
    return NextResponse.json(
      { error: 'Faltan campos requeridos: marca, receptor, conceptos' },
      { status: 400 }
    );
  }

  if (!['agentia', 'cwf'].includes(body.marca)) {
    return NextResponse.json(
      { error: 'marca debe ser "agentia" o "cwf"' },
      { status: 400 }
    );
  }

  try {
    const r = await emitirYGuardar(body, 'api');
    return NextResponse.json({
      success: true,
      uuid: r.uuid,
      folio: `${r.serie}-${r.folio}`,
      total: r.total,
      pdfUrl: r.pdfUrl,
      xmlUrl: r.xmlUrl,
    });
  } catch (err: unknown) {
    if (err instanceof EmitirError) {
      return NextResponse.json({ error: err.message, detalle: err.detalle }, { status: 422 });
    }
    console.error('[facturacion/emitir]', err);
    const message = err instanceof Error ? err.message : 'Error interno';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
