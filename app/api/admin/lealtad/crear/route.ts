import { NextResponse } from 'next/server';
import { crearNegocioManual } from '@/lib/lealtad-provision';

export const dynamic = 'force-dynamic';

/** Protegida por el login de /admin (middleware). POST con los datos del negocio → credenciales y links. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Parameters<typeof crearNegocioManual>[0];
  const r = await crearNegocioManual(body);
  return NextResponse.json(r, { status: r.ok ? 200 : 400 });
}
