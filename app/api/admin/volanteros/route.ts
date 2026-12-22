import { NextResponse } from 'next/server';
import { ObjectId } from 'mongodb';
import { getMongoDb } from '@/lib/mongodb';
import { CANDIDATOS } from '@/lib/volanteros';

export const dynamic = 'force-dynamic';

/** Protegida por el login de /admin (middleware). GET: los candidatos a volantero, el más nuevo primero. */
export async function GET() {
  const db = await getMongoDb();
  const lista = await db.collection(CANDIDATOS).find({}).sort({ createdAt: -1 }).limit(1000).toArray();
  return NextResponse.json({
    candidatos: lista.map((c) => ({
      id: String(c._id),
      folio: c.folio ?? null,
      paso: c.paso,
      canal: c.canal,
      nombreRed: c.nombreRed ?? '',
      whatsapp: c.whatsapp ?? '',
      nombre: c.datos?.nombre ?? '',
      edad: c.datos?.edad ?? null,
      ciudad: c.datos?.ciudad ?? '',
      experiencia: c.datos?.experiencia ?? '',
      dias: c.datos?.dias ?? '',
      estado: c.estado ?? 'nuevo',
      createdAt: c.createdAt,
      completadoAt: c.completadoAt ?? null,
    })),
  });
}

/** POST { id, estado }: nuevo · contactado · contratado · descartado. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { id?: string; estado?: string };
  const estados = ['nuevo', 'contactado', 'contratado', 'descartado'];
  if (!b.id || !ObjectId.isValid(b.id) || !estados.includes(String(b.estado))) {
    return NextResponse.json({ error: 'id y estado válidos' }, { status: 400 });
  }
  const db = await getMongoDb();
  await db.collection(CANDIDATOS).updateOne({ _id: new ObjectId(b.id) }, { $set: { estado: b.estado, estadoAt: new Date() } });
  return NextResponse.json({ ok: true });
}
