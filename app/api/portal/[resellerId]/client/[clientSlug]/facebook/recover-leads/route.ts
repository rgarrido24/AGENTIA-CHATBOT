import { NextRequest, NextResponse } from 'next/server';
import { getMongoDb } from '@/lib/mongodb';
import { verifyResellerCookie, COOKIE_NAME, type ResellerClient } from '@/lib/reseller-auth';
import { recoverFormLeads } from '@/lib/recover-leads';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Lista los formularios del cliente (para el selector del botón). */
export async function GET(
  req: NextRequest,
  { params }: { params: { resellerId: string; clientSlug: string } },
) {
  const { resellerId, clientSlug } = params;
  const reseller = await verifyResellerCookie(req.cookies.get(COOKIE_NAME)?.value);
  if (!reseller || reseller.resellerId !== resellerId) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }
  const db = await getMongoDb();
  const client = await db
    .collection<ResellerClient>('leads')
    .findOne({ resellerId, clientSlug, _collection_type: 'reseller_client' });
  if (!client) return NextResponse.json({ error: 'Cliente no encontrado' }, { status: 404 });
  return NextResponse.json({
    forms: (client.formularios || []).map((f) => ({ formId: String(f.formId), formName: f.formName || String(f.formId), activo: !!f.activo })),
  });
}

/**
 * Recupera leads que Meta guardó y no llegaron al panel.
 * Body: { formId, sinceDays (1-90), apply? }. Sin apply = solo vista previa (no escribe nada).
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { resellerId: string; clientSlug: string } },
) {
  const { resellerId, clientSlug } = params;
  const reseller = await verifyResellerCookie(req.cookies.get(COOKIE_NAME)?.value);
  if (!reseller || reseller.resellerId !== resellerId) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as { formId?: string; sinceDays?: number; apply?: boolean };
  const formId = String(body.formId || '').trim();
  const sinceDays = Number(body.sinceDays);
  if (!formId || !Number.isFinite(sinceDays) || sinceDays < 1) {
    return NextResponse.json({ error: 'Falta el formulario o la cantidad de días.' }, { status: 400 });
  }

  const db = await getMongoDb();
  const client = await db
    .collection<ResellerClient>('leads')
    .findOne({ resellerId, clientSlug, _collection_type: 'reseller_client' });
  if (!client) return NextResponse.json({ error: 'Cliente no encontrado' }, { status: 404 });

  const apply = body.apply === true;
  const r = await recoverFormLeads({ db, client, formId, sinceDays, apply });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });

  if (apply) {
    await db.collection('fb_recover_runs').insertOne({
      resellerId,
      clientSlug,
      formId,
      sinceDays,
      insertados: r.insertados,
      at: new Date(),
    });
  }
  return NextResponse.json(r);
}
