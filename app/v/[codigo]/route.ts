import { NextResponse } from 'next/server';
import { getMongoDb } from '@/lib/mongodb';
import { COOKIE_DIAS, COOKIE_VENDEDOR, limpiarCodigo, publicBaseVend, VENDEDORES } from '@/lib/lealtad-vendedores';

export const dynamic = 'force-dynamic';

/**
 * GET /v/<codigo> — el link personal del vendedor. Guarda su código en una cookie (90 días) y manda a /lealtad.
 * Si el negocio ya traía el link de otro vendedor, se queda el primero.
 */
export async function GET(req: Request, { params }: { params: { codigo: string } }) {
  const codigo = limpiarCodigo(params.codigo);
  const destino = new URL('/lealtad', publicBaseVend());
  const res = NextResponse.redirect(destino, 302);
  if (!codigo) return res;
  try {
    const db = await getMongoDb();
    const v = await db.collection(VENDEDORES).findOne({ codigo, activo: { $ne: false } });
    if (!v) return res;
    const yaTiene = (req.headers.get('cookie') || '').split(';').some((c) => c.trim().startsWith(`${COOKIE_VENDEDOR}=`));
    if (!yaTiene) {
      res.cookies.set(COOKIE_VENDEDOR, codigo, { maxAge: COOKIE_DIAS * 24 * 3600, path: '/', sameSite: 'lax', secure: true, httpOnly: true });
    }
    await db.collection(VENDEDORES).updateOne({ codigo }, { $inc: { clics: 1 } });
  } catch (e) {
    console.error('[v/codigo]', e);
  }
  return res;
}
