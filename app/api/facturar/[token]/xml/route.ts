// GET /api/facturar/[token]/xml  (público con token; solo si ya está facturada)
import { NextRequest, NextResponse } from 'next/server';
import { getMongoClient } from '@/lib/mongodb';
import { solicitudesCol } from '@/src/lib/facturacion/solicitudes';

export const runtime = 'nodejs';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const col = await solicitudesCol();
  const s = await col.findOne({ token, estado: 'facturada' });
  if (!s?.uuid) return NextResponse.json({ error: 'Factura no disponible' }, { status: 404 });

  const client = await getMongoClient();
  const f = await client.db(process.env.MONGODB_DB).collection('facturas').findOne({ uuid: s.uuid });
  let xml: string | undefined = f?.xml;
  if (!xml && f?.xmlUrl) {
    const r = await fetch(f.xmlUrl);
    if (r.ok) xml = await r.text();
  }
  if (!xml) return NextResponse.json({ error: 'XML no disponible' }, { status: 404 });

  return new NextResponse(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Content-Disposition': `attachment; filename="factura-${s.serie}-${s.folioFactura}.xml"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
