'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

type Cand = {
  id: string; folio: string | null; paso: string; canal: string; nombreRed: string; whatsapp: string; nombre: string;
  edad: number | null; ciudad: string; experiencia: string; dias: string; estado: string; createdAt: string; completadoAt: string | null;
};

const btn = 'rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-semibold hover:bg-white/10 disabled:opacity-50';
const fecha = (d?: string | null) =>
  d ? new Date(d).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
const CIUDADES = ['Todas', 'Cancún', 'Playa del Carmen', 'Mérida'];
const ESTADOS: Record<string, string> = { nuevo: 'Nuevo', contactado: 'Contactado', contratado: 'Contratado', descartado: 'Descartado' };
const sinExperiencia = (s: string) => /^\s*(no|nop|nunca|ninguna?|nada)\b/i.test(s);

export default function AdminVolanteros() {
  const [cands, setCands] = useState<Cand[]>([]);
  const [ciudad, setCiudad] = useState('Todas');
  const [verIncompletos, setVerIncompletos] = useState(false);
  const [soloExp, setSoloExp] = useState(false);
  const [msg, setMsg] = useState('');

  const cargar = useCallback(async () => {
    const r = await fetch('/api/admin/volanteros', { cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return setMsg(j.error || 'No se pudo cargar');
    setCands(j.candidatos ?? []);
  }, []);
  useEffect(() => {
    void cargar();
    const id = setInterval(() => void cargar(), 30000);
    return () => clearInterval(id);
  }, [cargar]);

  async function cambiar(id: string, estado: string) {
    const r = await fetch('/api/admin/volanteros', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, estado }) });
    setMsg(r.ok ? `Marcado: ${ESTADOS[estado]}` : 'No se pudo guardar');
    await cargar();
  }

  const completos = useMemo(() => cands.filter((c) => c.folio), [cands]);
  const lista = useMemo(
    () =>
      (verIncompletos ? cands : completos)
        .filter((c) => ciudad === 'Todas' || c.ciudad === ciudad)
        .filter((c) => !soloExp || (c.experiencia && !sinExperiencia(c.experiencia))),
    [cands, completos, ciudad, verIncompletos, soloExp],
  );
  const porCiudad = (cd: string) => completos.filter((c) => c.ciudad === cd).length;

  function csv() {
    const filas = [['Folio', 'Nombre', 'Edad', 'Ciudad', 'Experiencia', 'Días', 'Estado', 'Canal', 'WhatsApp', 'Fecha']].concat(
      lista.map((c) => [c.folio ?? '', c.nombre, String(c.edad ?? ''), c.ciudad, c.experiencia, c.dias, ESTADOS[c.estado] ?? c.estado, c.canal, c.whatsapp, fecha(c.completadoAt ?? c.createdAt)]),
    );
    const texto = filas.map((f) => f.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + texto], { type: 'text/csv;charset=utf-8' }));
    a.download = 'volanteros.csv';
    a.click();
  }

  return (
    <div className="mx-auto max-w-5xl p-4 text-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Volanteros · candidatos</h1>
        <div className="flex gap-2">
          <a href="/admin/lealtad" className={btn}>← Lealtad</a>
          <button onClick={csv} className={btn}>Descargar CSV</button>
          <button onClick={() => void cargar()} className={btn}>Actualizar</button>
        </div>
      </div>
      <p className="mt-1 text-xs text-white/50">Escriben CHAMBA por Instagram, Facebook o WhatsApp; el bot les pide sus datos, les da su folio y el número 56 2842 6889.</p>
      {msg && <p className="sticky top-2 z-10 mt-3 rounded-lg bg-black/80 p-2 font-semibold backdrop-blur">{msg}</p>}

      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Kpi n={completos.length} t="Con folio" />
        {CIUDADES.slice(1).map((cd) => <Kpi key={cd} n={porCiudad(cd)} t={cd} />)}
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-2">
        {CIUDADES.map((cd) => (
          <button key={cd} className={`${btn} ${ciudad === cd ? 'border-green-500/60 text-green-300' : ''}`} onClick={() => setCiudad(cd)}>{cd}</button>
        ))}
        <label className="ml-2 flex items-center gap-1 text-xs"><input type="checkbox" checked={soloExp} onChange={(e) => setSoloExp(e.target.checked)} /> Solo con experiencia</label>
        <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={verIncompletos} onChange={(e) => setVerIncompletos(e.target.checked)} /> Ver también los que no terminaron</label>
      </div>

      <div className="mt-3 space-y-2">
        {lista.length === 0 && <p className="text-white/50">Todavía no hay candidatos.</p>}
        {lista.map((c) => (
          <div key={c.id} className={`rounded-xl border border-white/10 bg-white/5 p-3 ${c.estado === 'descartado' ? 'opacity-50' : ''}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold">
                  <span className="font-mono text-green-300">{c.folio ?? `(va en: ${c.paso})`}</span> · {c.nombre || c.nombreRed || 'sin nombre'}
                  {c.edad ? ` · ${c.edad} años` : ''} · {c.ciudad || 'sin ciudad'}
                </p>
                <p className="mt-1 text-xs text-white/70"><b>Experiencia:</b> {c.experiencia || '—'}</p>
                <p className="text-xs text-white/70"><b>Días:</b> {c.dias || '—'}</p>
                <p className="mt-1 text-xs text-white/45">
                  {c.canal}{c.nombreRed ? ` · ${c.nombreRed}` : ''}{c.whatsapp ? ` · ${c.whatsapp}` : ''} · {fecha(c.completadoAt ?? c.createdAt)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {c.whatsapp && <a className={btn} href={`https://wa.me/${c.whatsapp.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">WhatsApp</a>}
                <select className="rounded-lg border border-white/15 bg-black/40 px-2 py-1.5 text-xs" value={c.estado} onChange={(e) => void cambiar(c.id, e.target.value)}>
                  {Object.entries(ESTADOS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Kpi({ n, t }: { n: number; t: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-3">
      <p className="text-2xl font-bold">{n}</p>
      <p className="text-xs text-white/60">{t}</p>
    </div>
  );
}
