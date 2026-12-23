// GET /api/facturacion/xml/[uuid]
// Descarga el XML timbrado (CFDI 4.0) de una factura emitida.

import { NextRequest, NextResponse } from 'next/server';
import { getMongoClient } from '@/lib/mongodb';
import { isPanelAuthorized } from '@/src/lib/facturacion/auth';

export const runtime = 'nodejs';

export async function GET(req: NextRequest, { params }: { params: Promise<{ uuid: string }> }) {
  if (!isPanelAuthorized(req)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }
  const { uuid } = await params;
  try {
    const client = await getMongoClient();
    const factura = await client.db(process.env.MONGODB_DB).collection('facturas').findOne({ uuid });
    if (!factura) return NextResponse.json({ error: 'Factura no encontrada' }, { status: 404 });

    let xml: string | undefined = factura.xml;
    if (!xml && factura.xmlUrl) {
      const r = await fetch(factura.xmlUrl);
      if (r.ok) xml = await r.text();
    }
    if (!xml) return NextResponse.json({ error: 'No hay XML disponible para esta factura' }, { status: 404 });

    return new NextResponse(xml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Disposition': `attachment; filename="factura-${factura.serie}-${factura.folio}.xml"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (err: unknown) {
    console.error('[facturacion/xml]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error interno' }, { status: 500 });
  }
}
