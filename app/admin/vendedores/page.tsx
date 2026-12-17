'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

type Vend = {
  codigo: string; nombre: string; whatsapp: string; ciudad: string; activo: boolean; clics: number; createdAt: string;
  link: string; panel: string; negocios: number; ganado: number; porPagar: number;
};
type Com = {
  id: string; vendedor: string; negocio: string; tenantKey: string; numeroPago: number; esquema: string; monto: number;
  estado: string; createdAt: string; pagadaAt: string | null; nota: string;
};
type Neg = { key: string; nombre: string; vendedor: string | null };

const btn = 'rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-semibold hover:bg-white/10 disabled:opacity-50';
const pesos = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const fecha = (d?: string | null) => (d ? new Date(d).toLocaleDateString('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'short' }) : '—');

export default function AdminVendedores() {
  const [vends, setVends] = useState<Vend[]>([]);
  const [coms, setComs] = useState<Com[]>([]);
  const [negs, setNegs] = useState<Neg[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');
  const [nuevo, setNuevo] = useState({ nombre: '', whatsapp: '', ciudad: '', codigo: '' });
  const [asig, setAsig] = useState({ tenantKey: '', codigo: '' });
  const [verPagadas, setVerPagadas] = useState(false);

  const cargar = useCallback(async () => {
    const r = await fetch('/api/admin/vendedores', { cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return setMsg(j.error || 'No se pudo cargar');
    setVends(j.vendedores ?? []);
    setComs(j.comisiones ?? []);
    setNegs(j.negocios ?? []);
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);

  async function accion(body: Record<string, unknown>, clave: string, ok: string) {
    setBusy(clave);
    try {
      const r = await fetch('/api/admin/vendedores', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      setMsg(r.ok && j.ok !== false ? ok : `Error: ${j.error || r.status}`);
      await cargar();
      return r.ok;
    } finally {
      setBusy('');
    }
  }

  const pendientes = useMemo(() => coms.filter((c) => c.estado !== 'pagada'), [coms]);
  const totalPendiente = pendientes.reduce((s, c) => s + c.monto, 0);
  const nombreVend = (codigo: string) => vends.find((v) => v.codigo === codigo)?.nombre || codigo;
  const lista = verPagadas ? coms : pendientes;
  const campo = 'rounded-lg border border-white/15 bg-black/30 px-2 py-1.5 text-sm';

  return (
    <div className="mx-auto max-w-5xl p-4 text-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Vendedores · Agentia Lealtad</h1>
        <div className="flex gap-2">
          <a href="/admin/lealtad" className={btn}>← Lealtad</a>
          <button onClick={() => void cargar()} className={btn}>Actualizar</button>
        </div>
      </div>
      {msg && <p className="sticky top-2 z-10 mt-3 rounded-lg bg-black/80 p-2 font-semibold backdrop-blur">{msg}</p>}

      <div className="mt-4 grid grid-cols-3 gap-2">
        <Kpi n={String(vends.filter((v) => v.activo).length)} t="Vendedores activos" />
        <Kpi n={String(negs.filter((n) => n.vendedor).length)} t="Negocios con vendedor" />
        <Kpi n={pesos(totalPendiente)} t="Comisiones por pagar" amarillo />
      </div>

      {/* Comisiones */}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{verPagadas ? 'Todas las comisiones' : 'Comisiones por pagar'}</h2>
        <button className={btn} onClick={() => setVerPagadas((x) => !x)}>{verPagadas ? 'Solo por pagar' : 'Ver también pagadas'}</button>
      </div>
      <div className="mt-2 space-y-2">
        {lista.length === 0 && <p className="text-white/50">Nada pendiente.</p>}
        {lista.map((c) => (
          <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 p-3">
            <div>
              <p className="font-semibold">{nombreVend(c.vendedor)} · <span className="font-mono">{pesos(c.monto)}</span></p>
              <p className="text-xs text-white/60">
                {c.negocio} · {c.esquema === 'anual' ? 'pago anual' : `pago ${c.numeroPago}`}{c.esquema === 'promo' ? ' (promo)' : ''} · {fecha(c.createdAt)}
                {c.estado === 'pagada' && ` · pagada ${fecha(c.pagadaAt)}${c.nota ? ` (${c.nota})` : ''}`}
              </p>
            </div>
            {c.estado === 'pagada' ? (
              <button className={btn} disabled={busy === c.id} onClick={() => void accion({ accion: 'despagar', id: c.id }, c.id, 'Marcada como pendiente')}>Deshacer</button>
            ) : (
              <button
                className={`${btn} border-green-500/50 text-green-300`}
                disabled={busy === c.id}
                onClick={() => {
                  const nota = window.prompt(`¿Ya le transferiste ${pesos(c.monto)} a ${nombreVend(c.vendedor)}? Nota (folio, opcional):`, '');
                  if (nota !== null) void accion({ accion: 'pagar', id: c.id, nota }, c.id, 'Comisión marcada como pagada ✅');
                }}
              >
                Marcar pagada
              </button>
            )}
          </div>
        ))}
      </div>

      {/* Vendedores */}
      <h2 className="mt-8 text-lg font-semibold">Vendedores</h2>
      <div className="mt-2 space-y-2">
        {vends.map((v) => (
          <div key={v.codigo} className={`rounded-xl border border-white/10 bg-white/5 p-3 ${v.activo ? '' : 'opacity-50'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold">{v.nombre} <span className="font-mono text-xs text-white/50">({v.codigo})</span></p>
                <p className="text-xs text-white/60">
                  {v.ciudad || 'sin ciudad'} · WhatsApp {v.whatsapp} · {v.clics} clics · {v.negocios} negocios · ganado {pesos(v.ganado)} · por pagar {pesos(v.porPagar)} · desde {fecha(v.createdAt)}
                </p>
                <p className="mt-1 font-mono text-xs text-green-300">{v.link}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <a className={btn} href={v.panel} target="_blank" rel="noreferrer">Su panel</a>
                <button className={btn} disabled={busy === `r${v.codigo}`} onClick={() => void accion({ accion: 'reenviar', codigo: v.codigo }, `r${v.codigo}`, 'Link reenviado por WhatsApp')}>Reenviar link</button>
                <button
                  className={btn}
                  disabled={busy === `a${v.codigo}`}
                  onClick={() => void accion({ accion: v.activo ? 'desactivar' : 'activar', codigo: v.codigo }, `a${v.codigo}`, v.activo ? 'Vendedor desactivado' : 'Vendedor activado')}
                >
                  {v.activo ? 'Desactivar' : 'Activar'}
                </button>
              </div>
            </div>
          </div>
        ))}
        {vends.length === 0 && <p className="text-white/50">Aún no hay vendedores. Se registran en agentia.software/vendedores o agrégalos abajo.</p>}
      </div>

      {/* Alta manual */}
      <h2 className="mt-8 text-lg font-semibold">Agregar vendedor</h2>
      <div className="mt-2 flex flex-wrap gap-2">
        <input className={campo} placeholder="Nombre" value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
        <input className={campo} placeholder="WhatsApp" value={nuevo.whatsapp} onChange={(e) => setNuevo({ ...nuevo, whatsapp: e.target.value })} />
        <input className={campo} placeholder="Ciudad" value={nuevo.ciudad} onChange={(e) => setNuevo({ ...nuevo, ciudad: e.target.value })} />
        <input className={campo} placeholder="Código (opcional)" value={nuevo.codigo} onChange={(e) => setNuevo({ ...nuevo, codigo: e.target.value })} />
        <button
          className={btn}
          disabled={busy === 'crear'}
          onClick={async () => {
            if (await accion({ accion: 'crear', ...nuevo }, 'crear', 'Vendedor creado y link enviado por WhatsApp')) setNuevo({ nombre: '', whatsapp: '', ciudad: '', codigo: '' });
          }}
        >
          Crear
        </button>
      </div>

      {/* Asignar negocio */}
      <h2 className="mt-8 text-lg font-semibold">Asignar un negocio a un vendedor</h2>
      <p className="text-xs text-white/50">Para corregir: si un negocio entró sin el link del vendedor. Las comisiones se cuentan desde el siguiente pago.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <select className={campo} value={asig.tenantKey} onChange={(e) => setAsig({ ...asig, tenantKey: e.target.value })}>
          <option value="">Negocio…</option>
          {negs.map((n) => (
            <option key={n.key} value={n.key}>{n.nombre}{n.vendedor ? ` (de ${nombreVend(n.vendedor)})` : ''}</option>
          ))}
        </select>
        <select className={campo} value={asig.codigo} onChange={(e) => setAsig({ ...asig, codigo: e.target.value })}>
          <option value="">Sin vendedor</option>
          {vends.map((v) => (
            <option key={v.codigo} value={v.codigo}>{v.nombre}</option>
          ))}
        </select>
        <button className={btn} disabled={!asig.tenantKey || busy === 'asig'} onClick={() => void accion({ accion: 'asignar', ...asig }, 'asig', 'Negocio asignado')}>
          Guardar
        </button>
      </div>
    </div>
  );
}

function Kpi({ n, t, amarillo = false }: { n: string; t: string; amarillo?: boolean }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-3">
      <div className={`text-2xl font-bold ${amarillo ? 'text-yellow-300' : 'text-green-400'}`}>{n}</div>
      <div className="text-[11px] uppercase tracking-wide text-white/60">{t}</div>
    </div>
  );
}
