import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { getLoyaltyTenant } from '@/lib/loyalty-tenants';
import { tenantBienvenida, tenantCashbackPct, tenantRecompensa } from '@/lib/wallet-tenant';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ tenant: string }> };

function publicOrigin(req: NextRequest): string {
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? 'localhost:3010';
  const defaultProto = /localhost|127\.0\.0\.1/i.test(host) ? 'http' : 'https';
  return `${req.headers.get('x-forwarded-proto') ?? defaultProto}://${host}`;
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const colorOk = (c: string | undefined, def: string) => (c && /^#[0-9a-fA-F]{6}$/.test(c) ? c : def);

/** Cartel tamaño carta para el mostrador: público (solo lleva el QR de registro), listo para imprimir o guardar en PDF. */
export async function GET(req: NextRequest, ctx: Ctx) {
  const { tenant } = await ctx.params;
  const cfg = await getLoyaltyTenant(tenant);
  if (!cfg) return NextResponse.json({ error: 'Negocio no encontrado' }, { status: 404 });

  const altaUrl = `${publicOrigin(req)}${cfg.basePath}/alta`;
  const qr = await QRCode.toDataURL(altaUrl, { width: 900, margin: 1, errorCorrectionLevel: 'M' });
  const primary = colorOk(cfg.colorPrimario, '#1E2340');
  const accent = colorOk(cfg.colorAcento, '#F2C14E');
  const rec = tenantRecompensa(cfg);
  const sellos = rec.modelo === 'sellos';
  const bono = tenantBienvenida(cfg);
  const premio = cfg.premio?.trim();
  const unidad = sellos ? (bono === 1 ? 'sello' : 'sellos') : bono === 1 ? 'punto' : 'puntos';

  const titulo = bono > 0 ? `Escanea y llévate ${bono} ${unidad} de regalo` : 'Escanea y llévate tu tarjeta de lealtad';
  const promesa = sellos
    ? `Junta ${rec.parametro} sellos y llévate ${premio || 'tu premio'}`
    : `Te regresamos el ${tenantCashbackPct(cfg)}% de cada compra para tu próxima visita`;

  const html = `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Cartel · ${esc(cfg.nombre)}</title>
<style>
  @page { size: letter portrait; margin: 0 }
  * { box-sizing: border-box; margin: 0; padding: 0 }
  body { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; background: #e9e9ee; color: #111 }
  .hoja { width: 8.5in; min-height: 11in; margin: 24px auto; background: #fff; display: flex; flex-direction: column; box-shadow: 0 4px 30px rgba(0,0,0,.15) }
  .top { background: ${primary}; color: #fff; padding: .55in .6in .5in; text-align: center }
  .logo { height: 1.1in; max-width: 3in; object-fit: contain; background: #fff; border-radius: 18px; padding: 8px; margin-bottom: .2in }
  .nombre { font-size: 26pt; font-weight: 900; letter-spacing: -.5px }
  .titulo { font-size: 38pt; font-weight: 900; line-height: 1.05; margin-top: .25in; letter-spacing: -1px }
  .titulo b { color: ${accent} }
  .centro { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: .35in .6in .2in }
  .qr { width: 4.3in; height: 4.3in; border: 10px solid ${primary}; border-radius: 28px; padding: 10px }
  .camara { margin-top: .18in; font-size: 17pt; font-weight: 800; color: ${primary} }
  .promesa { margin-top: .12in; font-size: 19pt; font-weight: 700; text-align: center }
  .pasos { display: flex; gap: .25in; padding: .3in .6in .45in }
  .paso { flex: 1; text-align: center; font-size: 13pt; font-weight: 600; line-height: 1.25 }
  .num { width: .55in; height: .55in; border-radius: 50%; background: ${accent}; color: #111; font-size: 20pt; font-weight: 900; display: flex; align-items: center; justify-content: center; margin: 0 auto .1in }
  .pie { text-align: center; font-size: 11pt; color: #666; padding-bottom: .3in }
  .barra { position: sticky; top: 0; background: #111; color: #fff; padding: 12px; text-align: center; font-size: 15px }
  .barra button { background: ${accent}; color: #111; border: 0; border-radius: 10px; padding: 12px 22px; font-size: 16px; font-weight: 800; cursor: pointer }
  @media print { body { background: #fff } .barra { display: none } .hoja { margin: 0; box-shadow: none; height: 11in }
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact } }
</style></head>
<body>
<div class="barra"><button onclick="window.print()">🖨️ Imprimir o guardar en PDF</button></div>
<div class="hoja">
  <div class="top">
    ${cfg.logoUrl ? `<img class="logo" src="${esc(cfg.logoUrl)}" alt="" onerror="this.remove()">` : ''}
    <div class="nombre">${esc(cfg.nombre)}</div>
    <div class="titulo">${esc(titulo).replace(/de regalo$/, '<b>de regalo</b>')}</div>
  </div>
  <div class="centro">
    <img class="qr" src="${qr}" alt="QR de registro">
    <div class="camara">📷 Abre la cámara de tu celular y apunta aquí</div>
    <div class="promesa">${esc(promesa)}</div>
  </div>
  <div class="pasos">
    <div class="paso"><div class="num">1</div>Escanea el código</div>
    <div class="paso"><div class="num">2</div>Pon tu nombre y WhatsApp</div>
    <div class="paso"><div class="num">3</div>Muestra tu tarjeta al pagar y junta</div>
  </div>
  <div class="pie">Sin descargar apps · Gratis · Funciona en cualquier celular</div>
</div>
</body></html>`;

  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
