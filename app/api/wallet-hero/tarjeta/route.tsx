/* eslint-disable @next/next/no-img-element */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ImageResponse } from 'next/og';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/wallet-hero/tarjeta?m=sellos|puntos|cashback&n=6&meta=10&c=2E7D32&p=Café%20gratis
 * El hero (1032×336) de la tarjeta de Google Wallet con el avance del cliente. Todo viene en la URL (sin base de
 * datos): cada estado es una URL distinta y se guarda en caché para siempre.
 */
const W = 1032;
const H = 336;

let fuentes: Promise<[ArrayBuffer, ArrayBuffer]> | null = null;
function cargarFuentes() {
  const leer = (f: string) =>
    readFile(path.join(process.cwd(), 'public', 'wallet-fonts', f)).then((b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  fuentes ??= Promise.all([leer('Geist-Bold.ttf'), leer('Geist-SemiBold.ttf')]);
  fuentes.catch(() => (fuentes = null));
  return fuentes;
}

function rgb(hex: string): [number, number, number] {
  const h = /^[0-9a-fA-F]{6}$/.test(hex) ? hex : '2E7D32';
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
const css = ([r, g, b]: [number, number, number], a = 1) => `rgba(${r},${g},${b},${a})`;
const mezcla = (c: [number, number, number], o: [number, number, number], u: number): [number, number, number] =>
  [0, 1, 2].map((i) => Math.round(c[i] + (o[i] - c[i]) * u)) as [number, number, number];
const luz = ([r, g, b]: [number, number, number]) => (0.299 * r + 0.587 * g + 0.114 * b) / 255;

const fmt = (x: number, dec = 0) => x.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });

function Palomita({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24">
      <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke={color} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function Regalo({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24">
      <path d="M4 11h16v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-9z M3 7h18v4H3z M12 7v14" fill="none" stroke={color} strokeWidth={1.9} strokeLinejoin="round" />
      <path d="M12 7c-1.5-3-5-3.5-5-1.2C7 7 9.5 7 12 7c2.5 0 5 0 5-1.2C17 3.5 13.5 4 12 7z" fill="none" stroke={color} strokeWidth={1.9} strokeLinejoin="round" />
    </svg>
  );
}

/** Dibuja la imagen completa antes de responder: si algo falla, el error se ve en la respuesta y en los logs. */
export async function GET(req: Request) {
  try {
    const png = await (await dibujar(req)).arrayBuffer();
    return new Response(png, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable' } });
  } catch (e) {
    console.error('[wallet-hero/tarjeta]', e);
    return new Response(`wallet-hero error: ${e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e)}`.slice(0, 1500), {
      status: 500,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
}

async function dibujar(req: Request) {
  const q = new URL(req.url).searchParams;
  const modelo = q.get('m') === 'puntos' ? 'puntos' : q.get('m') === 'cashback' ? 'cashback' : 'sellos';
  const n = Math.max(0, Number(q.get('n')) || 0);
  const meta = Math.max(1, Number(q.get('meta')) || 10);
  const premio = (q.get('p') || '').replace(/[\u0000-\u001f]/g, '').slice(0, 40);
  const color = rgb(q.get('c') || '');

  // Fondo: el color del negocio, con un degradado hacia más oscuro. Texto blanco salvo en colores muy claros.
  const claro = luz(color) > 0.68;
  const tinta = claro ? '#14201A' : '#FFFFFF';
  const tinta2 = claro ? 'rgba(20,32,26,0.72)' : 'rgba(255,255,255,0.82)';
  const oscuro = mezcla(color, [0, 0, 0], 0.38);
  const brillo = mezcla(color, [255, 255, 255], 0.18);

  let cuerpo: React.ReactElement;

  if (modelo === 'sellos') {
    const total = Math.min(12, Math.max(2, Math.round(meta)));
    const llevas = Math.min(total, Math.round(n));
    const filas = total <= 6 ? 1 : 2;
    const porFila = Math.ceil(total / filas);
    const d = filas === 1 ? 86 : 74;
    const gap = filas === 1 ? 18 : 14;
    const listo = llevas >= total;
    const faltan = total - llevas;
    const sello = (i: number) => {
      const lleno = i < llevas;
      const esPremio = i === total - 1;
      return (
        <div
          key={i}
          style={{
            width: d, height: d, borderRadius: d, display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: lleno ? (esPremio ? '#FFD54A' : '#FFFFFF') : css(claro ? [0, 0, 0] : [255, 255, 255], 0.12),
            border: lleno ? 'none' : `3px ${esPremio ? 'dashed' : 'solid'} ${claro ? 'rgba(20,32,26,0.35)' : 'rgba(255,255,255,0.55)'}`,
            boxShadow: lleno ? '0 6px 16px rgba(0,0,0,0.28)' : 'none',
          }}
        >
          {esPremio ? (
            <Regalo size={d * 0.5} color={lleno ? '#7A4B00' : tinta2} />
          ) : lleno ? (
            <Palomita size={d * 0.56} color={css(claro ? oscuro : color)} />
          ) : (
            <span style={{ fontSize: d * 0.34, color: tinta2, fontWeight: 600 }}>{i + 1}</span>
          )}
        </div>
      );
    };
    cuerpo = (
      <div style={{ display: 'flex', width: '100%', height: '100%', alignItems: 'center', padding: '0 56px', gap: 44 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap }}>
          {Array.from({ length: filas }, (_, f) => (
            <div key={f} style={{ display: 'flex', gap }}>
              {Array.from({ length: Math.min(porFila, total - f * porFila) }, (_, j) => sello(f * porFila + j))}
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, alignItems: 'flex-end', textAlign: 'right' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', color: tinta, fontWeight: 700 }}>
            <span style={{ fontSize: 96, lineHeight: 1 }}>{llevas}</span>
            <span style={{ fontSize: 46, opacity: 0.75 }}>/{total}</span>
          </div>
          <span style={{ fontSize: 28, color: tinta, fontWeight: 700, marginTop: 10 }}>
            {listo ? '¡Premio listo!' : `Te ${faltan === 1 ? 'falta 1' : `faltan ${faltan}`}`}
          </span>
          <span style={{ fontSize: 22, color: tinta2, fontWeight: 600, marginTop: 4, maxWidth: 260 }}>
            {listo ? 'Muéstralo en la caja' : premio ? `para ${premio}` : 'para tu premio'}
          </span>
        </div>
      </div>
    );
  } else if (modelo === 'puntos') {
    const enCiclo = n % meta;
    const listo = n > 0 && enCiclo === 0;
    const avance = listo ? 1 : enCiclo / meta;
    const faltan = Math.max(0, meta - enCiclo);
    cuerpo = (
      <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', justifyContent: 'center', padding: '0 60px' }}>
        <span style={{ fontSize: 24, color: tinta2, fontWeight: 600, letterSpacing: 2 }}>TUS PUNTOS</span>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 14, color: tinta, fontWeight: 700 }}>
          <span style={{ fontSize: 112, lineHeight: 1.05 }}>{fmt(n, n % 1 ? 1 : 0)}</span>
          <span style={{ fontSize: 40, opacity: 0.8 }}>pts</span>
        </div>
        <div style={{ display: 'flex', width: '100%', height: 26, borderRadius: 26, marginTop: 18, background: css(claro ? [0, 0, 0] : [255, 255, 255], 0.18) }}>
          <div style={{ display: 'flex', width: `${Math.max(4, avance * 100)}%`, height: '100%', borderRadius: 26, background: listo ? '#FFD54A' : '#FFFFFF', boxShadow: '0 4px 14px rgba(0,0,0,0.25)' }} />
        </div>
        <span style={{ fontSize: 24, color: tinta, fontWeight: 700, marginTop: 14 }}>
          {listo ? '¡Ya tienes tu premio! Muéstralo en la caja' : `Te faltan ${fmt(faltan, faltan % 1 ? 1 : 0)} puntos ${premio ? `para ${premio}` : 'para tu premio'}`}
        </span>
      </div>
    );
  } else {
    cuerpo = (
      <div style={{ display: 'flex', width: '100%', height: '100%', alignItems: 'center', padding: '0 60px', gap: 40 }}>
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
          <span style={{ fontSize: 24, color: tinta2, fontWeight: 600, letterSpacing: 2 }}>SALDO A FAVOR</span>
          <span style={{ fontSize: 120, color: tinta, fontWeight: 700, lineHeight: 1.05 }}>${fmt(n, 2)}</span>
          <span style={{ fontSize: 24, color: tinta2, fontWeight: 600, marginTop: 6 }}>Úsalo como pago en tu próxima visita</span>
        </div>
        <div
          style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: 200, height: 200, borderRadius: 200,
            background: '#FFFFFF', boxShadow: '0 10px 26px rgba(0,0,0,0.3)',
          }}
        >
          <span style={{ fontSize: 76, fontWeight: 700, color: css(oscuro), lineHeight: 1 }}>{fmt(meta, meta % 1 ? 1 : 0)}%</span>
          <span style={{ fontSize: 22, fontWeight: 600, color: css(oscuro), marginTop: 4 }}>de regreso</span>
        </div>
      </div>
    );
  }

  const [bold, semi] = await cargarFuentes();
  return new ImageResponse(
    (
      <div
        style={{
          width: W, height: H, display: 'flex', position: 'relative', fontFamily: 'Geist',
          background: `linear-gradient(120deg, ${css(brillo)} 0%, ${css(color)} 45%, ${css(oscuro)} 100%)`,
        }}
      >
        <div style={{ position: 'absolute', right: -120, top: -160, width: 460, height: 460, borderRadius: 460, background: 'rgba(255,255,255,0.08)', display: 'flex' }} />
        <div style={{ position: 'absolute', left: -90, bottom: -200, width: 380, height: 380, borderRadius: 380, background: 'rgba(0,0,0,0.10)', display: 'flex' }} />
        {cuerpo}
      </div>
    ),
    {
      width: W,
      height: H,
      fonts: [
        { name: 'Geist', data: bold, weight: 700, style: 'normal' },
        { name: 'Geist', data: semi, weight: 600, style: 'normal' },
      ],
      headers: { 'Cache-Control': 'public, max-age=31536000, immutable' },
    },
  );
}
