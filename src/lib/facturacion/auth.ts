// Autorización de las rutas del panel de facturación (mismo criterio que emitir/lista).
import type { NextRequest } from 'next/server';

export function isPanelAuthorized(req: NextRequest): boolean {
  const adminPass = process.env.ADMIN_PASSWORD;
  const auth = req.headers.get('x-admin-token');
  if (adminPass && auth === adminPass) return true;
  return !!req.cookies.get('agentia-auth')?.value;
}
