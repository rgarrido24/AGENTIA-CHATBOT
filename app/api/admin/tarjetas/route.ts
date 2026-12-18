import { NextResponse } from 'next/server';
import { getMongoDb } from '@/lib/mongodb';
import { loyaltyDocToConfig } from '@/lib/loyalty-tenants';
import { tenantRecompensa, tenantRewardMeta, comoAcumularCopy, type TenantConfig } from '@/lib/wallet-tenant';
import { heroTarjetaUrl } from '@/lib/wallet-hero';

export const dynamic = 'force-dynamic';

/** Hero que ve un cliente con ese saldo (el tarro propio o la imagen de avance). */
function heroDe(cfg: TenantConfig, saldo: number): string | null {
  if (cfg.tarroHero) {
    const meta = cfg.visitasMes ? 6 : tenantRecompensa(cfg).parametro;
    const b = Math.max(0, Math.round(saldo));
    const pos = cfg.visitasMes ? Math.min(6, b) : b > 0 && b % meta === 0 ? meta : b % meta;
    return `${cfg.tarroHero}${pos}-${meta}.png?v=1`;
  }
  return heroTarjetaUrl(cfg, saldo);
}

function ocultarTel(t: unknown): string {
  const d = String(t ?? '').replace(/\D/g, '');
  return d.length >= 4 ? `••• ${d.slice(-4)}` : '—';
}

/** GET: cada negocio con su tarjeta (diseño, avance de ejemplo) y la de sus clientes más recientes. */
export async function GET() {
  const db = await getMongoDb();
  const docs = await db
    .collection('loyalty_tenants')
    .find({ isDemo: { $ne: true }, plan: { $ne: 'demo' }, desactivadoTotal: { $ne: true } })
    .sort({ createdAt: -1 })
    .limit(150)
    .toArray();

  const negocios = await Promise.all(
    docs.map(async (doc) => {
      const cfg = loyaltyDocToConfig(doc as Record<string, unknown>);
      const rec = tenantRecompensa(cfg);
      const meta = cfg.visitasMes ? 6 : tenantRewardMeta(cfg);
      let clientes: { nombre: string; tel: string; saldo: number; hero: string | null; ultimaVisita: string | null }[] = [];
      let total = 0;
      try {
        const col = db.collection(cfg.collection);
        total = await col.estimatedDocumentCount();
        const cs = await col
          .find({})
          .project({ nombre: 1, telefono: 1, puntos: 1, ultimaVisita: 1 })
          .sort({ ultimaVisita: -1 })
          .limit(6)
          .toArray();
        clientes = cs.map((c) => {
          const saldo = Math.max(0, Number(c.puntos) || 0);
          return {
            nombre: String(c.nombre || 'Cliente'),
            tel: ocultarTel(c.telefono),
            saldo,
            hero: heroDe(cfg, saldo),
            ultimaVisita: c.ultimaVisita ? String(c.ultimaVisita) : null,
          };
        });
      } catch {
        /* colección sin clientes */
      }
      const ejemplos = (rec.modelo === 'sellos' || cfg.visitasMes ? [0, Math.ceil(meta / 2), meta] : rec.modelo === 'puntos' ? [0, meta / 2, meta] : [0, 48.5, 230])
        .map((n) => ({ saldo: n, hero: heroDe(cfg, n) }));
      const avisos: string[] = [];
      if (!cfg.logoUrl && !cfg.walletLogoUrl) avisos.push('Sin logo');
      if (rec.modelo === 'sellos' && !cfg.premio && !cfg.tarroHero) avisos.push('Sin premio escrito (dice «para tu premio»)');
      if (!cfg.direccion) avisos.push('Sin dirección');
      return {
        key: cfg.id,
        nombre: cfg.nombre,
        logo: cfg.walletLogoUrl || cfg.logoUrl || '',
        color: cfg.colorPrimario,
        modelo: cfg.visitasMes ? 'visitas' : rec.modelo,
        parametro: rec.parametro,
        meta,
        premio: cfg.premio || '',
        tarro: !!cfg.tarroHero,
        comoAcumular: comoAcumularCopy(cfg),
        plan: String(doc.plan || ''),
        estado: String(doc.estadoSuscripcion || ''),
        vendedor: doc.vendedor ? String(doc.vendedor) : null,
        totalClientes: total,
        clientes,
        ejemplos,
        avisos,
        // Para simular cualquier avance desde el panel sin volver a pedir datos.
        heroBase: cfg.tarroHero ? null : heroTarjetaUrl(cfg, 0),
      };
    }),
  );
  return NextResponse.json({ negocios });
}
