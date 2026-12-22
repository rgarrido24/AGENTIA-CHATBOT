'use client';

/* eslint-disable @next/next/no-img-element */
import { useEffect, useMemo, useState } from 'react';

type Cliente = { nombre: string; tel: string; saldo: number; hero: string | null; ultimaVisita: string | null };
type Negocio = {
  key: string; nombre: string; logo: string; color: string; modelo: 'sellos' | 'puntos' | 'cashback' | 'visitas';
  parametro: number; meta: number; premio: string; tarro: boolean; comoAcumular: string; plan: string; estado: string;
  vendedor: string | null; totalClientes: number; clientes: Cliente[]; ejemplos: { saldo: number; hero: string | null }[];
  avisos: string[]; heroBase: string | null;
};

const btn = 'rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-semibold hover:bg-white/10';

function claro(hex: string) {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.68;
}

function valorPuntos(n: Negocio, saldo: number) {
  if (n.modelo === 'sellos' || n.modelo === 'visitas') return { label: n.modelo === 'visitas' || n.tarro ? 'Visitas' : 'Sellos', valor: String(Math.round(saldo)) };
  return { label: 'Puntos', valor: (Math.round(saldo * 10) / 10).toFixed(1) };
}

/** Imita el frente de una tarjeta de lealtad en Google Wallet: logo, nombre, saldo, QR y la imagen de abajo. */
function TarjetaWallet({ n, nombreCliente, saldo, hero }: { n: Negocio; nombreCliente: string; saldo: number; hero: string | null }) {
  const tinta = claro(n.color) ? '#1b1b1b' : '#ffffff';
  const p = valorPuntos(n, saldo);
  const [heroOk, setHeroOk] = useState(true);
  useEffect(() => setHeroOk(true), [hero]);
  return (
    <div className="w-full max-w-[340px] overflow-hidden rounded-[22px] shadow-xl" style={{ background: n.color, color: tinta }}>
      <div className="flex items-center gap-2.5 px-4 pt-4">
        {n.logo ? (
          <img src={n.logo} alt="" className="h-9 w-9 rounded-full bg-white object-cover" />
        ) : (
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-red-500 text-[9px] font-bold text-white">SIN LOGO</div>
        )}
        <span className="truncate text-sm font-medium opacity-90">{n.nombre}</span>
      </div>
      <div className="px-4 pt-3 text-[22px] font-normal leading-tight">Lealtad {n.nombre}</div>
      <div className="flex gap-6 px-4 pt-3 text-xs">
        <div>
          <div className="opacity-70">{p.label}</div>
          <div className="text-base font-medium">{p.valor}</div>
        </div>
        {(n.modelo === 'puntos' || n.modelo === 'cashback') && (
          <div>
            <div className="opacity-70">Saldo a favor</div>
            <div className="text-base font-medium">MX${saldo.toFixed(2)}</div>
          </div>
        )}
        <div className="min-w-0">
          <div className="opacity-70">Cliente</div>
          <div className="truncate text-base font-medium">{nombreCliente}</div>
        </div>
      </div>
      <div className="flex justify-center py-4">
        <div className="rounded-xl bg-white p-2.5">
          <div
            className="h-24 w-24"
            style={{
              backgroundImage:
                'repeating-linear-gradient(0deg,#111 0 6px,transparent 6px 12px),repeating-linear-gradient(90deg,#111 0 6px,transparent 6px 12px)',
              opacity: 0.85,
            }}
          />
        </div>
      </div>
      {hero && heroOk ? (
        <img src={hero} alt="" className="block aspect-[1032/336] w-full object-cover" onError={() => setHeroOk(false)} />
      ) : (
        <div className="flex aspect-[1032/336] w-full items-center justify-center bg-black/30 text-xs font-semibold text-red-200">
          {hero ? '⚠️ La imagen no cargó' : 'Sin imagen de avance'}
        </div>
      )}
    </div>
  );
}

function heroSimulado(n: Negocio, saldo: number) {
  if (!n.heroBase) return n.ejemplos.find((e) => e.saldo === saldo)?.hero ?? n.ejemplos[0]?.hero ?? null;
  const u = new URL(n.heroBase);
  u.searchParams.set('n', String(saldo));
  return u.toString();
}

function TarjetaNegocio({ n }: { n: Negocio }) {
  const max = n.modelo === 'cashback' ? 500 : n.meta;
  const [saldo, setSaldo] = useState(n.modelo === 'cashback' ? 48.5 : Math.ceil(n.meta / 2));
  const [verCliente, setVerCliente] = useState<number | null>(null);
  const c = verCliente !== null ? n.clientes[verCliente] : null;
  const modeloTxt =
    n.modelo === 'sellos' ? `${n.parametro} sellos` : n.modelo === 'puntos' ? `${n.parametro} pts por $100` : n.modelo === 'cashback' ? `${n.parametro}% cashback` : '6 visitas al mes';

  return (
    <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">{n.nombre}</h2>
        <span className="text-xs text-white/50">
          {modeloTxt}
          {n.premio ? ` · premio: ${n.premio}` : ''} · {n.estado || n.plan} · {n.totalClientes} clientes{n.vendedor ? ` · vendedor ${n.vendedor}` : ''}
        </span>
      </div>
      {n.avisos.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {n.avisos.map((a) => (
            <span key={a} className="rounded-full bg-yellow-500/15 px-2 py-0.5 text-[11px] font-semibold text-yellow-300">⚠️ {a}</span>
          ))}
        </div>
      )}

      <div className="mt-4 grid gap-5 md:grid-cols-[340px_1fr]">
        <div className="flex flex-col items-center gap-3">
          {c ? (
            <TarjetaWallet n={n} nombreCliente={c.nombre} saldo={c.saldo} hero={c.hero} />
          ) : (
            <TarjetaWallet n={n} nombreCliente="María López" saldo={saldo} hero={heroSimulado(n, saldo)} />
          )}
          {!c && (
            <label className="w-full max-w-[340px] text-xs text-white/60">
              Simular avance: <b className="text-white">{n.modelo === 'cashback' ? `$${saldo}` : saldo}</b>
              <input
                type="range"
                min={0}
                max={max}
                step={n.modelo === 'cashback' ? 0.5 : n.modelo === 'puntos' ? 0.5 : 1}
                value={saldo}
                onChange={(e) => setSaldo(Number(e.target.value))}
                className="mt-1 w-full"
                disabled={!n.heroBase}
              />
              {!n.heroBase && <span className="text-white/40">Este negocio usa su propia imagen (tarro).</span>}
            </label>
          )}
          {c && (
            <button className={btn} onClick={() => setVerCliente(null)}>
              ← Volver al ejemplo
            </button>
          )}
        </div>

        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-white/50">Cómo se ve en cada momento</p>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {n.ejemplos.map((e) => (
              <div key={e.saldo}>
                {e.hero ? <img src={e.hero} alt="" className="w-full rounded-lg" /> : <div className="aspect-[1032/336] rounded-lg bg-white/5" />}
                <p className="mt-1 text-[11px] text-white/50">
                  {n.modelo === 'cashback' ? `Saldo $${e.saldo}` : e.saldo === 0 ? 'Recién llega' : e.saldo >= n.meta ? 'Premio listo' : `A la mitad (${e.saldo})`}
                </p>
              </div>
            ))}
          </div>

          <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-white/50">Sus clientes (los más recientes)</p>
          {n.clientes.length === 0 ? (
            <p className="mt-1 text-sm text-white/40">Todavía no tiene clientes registrados.</p>
          ) : (
            <div className="mt-2 space-y-1.5">
              {n.clientes.map((cl, i) => (
                <button
                  key={i}
                  onClick={() => setVerCliente(i)}
                  className={`flex w-full items-center gap-3 rounded-lg border p-1.5 text-left ${verCliente === i ? 'border-green-400/60 bg-green-400/10' : 'border-white/10 bg-white/5 hover:bg-white/10'}`}
                >
                  {cl.hero ? <img src={cl.hero} alt="" className="h-10 w-[123px] shrink-0 rounded object-cover" /> : <div className="h-10 w-[123px] rounded bg-white/5" />}
                  <span className="min-w-0 flex-1 truncate text-sm">
                    {cl.nombre} <span className="text-white/40">{cl.tel}</span>
                  </span>
                  <span className="shrink-0 pr-2 font-mono text-xs text-white/70">{n.modelo === 'cashback' ? `$${cl.saldo.toFixed(2)}` : cl.saldo}</span>
                </button>
              ))}
            </div>
          )}
          <p className="mt-3 text-[11px] text-white/40">{n.comoAcumular}</p>
        </div>
      </div>
    </section>
  );
}

export default function AdminTarjetas() {
  const [negocios, setNegocios] = useState<Negocio[] | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [soloAvisos, setSoloAvisos] = useState(false);

  async function cargar() {
    setError('');
    const r = await fetch('/api/admin/tarjetas', { cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return setError(j.error || `Error ${r.status}`);
    setNegocios(j.negocios ?? []);
  }
  useEffect(() => {
    void cargar();
  }, []);

  const lista = useMemo(
    () =>
      (negocios ?? []).filter((n) => (!q || n.nombre.toLowerCase().includes(q.toLowerCase())) && (!soloAvisos || n.avisos.length > 0)),
    [negocios, q, soloAvisos],
  );

  return (
    <div className="mx-auto max-w-5xl p-4 text-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Tarjetas de lealtad</h1>
        <div className="flex gap-2">
          <a href="/admin/lealtad" className={btn}>Lealtad</a>
          <a href="/admin/vendedores" className={btn}>Vendedores</a>
          <a href="/admin/volanteros" className={btn}>Volanteros</a>
          <button onClick={() => void cargar()} className={btn}>Actualizar</button>
        </div>
      </div>
      <p className="mt-1 text-xs text-white/50">Así ven sus clientes la tarjeta en Google Wallet. Toca un cliente para ver la suya.</p>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <input
          className="rounded-lg border border-white/15 bg-black/30 px-3 py-1.5"
          placeholder="Buscar negocio…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <label className="flex items-center gap-1.5 text-xs text-white/70">
          <input type="checkbox" checked={soloAvisos} onChange={(e) => setSoloAvisos(e.target.checked)} /> Solo con algo que corregir
        </label>
        {negocios && <span className="text-xs text-white/40">{lista.length} negocios</span>}
      </div>

      {error && <p className="mt-4 rounded-lg bg-red-500/15 p-3 text-red-200">{error}</p>}
      {!negocios && !error && <p className="mt-6 text-white/50">Cargando tarjetas…</p>}
      <div className="mt-4 space-y-4">
        {lista.map((n) => (
          <TarjetaNegocio key={n.key} n={n} />
        ))}
      </div>
    </div>
  );
}
