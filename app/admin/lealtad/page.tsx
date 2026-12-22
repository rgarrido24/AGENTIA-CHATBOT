'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

type Sol = {
  ref: string; tipo: string; trial: boolean; estado: string; negocio: string; whatsapp: string;
  pago: string; total: number; periodo: string; concepto: string | null; createdAt: string;
  error: string | null; tenantKey: string | null; archivada?: boolean; src?: string | null;
};
type Ten = {
  key: string; nombre: string; plan: string; panelActivo?: boolean; desactivadoTotal?: boolean; origen?: string;
  vigenteHasta?: string; whatsapp?: string; estadoSuscripcion?: string; createdAt?: string;
  clientes?: number; ultimaVenta?: string | null; periodo?: string; sucursales?: number;
  bienvenida?: { activa: boolean; cantidad: number };
  pais?: string;
};

const DIA = 24 * 3600 * 1000;
const PENDIENTES = ['pendiente_spei', 'pendiente_pago', 'error_checkout', 'monto_no_coincide', 'pagado', 'error_activacion'];
const BORRABLES = ['pendiente_spei', 'pendiente_pago', 'error_checkout', 'monto_no_coincide', 'error_activacion'];
const PANELES: Record<string, string> = { sabucan: '/sabucan', carnitas_granada: '/carnitas', tostichelas: '/tostichelas' };

type Estado = 'oculto' | 'pausado' | 'prueba' | 'pagando';
function estadoTen(t: Ten): Estado {
  if (t.desactivadoTotal === true) return 'oculto';
  if (t.panelActivo === false) return 'pausado';
  if (t.plan === 'trial' || t.estadoSuscripcion === 'trial') return 'prueba';
  return 'pagando';
}
/** Días para que venza (negativo = ya venció). null si no tiene vigencia registrada. */
function diasVence(t: Ten): number | null {
  return t.vigenteHasta ? Math.ceil((new Date(t.vigenteHasta).getTime() - Date.now()) / DIA) : null;
}
/** Días sin ventas (o desde que se creó, si nunca ha vendido). */
function diasSinUso(t: Ten): number {
  const base = t.ultimaVenta || t.createdAt;
  return base ? Math.floor((Date.now() - new Date(base).getTime()) / DIA) : 0;
}
function usoTexto(t: Ten): string {
  if (!t.ultimaVenta) return 'Aún sin ventas';
  const d = diasSinUso(t);
  return d <= 0 ? 'Vendió hoy' : d === 1 ? 'Última venta ayer' : `Última venta hace ${d} días`;
}
function usoRojo(t: Ten): boolean {
  const d = diasSinUso(t);
  return t.ultimaVenta ? d >= 3 : d >= 2;
}
function usoClase(t: Ten): string {
  const d = diasSinUso(t);
  if (!t.ultimaVenta) return d >= 2 ? 'text-red-400' : 'text-yellow-300';
  return d >= 3 ? 'text-red-400' : d >= 1 ? 'text-yellow-300' : 'text-green-400';
}
function venceTexto(t: Ten): { txt: string; cls: string } {
  const d = diasVence(t);
  if (d === null) return { txt: 'Sin fecha de vigencia', cls: 'text-white/50' };
  if (d < 0) return { txt: `Venció hace ${-d} día${-d === 1 ? '' : 's'}`, cls: 'text-red-400' };
  if (d === 0) return { txt: 'Vence hoy', cls: 'text-red-400' };
  return { txt: `Vence en ${d} día${d === 1 ? '' : 's'}`, cls: d <= 3 ? 'text-yellow-300' : 'text-white/70' };
}
function waLink(t: Ten): string | null {
  const dig = String(t.whatsapp ?? '').replace(/\D/g, '');
  if (dig.length < 10) return null;
  const num = dig.length === 10 ? `52${dig}` : dig;
  const texto =
    estadoTen(t) === 'prueba'
      ? `Hola, soy Rodolfo de Agentia. Vi que tu prueba de la tarjeta de lealtad de ${t.nombre} ya está corriendo. ¿Te ayudo a configurarla o tienes alguna duda?`
      : `Hola, soy Rodolfo de Agentia. ¿Cómo vas con la tarjeta de lealtad de ${t.nombre}? ¿Te ayudo en algo?`;
  return `https://wa.me/${num}?text=${encodeURIComponent(texto)}`;
}
function hace(iso: string): string {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / DIA);
  return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`;
}

type Filtro = 'todos' | 'pagando' | 'prueba' | 'vencen' | 'sinuso' | 'pausados';

const btn = 'rounded-lg border border-white/25 px-3 py-1.5 text-xs font-semibold disabled:opacity-50';

export default function AdminLealtad() {
  const [sols, setSols] = useState<Sol[]>([]);
  const [tens, setTens] = useState<Ten[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [q, setQ] = useState('');
  const [archivadas, setArchivadas] = useState(false);
  const [historial, setHistorial] = useState(false);
  const [actualizado, setActualizado] = useState<Date | null>(null);

  const cargar = useCallback(async () => {
    try {
      const r = await fetch(`/api/admin/lealtad${archivadas ? '?archivadas=1' : ''}`);
      if (r.ok) {
        const d = await r.json();
        setSols(d.solicitudes);
        setTens(d.tenants);
        setActualizado(new Date());
      }
    } catch { /* se reintenta solo */ }
  }, [archivadas]);

  useEffect(() => {
    void cargar();
    const id = setInterval(() => { if (!document.hidden) void cargar(); }, 30000);
    return () => clearInterval(id);
  }, [cargar]);

  async function post(url: string, body: Record<string, unknown>, ok: string, id: string) {
    setBusy(id); setMsg('');
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      setMsg(r.ok ? `✅ ${ok}` : `❌ ${d.error || 'Error'}`);
      if (r.ok) await cargar();
      return r.ok ? d : null;
    } finally { setBusy(''); }
  }

  async function confirmar(s: Sol) {
    if (!confirm(`¿Confirmas que recibiste $${s.total} de ${s.negocio}? Se activará de inmediato.`)) return;
    await post('/api/admin/lealtad', { ref: s.ref }, `${s.negocio} activado`, s.ref);
  }
  async function borrar(s: Sol) {
    if (!confirm(`¿Borrar la solicitud de ${s.negocio} (${s.estado})?\n\nSi el cliente todavía podría pagarla (OXXO/SPEI), mejor no la borres: el pago no se activaría solo.`)) return;
    await post('/api/admin/lealtad', { ref: s.ref, accion: 'borrar' }, `Borrada: ${s.negocio}`, s.ref);
  }
  async function archivar(s: Sol, accion: 'archivar' | 'desarchivar') {
    await post('/api/admin/lealtad', { ref: s.ref, accion }, accion === 'archivar' ? 'Archivada' : 'Restaurada', s.ref);
  }
  async function crearNegocio() {
    const nombre = prompt('Nombre del negocio:'); if (!nombre) return;
    const color = prompt('Color de la tarjeta (#RRGGBB):', '#0A0A0A') || '#0A0A0A';
    const logoUrl = prompt('URL del logo (vacío = inicial provisional):', '') || '';
    const meta = Number(prompt('Sellos para el premio:', '10')) || 10;
    const bono = Number(prompt('Sellos de bienvenida (0 = ninguno):', '2')) || 0;
    const wa = prompt('WhatsApp del negocio (10 dígitos, opcional):', '') || '';
    const dias = Number(prompt('Días de prueba:', '7')) || 7;
    const paisCc = prompt('Código de país de sus clientes (52 México, 57 Colombia, 51 Perú, 54 Argentina):', '52') || '52';
    const d = await post('/api/admin/lealtad/crear', { nombre, color, logoUrl, modelo: 'sellos', parametro: meta, bienvenida: bono, whatsapp: wa, dias, pais: paisCc }, `${nombre} creado`, 'crear');
    if (d) {
      const txt = `Panel: ${d.panelUrl}\nUsuario: ${d.usuario}\nContraseña: ${d.password}\nRegistro de clientes: ${d.altaUrl}\nQR: ${d.qrUrl}\nLink redes: ${d.linkRedes}`;
      try { await navigator.clipboard.writeText(txt); } catch {}
      alert(`Listo (copiado al portapapeles)\n\n${txt}${d.wallet && !d.wallet.ok ? '\n\n⚠️ Wallet: ' + d.wallet.detalle : ''}`);
    }
  }
  async function limpiar() {
    if (!confirm('¿Borrar todos los pendientes y errores de más de 7 días, y archivar el historial cerrado de más de 7 días?')) return;
    const d = await post('/api/admin/lealtad', { accion: 'limpiar', dias: 7 }, 'Limpieza lista', 'limpiar');
    if (d) setMsg(`✅ Borradas: ${d.borradas} · archivadas: ${d.archivadas}`);
  }
  async function negocio(t: Ten, accion: 'ocultar' | 'mostrar' | 'activar' | 'suspender' | 'extender', dias?: number) {
    const txt: Record<string, string> = {
      ocultar: `DESACTIVAR TOTAL (404 en todo, datos intactos)`,
      mostrar: 'dejar visible (suspendido)',
      activar: 'ACTIVAR',
      suspender: estadoTen(t) === 'prueba' ? 'TERMINAR LA PRUEBA (queda suspendido)' : 'PAUSAR (queda suspendido)',
      extender: `dar ${dias} días más`,
    };
    if (!confirm(`¿${txt[accion]} — ${t.nombre}?`)) return;
    await post('/api/admin/lealtad/tenant', { key: t.key, accion, dias }, `${t.nombre}: listo`, `t-${t.key}`);
  }

  async function pais(t: Ten) {
    const r = prompt(`Código de país de los clientes de ${t.nombre} (52 México, 57 Colombia, 51 Perú, 54 Argentina, 1 USA):`, t.pais || '52');
    if (!r) return;
    await post('/api/admin/lealtad/tenant', { key: t.key, accion: 'pais', pais: r }, `${t.nombre}: país +${r.replace(/\D/g, '')}`, `t-${t.key}`);
  }
  async function wallet(t: Ten) {
    await post('/api/admin/lealtad/tenant', { key: t.key, accion: 'wallet' }, `${t.nombre}: Wallet listo`, `t-${t.key}`);
  }
  async function bienvenida(t: Ten) {
    const act = t.bienvenida?.activa ? t.bienvenida.cantidad : 0;
    const r = prompt(`Bono de bienvenida de ${t.nombre}: ¿cuántos sellos/puntos de inicio? (0 = apagado)`, String(act));
    if (r === null) return;
    const n = Math.max(0, Math.round(Number(r) || 0));
    await post('/api/admin/lealtad/tenant', { key: t.key, accion: 'bienvenida', cantidad: n }, `${t.nombre}: bienvenida ${n > 0 ? '+' + n : 'apagada'}`, `t-${t.key}`);
  }

  const pendientes = sols.filter((s) => PENDIENTES.includes(s.estado) && !s.archivada);
  const cerradas = sols.filter((s) => !PENDIENTES.includes(s.estado) || s.archivada);

  const stats = useMemo(() => {
    const v = (t: Ten) => { const e = estadoTen(t); return e === 'prueba' || e === 'pagando'; };
    return {
      pagando: tens.filter((t) => estadoTen(t) === 'pagando').length,
      prueba: tens.filter((t) => estadoTen(t) === 'prueba').length,
      vencen: tens.filter((t) => v(t) && diasVence(t) !== null && (diasVence(t) as number) <= 3).length,
      sinuso: tens.filter((t) => v(t) && usoRojo(t)).length,
      pausados: tens.filter((t) => estadoTen(t) === 'pausado' || estadoTen(t) === 'oculto').length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tens, actualizado]);

  const lista = useMemo(() => {
    const v = (t: Ten) => { const e = estadoTen(t); return e === 'prueba' || e === 'pagando'; };
    const term = q.trim().toLowerCase();
    return tens.filter((t) => {
      if (term && !`${t.nombre} ${t.key} ${t.whatsapp ?? ''}`.toLowerCase().includes(term)) return false;
      if (filtro === 'pagando') return estadoTen(t) === 'pagando';
      if (filtro === 'prueba') return estadoTen(t) === 'prueba';
      if (filtro === 'vencen') return v(t) && diasVence(t) !== null && (diasVence(t) as number) <= 3;
      if (filtro === 'sinuso') return v(t) && usoRojo(t);
      if (filtro === 'pausados') return estadoTen(t) === 'pausado' || estadoTen(t) === 'oculto';
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tens, filtro, q, actualizado]);

  const kpi = (f: Filtro, n: number, label: string, cls: string) => (
    <button
      key={f}
      onClick={() => setFiltro(filtro === f ? 'todos' : f)}
      className={`rounded-xl border p-3 text-left ${filtro === f ? 'border-white bg-white/10' : 'border-white/15'}`}
    >
      <div className={`text-2xl font-bold ${cls}`}>{n}</div>
      <div className="text-[11px] uppercase tracking-wide text-white/60">{label}</div>
    </button>
  );

  const fecha = (d?: string) => (d ? new Date(d).toLocaleDateString('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'short' }) : '—');

  return (
    <div className="mx-auto max-w-5xl p-4 text-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Agentia Lealtad</h1>
        <div className="flex items-center gap-2 text-xs text-white/50">
          {actualizado ? `Actualizado ${actualizado.toLocaleTimeString('es-MX', { timeZone: 'America/Mexico_City' })}` : 'Cargando…'}
          <a href="/admin/tarjetas" className={btn}>Tarjetas</a>
          <a href="/admin/vendedores" className={btn}>Vendedores</a>
          <a href="/admin/volanteros" className={btn}>Volanteros</a>
          <button onClick={() => void cargar()} className={btn}>Actualizar</button>
        </div>
      </div>
      {msg && <p className="sticky top-2 z-10 mt-3 rounded-lg bg-black/80 p-2 font-semibold backdrop-blur">{msg}</p>}

      {/* Resumen */}
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {kpi('pagando', stats.pagando, 'Pagando', 'text-green-400')}
        {kpi('prueba', stats.prueba, 'En prueba', 'text-sky-300')}
        {kpi('vencen', stats.vencen, 'Vencen ≤ 3 días', 'text-yellow-300')}
        {kpi('sinuso', stats.sinuso, 'Sin usar', 'text-red-400')}
        {kpi('pausados', stats.pausados, 'Pausados / ocultos', 'text-white/70')}
      </div>

      {/* Pendientes */}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">
          Pendientes de pago o con error {pendientes.length > 0 && <span className="ml-1 rounded-full bg-yellow-400 px-2 py-0.5 text-xs font-bold text-black">{pendientes.length}</span>}
        </h2>
        <button onClick={() => void crearNegocio()} disabled={busy === 'crear'} className={btn}>➕ Crear negocio</button>
        <button onClick={() => void limpiar()} disabled={busy === 'limpiar'} className={btn}>🧹 Limpiar de más de 7 días</button>
      </div>
      <div className="mt-2 space-y-2">
        {pendientes.length === 0 && <p className="opacity-60">Nada pendiente. 🎉</p>}
        {pendientes.map((s) => (
          <div key={s.ref} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/15 p-3">
            <div className="min-w-0">
              <b>{s.negocio}</b> · {s.tipo === 'renovacion' ? 'renovación' : 'nuevo'} · {s.pago} · <b>${s.total}</b> ({s.periodo})
              <div className="opacity-70">WhatsApp {s.whatsapp || '—'} · concepto <b>{s.concepto ?? '—'}</b> · {s.estado} · {hace(s.createdAt)}</div>
              {s.error && <div className="break-words text-red-400">{s.error}</div>}
            </div>
            <div className="flex gap-2">
              <button onClick={() => confirmar(s)} disabled={busy === s.ref} className="rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-black disabled:opacity-50">
                {busy === s.ref ? 'Procesando…' : 'Confirmar pago y activar'}
              </button>
              {BORRABLES.includes(s.estado) && (
                <button onClick={() => borrar(s)} disabled={busy === s.ref} className="rounded-lg border border-red-400/60 px-3 py-1.5 text-xs font-semibold text-red-300 disabled:opacity-50">Borrar</button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Negocios */}
      <h2 className="mt-8 text-lg font-semibold">Negocios</h2>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre, clave o WhatsApp" className="min-w-0 flex-1 rounded-lg border border-white/20 bg-transparent px-3 py-2" />
        {filtro !== 'todos' && <button onClick={() => setFiltro('todos')} className={btn}>Quitar filtro ✕</button>}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {lista.length === 0 && <p className="opacity-60">No hay negocios con ese filtro.</p>}
        {lista.map((t) => {
          const e = estadoTen(t);
          const ve = venceTexto(t);
          const wa = waLink(t);
          const panel = PANELES[t.key] ?? `/n/${t.key}/login`;
          const ocupado = busy === `t-${t.key}`;
          const badge =
            e === 'pagando' ? ['Pagando', 'bg-green-500/20 text-green-300']
            : e === 'prueba' ? ['En prueba', 'bg-sky-500/20 text-sky-300']
            : e === 'pausado' ? ['Pausado', 'bg-yellow-500/20 text-yellow-300']
            : ['Oculto (404)', 'bg-red-500/20 text-red-300'];
          return (
            <div key={t.key} className="rounded-xl border border-white/15 p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <a className="break-words text-base font-bold underline" href={panel} target="_blank" rel="noreferrer">{t.nombre}</a>
                  <div className="text-xs text-white/50">{t.key}{t.origen === 'self-serve' ? '' : ' · anterior'}</div>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${badge[1]}`}>{badge[0]}</span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                <div className={ve.cls}>{ve.txt}{t.vigenteHasta ? ` (${fecha(t.vigenteHasta)})` : ''}</div>
                <div className="text-white/70">{t.clientes ?? 0} cliente{(t.clientes ?? 0) === 1 ? '' : 's'}</div>
                <div className={`col-span-2 ${usoClase(t)}`}>{usoTexto(t)}</div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {wa && <a href={wa} target="_blank" rel="noreferrer" className={`${btn} bg-green-600/80`}>💬 Escribirle</a>}
                <button disabled={ocupado} onClick={() => wallet(t)} className={btn}>💳 Wallet</button>
                <button disabled={ocupado} onClick={() => pais(t)} className={btn}>🌎 País{t.pais && t.pais !== '52' ? ` (+${t.pais})` : ''}</button>
                <button disabled={ocupado} onClick={() => bienvenida(t)} className={btn}>🎁 Bienvenida{t.bienvenida?.activa ? ` (+${t.bienvenida.cantidad})` : ''}</button>
                <button disabled={ocupado} onClick={() => negocio(t, 'extender', 7)} className={btn}>+7 días</button>
                <button disabled={ocupado} onClick={() => negocio(t, 'extender', 30)} className={btn}>+30 días</button>
                {(e === 'prueba' || e === 'pagando') && (
                  <button disabled={ocupado} onClick={() => negocio(t, 'suspender')} className={`${btn} border-yellow-400/60 text-yellow-300`}>
                    {e === 'prueba' ? 'Terminar prueba' : 'Pausar'}
                  </button>
                )}
                {(e === 'pausado' || e === 'oculto') && (
                  <button disabled={ocupado} onClick={() => negocio(t, 'activar')} className="rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-black disabled:opacity-50">Activar</button>
                )}
                {e === 'oculto' && <button disabled={ocupado} onClick={() => negocio(t, 'mostrar')} className={btn}>Dejar visible</button>}
                {e !== 'oculto' && <button disabled={ocupado} onClick={() => negocio(t, 'ocultar')} className={`${btn} border-red-400/60 text-red-300`}>Ocultar (404)</button>}
              </div>
            </div>
          );
        })}
      </div>

      {/* Historial */}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-2">
        <button onClick={() => setHistorial(!historial)} className="text-lg font-semibold">
          {historial ? '▾' : '▸'} Historial de solicitudes <span className="text-sm font-normal text-white/50">({cerradas.length})</span>
        </button>
        {historial && (
          <label className="flex items-center gap-2 text-xs text-white/60">
            <input type="checkbox" checked={archivadas} onChange={(e) => setArchivadas(e.target.checked)} /> Ver archivadas
          </label>
        )}
      </div>
      {historial && (
        <div className="mt-2 space-y-1.5">
          {cerradas.length === 0 && <p className="opacity-60">Sin historial.</p>}
          {cerradas.slice(0, 60).map((s) => (
            <div key={s.ref} className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 p-2 ${s.archivada ? 'opacity-50' : ''}`}>
              <div className="min-w-0 text-xs">
                <b>{s.negocio}</b> · {s.trial ? 'prueba gratis' : s.tipo === 'renovacion' ? 'renovación' : 'nuevo'}{s.src ? ` · vía ${s.src}` : ''} · {s.trial ? 'gratis' : `${s.pago} · $${s.total}`} · {s.estado}
                <span className="text-white/50"> · {hace(s.createdAt)}</span>
              </div>
              <button onClick={() => archivar(s, s.archivada ? 'desarchivar' : 'archivar')} disabled={busy === s.ref} className={btn}>
                {s.archivada ? 'Restaurar' : 'Archivar'}
              </button>
            </div>
          ))}
          <p className="pt-1 text-xs text-white/40">Las pruebas y pagos ya activados no se borran, solo se archivan: sirven de registro y para que un mismo WhatsApp no repita la prueba gratis.</p>
        </div>
      )}
    </div>
  );
}
