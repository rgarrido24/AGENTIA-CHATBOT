'use client';

import { useEffect, useRef, useState } from 'react';

function luminancia(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

const COLORES = ['#123B2A', '#5B2333', '#1D3557', '#7A4A12', '#232323', '#6D2E46', '#B3261E', '#0B6E4F', '#6B3FA0', '#C2410C'];

export function TarjetaForm({ tenantId }: { tenantId: string }) {
  const [nombre, setNombre] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [color, setColor] = useState('#123B2A');
  const [direccion, setDireccion] = useState('');
  const [horario, setHorario] = useState('');
  const [modelo, setModelo] = useState('sellos');
  const [meta, setMeta] = useState(10);
  const [bvActiva, setBvActiva] = useState(false);
  const [bvCant, setBvCant] = useState(1);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [estado, setEstado] = useState('');
  const [guardando, setGuardando] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch(`/api/loyalty/${tenantId}/tarjeta`)
      .then((r) => r.json())
      .then((j) => {
        if (j.error) return;
        setNombre(j.nombre ?? '');
        setLogoUrl(j.logoUrl ?? '');
        setColor(/^#[0-9a-fA-F]{6}$/.test(j.color) ? j.color : '#123B2A');
        setDireccion(j.direccion ?? '');
        setHorario(j.horario ?? '');
        setModelo(j.modelo ?? 'sellos');
        setMeta(Number(j.meta) || 10);
        setBvActiva(Boolean(j.bienvenida?.activa));
        setBvCant(Number(j.bienvenida?.cantidad) || 1);
      })
      .catch(() => {});
  }, [tenantId]);

  useEffect(() => {
    if (!archivo) { setPreview(''); return; }
    const u = URL.createObjectURL(archivo);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [archivo]);

  async function guardar() {
    setGuardando(true);
    setEstado('Guardando…');
    try {
      const fd = new FormData();
      fd.set('color', color);
      fd.set('direccion', direccion);
      fd.set('horario', horario);
      fd.set('bienvenidaActiva', bvActiva ? '1' : '0');
      fd.set('bienvenidaCantidad', String(bvCant));
      if (archivo) fd.set('logo', archivo);
      const r = await fetch(`/api/loyalty/${tenantId}/tarjeta`, { method: 'POST', body: fd });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Error');
      if (j.logoUrl) setLogoUrl(j.logoUrl);
      setArchivo(null);
      if (fileRef.current) fileRef.current.value = '';
      setEstado(
        j.wallet
          ? '✅ Listo. Tu tarjeta de Google Wallet se actualiza sola en unos minutos.'
          : '✅ Guardado. La tarjeta de Wallet puede tardar en reflejarlo; si no cambia, avísanos por WhatsApp.',
      );
      // El encabezado del panel toma color y logo al recargar.
      setTimeout(() => window.location.reload(), 1800);
    } catch (e) {
      setEstado(e instanceof Error ? e.message : 'No se pudo guardar');
      setGuardando(false);
    }
  }

  const input =
    'w-full rounded-lg border border-white/15 bg-white/[0.06] px-3 py-2.5 text-sm text-white outline-none placeholder:text-white/30 focus:border-white/40';
  const label = 'mb-1 block text-[11px] font-semibold uppercase tracking-widest text-white/50';
  const claro = luminancia(color) > 0.7;
  const logoMostrar = preview || logoUrl;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-bold">Mi tarjeta</h1>
        <p className="mt-1 text-sm text-white/55">
          Cambia el logo y el color de tu tarjeta de lealtad. Tus clientes ven el cambio en su Google Wallet.
        </p>
      </div>

      <div className="rounded-2xl p-5 shadow-lg" style={{ backgroundColor: color }}>
        <div className="flex items-center gap-3">
          <div className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-full bg-white/90">
            {logoMostrar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logoMostrar} alt="Logo" className="h-full w-full object-contain" />
            ) : (
              <span className="text-xl font-bold text-black/60">{nombre.charAt(0).toUpperCase() || '?'}</span>
            )}
          </div>
          <div>
            <p className="text-base font-bold text-white">{nombre || 'Tu negocio'}</p>
            <p className="text-xs text-white/70">Tarjeta de lealtad</p>
          </div>
        </div>
      </div>

      <div className="grid gap-5 rounded-2xl border border-white/10 bg-white/[0.04] p-5">
        <div>
          <label className={label}>Logo (PNG, JPG o WebP; mejor si es cuadrado)</label>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="text-sm text-white/70" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
          {!logoUrl && !archivo ? <p className="mt-1 text-xs text-white/45">Aún no tienes logo: tu tarjeta muestra la inicial de tu negocio.</p> : null}
        </div>

        <div>
          <label className={label}>Color de la tarjeta</label>
          <div className="flex flex-wrap items-center gap-2.5">
            {COLORES.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={c}
                onClick={() => setColor(c)}
                className="h-10 w-10 rounded-full border-2"
                style={{ backgroundColor: c, borderColor: color.toLowerCase() === c.toLowerCase() ? '#fff' : 'rgba(255,255,255,.2)' }}
              />
            ))}
            <label
              className="relative h-10 w-10 cursor-pointer overflow-hidden rounded-full border-2 border-white/30"
              style={{ background: 'conic-gradient(#ff3b30,#ffcc00,#34c759,#00c7be,#0a84ff,#bf5af2,#ff3b30)' }}
              title="Cualquier color de la paleta"
            >
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                aria-label="Elegir otro color"
                className="absolute -inset-2 h-[calc(100%+16px)] w-[calc(100%+16px)] cursor-pointer opacity-0"
              />
            </label>
          </div>
          <p className="mt-2 text-xs text-white/45">
            {claro ? 'Ese color es muy claro: el texto de la tarjeta podría no leerse bien. Mejor uno más oscuro.' : 'Toca el círculo de colores para elegir cualquier otro.'}
          </p>
        </div>

        <div>
          <label className={label}>Dirección (aparece en la tarjeta)</label>
          <input className={input} maxLength={160} value={direccion} placeholder="Calle, número, colonia" onChange={(e) => setDireccion(e.target.value)} />
        </div>
        <div>
          <label className={label}>Horario (aparece en la tarjeta)</label>
          <input className={input} maxLength={120} value={horario} placeholder="Lun a Sáb 9:00–20:00" onChange={(e) => setHorario(e.target.value)} />
        </div>

        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
          <label className="flex cursor-pointer items-center gap-3 text-sm font-semibold">
            <input type="checkbox" className="h-5 w-5" checked={bvActiva} onChange={(e) => setBvActiva(e.target.checked)} />
            🎁 Bono de bienvenida para clientes nuevos
          </label>
          <p className="mt-1 text-xs text-white/50">
            Al registrar a un cliente nuevo le damos de inicio {modelo === 'sellos' ? 'sellos' : 'puntos'}. En caja tú decides, cliente por cliente, si se lo das o no.
          </p>
          {bvActiva ? (
            <div className="mt-3 flex items-center gap-2 text-sm">
              <span>Dar</span>
              <input
                type="number"
                min={1}
                max={modelo === 'sellos' ? Math.max(1, meta - 1) : 100}
                value={bvCant}
                onChange={(e) => setBvCant(Number(e.target.value))}
                className="w-20 rounded-lg border border-white/15 bg-white/[0.06] px-2 py-1.5 text-white outline-none"
              />
              <span>{modelo === 'sellos' ? `sello(s) de ${meta}` : 'puntos'}</span>
            </div>
          ) : null}
        </div>

        <button type="button" disabled={guardando} onClick={() => void guardar()} className="rounded-xl bg-white px-4 py-3 text-sm font-bold text-black disabled:opacity-60">
          Guardar cambios
        </button>
        {estado ? <p className="text-center text-sm text-white/70">{estado}</p> : null}
      </div>
    </div>
  );
}
