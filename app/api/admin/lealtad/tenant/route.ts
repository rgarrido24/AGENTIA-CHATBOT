import { NextResponse } from 'next/server';
import { getMongoDb } from '@/lib/mongodb';
import { invalidateLoyaltyTenantCache, loyaltyDocToConfig } from '@/lib/loyalty-tenants';
import { asegurarClaseWallet } from '@/lib/wallet-class-admin';

export const dynamic = 'force-dynamic';

/**
 * Protegida por el login de /admin (middleware).
 * POST { key, accion }:
 *  - 'ocultar'  → desactivado total: 404 en panel, registro público, link y APIs (datos intactos)
 *  - 'mostrar'  → vuelve a ser visible, sigue suspendido (pantalla "Servicio suspendido" + reactivar)
 *  - 'activar'  → abierto y operando
 *  - 'suspender' → pausa el panel (pantalla "Servicio suspendido"); sirve para terminar una prueba cuando quieras
 *  - 'extender' → { dias } suma días a la vigencia (desde hoy si ya venció) y reactiva
 */
export async function POST(req: Request) {
  const { key, accion, dias, cantidad, pais } = (await req.json().catch(() => ({}))) as { key?: string; accion?: string; dias?: number; cantidad?: number; pais?: string };
  const k = String(key ?? '').trim();
  if (!k || !['ocultar', 'mostrar', 'activar', 'suspender', 'extender', 'bienvenida', 'pais', 'wallet'].includes(String(accion))) {
    return NextResponse.json({ error: 'key y accion (ocultar|mostrar|activar|suspender|extender) requeridos' }, { status: 400 });
  }
  if (accion === 'wallet') {
    // Reintenta crear la clase de Google Wallet (p. ej. si falló porque el logo aún no estaba publicado).
    const colw = (await getMongoDb()).collection('loyalty_tenants');
    const doc = await colw.findOne({ key: k });
    if (!doc) return NextResponse.json({ error: `No existe el negocio "${k}"` }, { status: 404 });
    const w = await asegurarClaseWallet(loyaltyDocToConfig(doc as Record<string, unknown>));
    if (!w.ok) return NextResponse.json({ error: `Wallet: ${w.detalle ?? 'falló'}` }, { status: 502 });
    await colw.updateOne({ key: k }, { $set: { walletClase: true } });
    return NextResponse.json({ ok: true, key: k, accion, creada: w.creada });
  }
  const set: Record<string, unknown> = { updatedAt: new Date() };
  if (accion === 'ocultar') Object.assign(set, { desactivadoTotal: true, panelActivo: false });
  if (accion === 'mostrar') Object.assign(set, { desactivadoTotal: false });
  if (accion === 'activar') Object.assign(set, { desactivadoTotal: false, panelActivo: true });
  const col = (await getMongoDb()).collection('loyalty_tenants');
  if (accion === 'suspender') Object.assign(set, { panelActivo: false });
  if (accion === 'extender') {
    const n = Math.max(1, Math.min(400, Number(dias) || 7));
    const doc = await col.findOne({ key: k }, { projection: { vigenteHasta: 1 } });
    const actual = doc?.vigenteHasta ? new Date(doc.vigenteHasta).getTime() : 0;
    const base = Math.max(Date.now(), actual);
    Object.assign(set, { vigenteHasta: new Date(base + n * 24 * 3600 * 1000), panelActivo: true, desactivadoTotal: false });
  }
  if (accion === 'pais') {
    const cc = String(pais ?? '').replace(/\D/g, '');
    if (!/^\d{1,3}$/.test(cc)) return NextResponse.json({ error: 'Código de país inválido (ej. 57)' }, { status: 400 });
    Object.assign(set, { pais: cc });
  }
  if (accion === 'bienvenida') {
    const n = Math.max(0, Math.min(100, Math.round(Number(cantidad) || 0)));
    Object.assign(set, { bienvenida: { activa: n > 0, cantidad: Math.max(n, 1) } });
  }
  const r = await col.updateOne({ key: k }, { $set: set });
  if (r.matchedCount === 0) return NextResponse.json({ error: `No existe el negocio "${k}"` }, { status: 404 });
  invalidateLoyaltyTenantCache(k);
  return NextResponse.json({ ok: true, key: k, accion, dias: accion === 'extender' ? Math.max(1, Math.min(400, Number(dias) || 7)) : undefined });
}
