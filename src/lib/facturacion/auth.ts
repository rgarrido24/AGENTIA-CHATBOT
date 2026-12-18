// Autorización de las rutas del panel de facturación.
// Acepta las mismas cookies que usa el login del panel (dashboard_auth / admin_auth, hash SHA-256)
// o el header x-admin-token. La cuenta demo NO puede emitir ni ver facturas reales.

import crypto from 'crypto';
import type { NextRequest } from 'next/server';

function sha(s: string): string {
  return crypto.createHash('sha256').update(s).digest('hex');
}

function safeEq(a: string | undefined, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

export function isPanelAuthorized(req: NextRequest): boolean {
  const pass = process.env.ADMIN_PASSWORD;
  if (!pass) return false;

  if (safeEq(req.headers.get('x-admin-token') ?? undefined, pass)) return true;

  const user = process.env.ADMIN_USER || 'admin';
  const dashboard = sha(user + ':' + pass + 'agentia_dashboard_v2');
  const admin = sha(pass + 'agentia_admin_salt');

  return (
    safeEq(req.cookies.get('dashboard_auth')?.value, dashboard) ||
    safeEq(req.cookies.get('admin_auth')?.value, admin)
  );
}
