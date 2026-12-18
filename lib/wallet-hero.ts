/**
 * La imagen grande (hero, 1032×336) de cada tarjeta en Google Wallet, con el avance del cliente:
 * sellos marcados, barra de puntos o saldo de cashback. La dibuja /api/wallet-hero/tarjeta y su URL lleva todo el
 * estado, así que cambia (y Google la vuelve a pedir) cada vez que cambia el avance.
 */
import type { TenantConfig } from '@/lib/wallet-tenant';
import { tenantRecompensa, tenantRewardMeta } from '@/lib/wallet-tenant';

const VERSION = '1';

function base(): string {
  return (process.env.PUBLIC_BASE_URL || 'https://agentia.software').replace(/\/$/, '');
}

/** Lo que muestra la tarjeta: el modelo, cuánto lleva y hacia qué va. */
export function estadoTarjeta(cfg: TenantConfig, saldo: number) {
  const rec = tenantRecompensa(cfg);
  const meta = tenantRewardMeta(cfg);
  const n = Math.max(0, Number(saldo) || 0);
  if (rec.modelo === 'sellos') {
    const m = Math.min(12, Math.max(2, Math.round(meta)));
    const r = Math.round(n);
    const pos = r > 0 && r % m === 0 ? m : r % m;
    return { modelo: 'sellos' as const, n: pos, meta: m };
  }
  if (rec.modelo === 'puntos') return { modelo: 'puntos' as const, n: Math.round(n * 10) / 10, meta };
  return { modelo: 'cashback' as const, n: Math.round(n * 100) / 100, meta: rec.parametro };
}

/** URL del hero del cliente, o null si el negocio usa otra imagen (tarro por visitas). */
export function heroTarjetaUrl(cfg: TenantConfig, saldo: number): string | null {
  if (cfg.tarroHero) return null;
  const e = estadoTarjeta(cfg, saldo);
  const q = new URLSearchParams({
    m: e.modelo,
    n: String(e.n),
    meta: String(e.meta),
    c: cfg.colorPrimario.replace('#', ''),
    v: VERSION,
  });
  if (cfg.premio) q.set('p', cfg.premio.slice(0, 40));
  return `${base()}/api/wallet-hero/tarjeta?${q.toString()}`;
}

export function heroTarjetaImagen(cfg: TenantConfig, saldo: number) {
  const uri = heroTarjetaUrl(cfg, saldo);
  if (!uri) return null;
  const e = estadoTarjeta(cfg, saldo);
  const texto =
    e.modelo === 'sellos' ? `Llevas ${e.n} de ${e.meta} sellos` : e.modelo === 'puntos' ? `Tienes ${e.n} puntos` : `Tu saldo a favor: $${e.n.toFixed(2)}`;
  return { sourceUri: { uri }, contentDescription: { defaultValue: { language: 'es', value: texto } } };
}
