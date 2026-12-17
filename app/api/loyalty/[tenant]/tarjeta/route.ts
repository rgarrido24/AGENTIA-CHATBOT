import { NextResponse } from 'next/server';
import { getMongoDb } from '@/lib/mongodb';
import { requireTenantApi } from '@/lib/loyalty-session';
import { getLoyaltyTenant, invalidateLoyaltyTenantCache, loyaltyDocToConfig } from '@/lib/loyalty-tenants';
import { uploadPanelAttachment } from '@/lib/cloudinary-panel';
import { tenantRecompensa } from '@/lib/wallet-tenant';
import { actualizarDisenoClase } from '@/lib/wallet-class-admin';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ tenant: string }> };

/** GET: datos actuales de la tarjeta. */
export async function GET(_req: Request, ctx: Ctx) {
  const { tenant } = await ctx.params;
  const denied = await requireTenantApi(tenant);
  if (denied) return denied;
  const cfg = await getLoyaltyTenant(tenant);
  if (!cfg) return NextResponse.json({ error: 'Tenant inválido' }, { status: 404 });
  return NextResponse.json({
    nombre: cfg.nombre,
    logoUrl: cfg.logoUrl,
    color: cfg.colorPrimario,
    direccion: cfg.direccion ?? '',
    horario: cfg.horario ?? '',
    modelo: tenantRecompensa(cfg).modelo,
    meta: tenantRecompensa(cfg).parametro,
    bienvenida: cfg.bienvenida ?? { activa: false, cantidad: 0 },
  });
}

/** POST multipart: logo (archivo, opcional), color (#RRGGBB), direccion, horario. */
export async function POST(req: Request, ctx: Ctx) {
  try {
    const { tenant } = await ctx.params;
    const denied = await requireTenantApi(tenant);
    if (denied) return denied;
    const cfg = await getLoyaltyTenant(tenant);
    if (!cfg) return NextResponse.json({ error: 'Tenant inválido' }, { status: 404 });
    if (cfg.isDemo) return NextResponse.json({ error: 'No disponible en demos' }, { status: 403 });

    const form = await req.formData();
    const set: Record<string, unknown> = {};

    const color = String(form.get('color') ?? '').trim();
    if (color) {
      if (!/^#[0-9a-fA-F]{6}$/.test(color)) return NextResponse.json({ error: 'Color inválido' }, { status: 400 });
      set.colorPrimario = color.toUpperCase();
    }
    if (form.has('direccion')) set.direccion = String(form.get('direccion') ?? '').trim().slice(0, 160);
    if (form.has('horario')) set.horario = String(form.get('horario') ?? '').trim().slice(0, 120);

    if (form.has('bienvenidaActiva')) {
      const activa = String(form.get('bienvenidaActiva')) === '1';
      const max = tenantRecompensa(cfg).modelo === 'sellos' ? Math.max(1, tenantRecompensa(cfg).parametro - 1) : 100;
      const n = Math.min(max, Math.max(1, Math.round(Number(form.get('bienvenidaCantidad')) || 1)));
      set.bienvenida = { activa, cantidad: n };
    }

    const file = form.get('logo');
    if (file instanceof File && file.size > 0) {
      if (file.size > 4 * 1024 * 1024) return NextResponse.json({ error: 'El logo pesa más de 4 MB' }, { status: 400 });
      if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) return NextResponse.json({ error: 'Usa PNG, JPG o WebP' }, { status: 400 });
      const sharp = (await import('sharp')).default;
      const png = await sharp(Buffer.from(await file.arrayBuffer()))
        .rotate()
        .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer();
      const up = await uploadPanelAttachment(png, { folder: 'lealtad-logos', fileName: 'logo.png', mimeType: 'image/png' });
      set.logoUrl = up.url;
    }

    if (Object.keys(set).length === 0) return NextResponse.json({ error: 'Nada que guardar' }, { status: 400 });
    set.tarjetaEditadaAt = new Date();

    const col = (await getMongoDb()).collection('loyalty_tenants');
    const antes = await col.findOne({ key: cfg.id });
    // Si el negocio tenía un logo de Wallet aparte, se mantiene alineado con el logo nuevo.
    if (set.logoUrl && antes?.walletLogoUrl) set.walletLogoUrl = set.logoUrl;
    await col.updateOne({ key: cfg.id }, { $set: set });
    invalidateLoyaltyTenantCache(cfg.id);

    const despues = await col.findOne({ key: cfg.id });
    let wallet: { ok: boolean; detalle?: string } = { ok: false };
    try {
      wallet = await actualizarDisenoClase(loyaltyDocToConfig(despues as Record<string, unknown>));
      if (!wallet.ok) console.warn(`[tarjeta:${cfg.id}] wallet:`, wallet.detalle);
    } catch (e) {
      console.warn(`[tarjeta:${cfg.id}] wallet`, e instanceof Error ? e.message : e);
    }

    return NextResponse.json({
      ok: true,
      wallet: wallet.ok,
      logoUrl: despues?.logoUrl ?? '',
      color: despues?.colorPrimario ?? '',
    });
  } catch (e) {
    console.error('[api/loyalty/tarjeta]', e);
    return NextResponse.json({ error: 'No se pudo guardar' }, { status: 500 });
  }
}
