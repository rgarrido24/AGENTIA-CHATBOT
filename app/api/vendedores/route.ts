import { NextResponse } from 'next/server';
import { crearVendedor, enviarBienvenida, linkVendedor, panelVendedor } from '@/lib/lealtad-vendedores';
import { notifyOwner } from '@/lib/loyalty-security';

export const dynamic = 'force-dynamic';

const hits = new Map<string, { n: number; reset: number }>();
function limited(ip: string): boolean {
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || h.reset < now) {
    hits.set(ip, { n: 1, reset: now + 60 * 60 * 1000 });
    return false;
  }
  h.n += 1;
  return h.n > 5;
}
const clean = (v: unknown, max = 80) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);

/** POST /api/vendedores { nombre, whatsapp, ciudad } — alta de vendedor: regresa su link y su panel. */
export async function POST(req: Request) {
  try {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'x';
    if (limited(ip)) return NextResponse.json({ error: 'Demasiados intentos, espera un rato.' }, { status: 429 });
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const nombre = clean(b.nombre);
    const whatsapp = clean(b.whatsapp, 20).replace(/\D/g, '');
    if (nombre.length < 3 || whatsapp.length < 10) {
      return NextResponse.json({ error: 'Escribe tu nombre y tu WhatsApp de 10 dígitos.' }, { status: 400 });
    }
    const { vendedor, nuevo } = await crearVendedor({ nombre, whatsapp, ciudad: clean(b.ciudad, 60) });
    if (nuevo) {
      const enviado = await enviarBienvenida(vendedor);
      await notifyOwner(
        `🧑‍💼 Nuevo vendedor: ${vendedor.nombre} (${vendedor.ciudad || 'sin ciudad'}) · WhatsApp ${vendedor.whatsapp} · link ${linkVendedor(vendedor.codigo)}` +
          (enviado ? '' : '\n⚠️ No se le pudo mandar su link por WhatsApp.'),
      );
    }
    // Si ya existía, no se enseña su panel aquí (solo se reenvía por WhatsApp a su número).
    if (!nuevo) {
      await enviarBienvenida(vendedor);
      return NextResponse.json({ ok: true, yaExistia: true });
    }
    return NextResponse.json({ ok: true, link: linkVendedor(vendedor.codigo), panel: panelVendedor(vendedor.token) });
  } catch (e) {
    console.error('[api/vendedores]', e);
    return NextResponse.json({ error: 'Error del servidor. Intenta de nuevo.' }, { status: 500 });
  }
}
