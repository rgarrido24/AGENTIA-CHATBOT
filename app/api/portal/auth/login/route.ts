import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getMongoDb } from '@/lib/mongodb';
import { hashPassword, buildCookieValue, COOKIE_NAME, COOKIE_MAX_AGE } from '@/lib/reseller-auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const resellerId = typeof body?.resellerId === 'string' ? body.resellerId.trim().toLowerCase() : '';
  const password   = typeof body?.password   === 'string' ? body.password          : '';

  if (!resellerId || !password) {
    return NextResponse.json({ error: 'Faltan datos' }, { status: 400 });
  }

  const db = await getMongoDb();
  const reseller = await db.collection('leads').findOne({ _collection_type: 'reseller', resellerId });

  if (!reseller) {
    return NextResponse.json({ error: 'Credenciales incorrectas' }, { status: 401 });
  }

  if (hashPassword(password) !== reseller.passwordHash) {
    return NextResponse.json({ error: 'Credenciales incorrectas' }, { status: 401 });
  }

  // Cuenta suspendida: el mensaje solo se muestra a quien puso la contraseña correcta.
  if (reseller.status !== 'activo') {
    const msg =
      typeof reseller.suspendedMessage === 'string' && reseller.suspendedMessage.trim()
        ? reseller.suspendedMessage.trim()
        : 'Tu cuenta está suspendida por saldo pendiente. Contacta a Agentia para regularizarla y restablecer el servicio.';
    return NextResponse.json({ error: msg, suspendido: true }, { status: 403 });
  }

  const cookieValue = buildCookieValue(String(reseller.resellerId), reseller.passwordHash as string);
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, cookieValue, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: COOKIE_MAX_AGE,
    path: '/',
  });

  return NextResponse.json({ ok: true, redirect: `/portal/${reseller.resellerId}/dashboard` });
}
