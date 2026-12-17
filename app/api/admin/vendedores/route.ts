import { NextResponse } from 'next/server';
import { ObjectId } from 'mongodb';
import { getMongoDb } from '@/lib/mongodb';
import {
  COMISIONES, crearVendedor, enviarBienvenida, limpiarCodigo, linkVendedor, panelVendedor, VENDEDORES,
} from '@/lib/lealtad-vendedores';
import { invalidateLoyaltyTenantCache } from '@/lib/loyalty-tenants';

export const dynamic = 'force-dynamic';

/** Protegida por el login de /admin (middleware). GET: vendedores, sus negocios y comisiones. */
export async function GET() {
  const db = await getMongoDb();
  const [vendedores, comisiones, negocios] = await Promise.all([
    db.collection(VENDEDORES).find({}).sort({ createdAt: -1 }).toArray(),
    db.collection(COMISIONES).find({}).sort({ createdAt: -1 }).limit(500).toArray(),
    db.collection('loyalty_tenants')
      .find({ isDemo: { $ne: true }, plan: { $ne: 'demo' } })
      .project({ key: 1, nombre: 1, vendedor: 1, plan: 1, estadoSuscripcion: 1 })
      .sort({ createdAt: -1 })
      .toArray(),
  ]);
  return NextResponse.json({
    vendedores: vendedores.map((v) => ({
      codigo: v.codigo, nombre: v.nombre, whatsapp: v.whatsapp, ciudad: v.ciudad ?? '', activo: v.activo !== false,
      clics: Number(v.clics ?? 0), createdAt: v.createdAt, link: linkVendedor(String(v.codigo)), panel: panelVendedor(String(v.token)),
      negocios: negocios.filter((n) => n.vendedor === v.codigo).length,
      ganado: comisiones.filter((c) => c.vendedor === v.codigo).reduce((s, c) => s + Number(c.monto || 0), 0),
      porPagar: comisiones.filter((c) => c.vendedor === v.codigo && c.estado !== 'pagada').reduce((s, c) => s + Number(c.monto || 0), 0),
    })),
    comisiones: comisiones.map((c) => ({
      id: String(c._id), vendedor: c.vendedor, negocio: c.negocio, tenantKey: c.tenantKey, numeroPago: c.numeroPago,
      esquema: c.esquema, monto: c.monto, estado: c.estado, createdAt: c.createdAt, pagadaAt: c.pagadaAt ?? null, nota: c.nota ?? '',
    })),
    negocios: negocios.map((n) => ({ key: n.key, nombre: n.nombre, vendedor: n.vendedor ?? null })),
  });
}

/**
 * POST { accion, ... }:
 *   crear { nombre, whatsapp, ciudad?, codigo? } · pagar { id, nota? } · despagar { id }
 *   activar / desactivar { codigo } · asignar { tenantKey, codigo } (codigo vacío = quitar) · reenviar { codigo }
 */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Record<string, string>;
  const db = await getMongoDb();
  const vend = db.collection(VENDEDORES);
  const com = db.collection(COMISIONES);

  switch (b.accion) {
    case 'crear': {
      const wa = String(b.whatsapp || '').replace(/\D/g, '');
      if (String(b.nombre || '').trim().length < 3 || wa.length < 10) return NextResponse.json({ error: 'Nombre y WhatsApp de 10 dígitos' }, { status: 400 });
      const { vendedor, nuevo } = await crearVendedor({ nombre: b.nombre, whatsapp: wa, ciudad: b.ciudad, codigo: b.codigo });
      const enviado = nuevo ? await enviarBienvenida(vendedor) : false;
      return NextResponse.json({ ok: true, nuevo, enviado, codigo: vendedor.codigo });
    }
    case 'reenviar': {
      const v = await vend.findOne({ codigo: limpiarCodigo(b.codigo) });
      if (!v) return NextResponse.json({ error: 'No existe' }, { status: 404 });
      return NextResponse.json({ ok: await enviarBienvenida(v as never) });
    }
    case 'pagar':
    case 'despagar': {
      if (!ObjectId.isValid(String(b.id))) return NextResponse.json({ error: 'id inválido' }, { status: 400 });
      const set = b.accion === 'pagar'
        ? { $set: { estado: 'pagada', pagadaAt: new Date(), nota: String(b.nota || '').slice(0, 120) } }
        : { $set: { estado: 'pendiente' }, $unset: { pagadaAt: '' } };
      const r = await com.updateOne({ _id: new ObjectId(String(b.id)) }, set);
      return NextResponse.json({ ok: r.matchedCount === 1 });
    }
    case 'activar':
    case 'desactivar': {
      const r = await vend.updateOne({ codigo: limpiarCodigo(b.codigo) }, { $set: { activo: b.accion === 'activar' } });
      return NextResponse.json({ ok: r.matchedCount === 1 });
    }
    case 'asignar': {
      const key = String(b.tenantKey || '').trim();
      const codigo = limpiarCodigo(b.codigo);
      if (codigo && !(await vend.findOne({ codigo }))) return NextResponse.json({ error: 'Ese vendedor no existe' }, { status: 404 });
      const r = await db.collection('loyalty_tenants').updateOne({ key }, codigo ? { $set: { vendedor: codigo } } : { $unset: { vendedor: '' } });
      invalidateLoyaltyTenantCache(key);
      return NextResponse.json({ ok: r.matchedCount === 1 });
    }
    default:
      return NextResponse.json({ error: 'acción desconocida' }, { status: 400 });
  }
}
