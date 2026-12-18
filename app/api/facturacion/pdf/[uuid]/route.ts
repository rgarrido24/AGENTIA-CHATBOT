// GET /api/facturacion/pdf/[uuid]
// PDF de la factura con el diseño de su marca (CWF o Agentia), generado desde el XML timbrado.

import { NextRequest, NextResponse } from 'next/server';
import { getMongoClient } from '@/lib/mongodb';
import { renderFacturaPdf } from '@/src/lib/facturacion/factura-pdf';
import type { Marca } from '@/src/lib/facturacion/types';

export const runtime = 'nodejs';

export async function GET(req: NextRequest, { params }: { params: Promise<{ uuid: string }> }) {
  const adminPass = process.env.ADMIN_PASSWORD;
  const auth = req.headers.get('x-admin-token');
  const cookie = req.cookies.get('agentia-auth')?.value;
  if (adminPass && auth !== adminPass && !cookie) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { uuid } = await params;

  try {
    const client = await getMongoClient();
    const db = client.db(process.env.MONGODB_DB);
    const factura = await db.collection('facturas').findOne({ uuid });
    if (!factura) {
      return NextResponse.json({ error: 'Factura no encontrada' }, { status: 404 });
    }

    // XML guardado al emitir; si no está (facturas anteriores), se baja del PAC.
    let xml: string | undefined = factura.xml;
    if (!xml && factura.xmlUrl) {
      const r = await fetch(factura.xmlUrl);
      if (r.ok) xml = await r.text();
    }
    if (!xml) {
      return NextResponse.json({ error: 'No hay XML disponible para esta factura' }, { status: 404 });
    }

    const pdf = await renderFacturaPdf(factura.marca as Marca, xml);
    const nombre = `factura-${factura.serie}-${factura.folio}.pdf`;
    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${nombre}"`,
      },
    });
  } catch (err: unknown) {
    console.error('[facturacion/pdf]', err);
    const message = err instanceof Error ? err.message : 'Error interno';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
