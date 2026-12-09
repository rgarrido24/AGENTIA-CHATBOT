import { NextResponse } from 'next/server';
import { getMongoDb } from '@/lib/mongodb';

export const dynamic = 'force-dynamic';

/** Protegida por el login de /admin (middleware). Últimos 40 eventos de Instagram/Facebook y si salió la nota de voz. */
export async function GET() {
  const db = await getMongoDb();
  const rows = await db.collection('webhook_events_social').find({}).sort({ createdAt: -1 }).limit(40).toArray();
  const eventos = rows.map((r: any) => ({
    cuando: r.createdAt,
    canal: r.platform ?? '?',
    tipo: r.tipo ?? (String(r._id).startsWith('c:') ? 'comentario' : 'dm'),
    texto: r.texto ?? '',
    vozActiva: r.vozActiva ?? null,
    voz: r.vozOk ? 'OK' : r.vozError ? 'FALLO' : r.tipo === 'comentario' ? 'no aplica (comentario: va por texto)' : '-',
    errorVoz: r.vozError ?? undefined,
    dm: r.dmOk ? 'OK' : r.dmError ? 'FALLO' : '-',
    errorDm: r.dmError ?? undefined,
    regla: r.rule ?? undefined,
  }));
  return NextResponse.json({ eventos });
}
