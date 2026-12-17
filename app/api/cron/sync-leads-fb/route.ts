import { NextRequest, NextResponse } from 'next/server';
import { getMongoDb } from '@/lib/mongodb';
import { recoverFormLeads } from '@/lib/recover-leads';
import type { ResellerClient } from '@/lib/reseller-auth';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function hasCronSecret(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const auth = req.headers.get('authorization');
  const qs = req.nextUrl.searchParams.get('secret');
  return auth === `Bearer ${secret}` || qs === secret;
}

/**
 * Red de seguridad: si Meta no avisa por webhook de un lead nuevo, este cron lo trae directo de Meta.
 * Revisa el último día de cada formulario ACTIVO de los clientes activos con página conectada, e inserta
 * solo los leads que faltan (misma lógica y mismas protecciones anti-duplicado que el botón "Recuperar leads";
 * ignora leads de prueba de Meta). Programar cada 10 min en Render Cron.
 * GET /api/cron/sync-leads-fb?secret=CRON_SECRET   (opcional &dry=1 para solo contar, sin escribir)
 */
export async function GET(req: NextRequest) {
  if (!hasCronSecret(req)) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const apply = req.nextUrl.searchParams.get('dry') !== '1';
  const started = Date.now();
  const BUDGET_MS = 50_000;

  const db = await getMongoDb();
  const clients = (await db
    .collection<ResellerClient>('leads')
    .find({
      _collection_type: 'reseller_client',
      status: 'activo',
      'fb_connection.status': 'connected',
      'fb_connection.page_id': { $exists: true },
    })
    .toArray()) as ResellerClient[];

  const jobs: Array<{ client: ResellerClient; formId: string }> = [];
  for (const client of clients) {
    for (const f of client.formularios || []) {
      if (f.activo === true) jobs.push({ client, formId: String(f.formId) });
    }
  }

  let insertados = 0;
  let errores = 0;
  let hechos = 0;
  const detalle: Array<{ slug: string; formId: string; insertados?: number; error?: string }> = [];

  const BATCH = 4;
  for (let i = 0; i < jobs.length; i += BATCH) {
    if (Date.now() - started > BUDGET_MS) break;
    const lote = jobs.slice(i, i + BATCH);
    const res = await Promise.all(
      lote.map(async ({ client, formId }) => {
        try {
          const r = await recoverFormLeads({ db, client, formId, sinceDays: 1, apply });
          return { client, formId, r };
        } catch (e) {
          return { client, formId, r: { ok: false as const, error: (e as Error).message } };
        }
      }),
    );
    for (const { client, formId, r } of res) {
      hechos++;
      if (!r.ok) {
        errores++;
        detalle.push({ slug: client.clientSlug, formId, error: r.error.slice(0, 120) });
        continue;
      }
      const n = apply ? r.insertados : r.aInsertar;
      if (n > 0) {
        insertados += n;
        detalle.push({ slug: client.clientSlug, formId, insertados: n });
        if (apply) {
          await db
            .collection('fb_recover_runs')
            .insertOne({
              resellerId: client.resellerId,
              clientSlug: client.clientSlug,
              formId,
              sinceDays: 1,
              insertados: n,
              origen: 'cron-sync',
              at: new Date(),
            })
            .catch(() => undefined);
        }
      }
    }
  }

  console.log(
    `[cron][sync-leads-fb] formularios=${hechos}/${jobs.length} insertados=${insertados} errores=${errores} dry=${!apply}`,
    detalle.filter((d) => d.insertados).map((d) => `${d.slug}:${d.insertados}`).join(' '),
  );
  return NextResponse.json({ ok: true, apply, formularios: jobs.length, revisados: hechos, insertados, errores, detalle });
}

export async function POST(req: NextRequest) {
  return GET(req);
}
