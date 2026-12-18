'use client';

import { useCallback, useEffect, useState } from 'react';
import { Link2, Copy, Send, X, Loader2, Plus, RefreshCw } from 'lucide-react';

type Item = {
  token: string;
  url: string;
  marca: 'agentia' | 'cwf';
  origen: { tipo: string; folio?: string };
  total: number;
  clienteHint?: { nombre?: string; whatsapp?: string };
  estado: 'pendiente' | 'procesando' | 'facturada' | 'cancelada' | 'vencida';
  expiresAt: string;
  createdAt: string;
  uuid?: string;
  serie?: string;
  folioFactura?: string;
  receptorNombre?: string;
};

type Disponible = { folio: string; cliente: string; total: number; fecha: string };

const ESTADO: Record<Item['estado'], { label: string; color: string }> = {
  pendiente: { label: 'Esperando al cliente', color: '#fbbf24' },
  procesando: { label: 'Timbrando…', color: '#60a5fa' },
  facturada: { label: 'Facturada', color: '#4ade80' },
  cancelada: { label: 'Cancelada', color: 'var(--fx-muted)' },
  vencida: { label: 'Vencida', color: '#f87171' },
};

const card = { background: 'var(--fx-surface)', border: '1px solid rgba(255,255,255,0.10)', borderRadius: 12 } as const;
const input = {
  background: 'rgba(0,0,0,0.25)', border: '1px solid rgba(255,255,255,0.14)', borderRadius: 8, padding: '8px 10px',
  color: 'var(--fx-text)', fontSize: 13, width: '100%', boxSizing: 'border-box',
} as const;
const btn = {
  background: 'color-mix(in srgb, var(--fx-accent) 14%, transparent)', border: '1px solid color-mix(in srgb, var(--fx-accent) 35%, transparent)', color: 'var(--fx-accent-soft)',
  borderRadius: 8, padding: '7px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer',
  display: 'inline-flex', alignItems: 'center', gap: 6,
} as const;

function fmt(n: number) {
  return n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
}

export default function AutofacturaSection({ onToast }: { onToast: (m: string) => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [modo, setModo] = useState<'cotizacion' | 'manual'>('cotizacion');
  const [disponibles, setDisponibles] = useState<Disponible[]>([]);
  const [folio, setFolio] = useState('');
  const [marca, setMarca] = useState<'agentia' | 'cwf'>('agentia');
  const [desc, setDesc] = useState('');
  const [cant, setCant] = useState('1');
  const [precio, setPrecio] = useState('');
  const [nombre, setNombre] = useState('');
  const [wa, setWa] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const cargar = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch('/api/facturacion/solicitudes', { credentials: 'include' });
      const d = await r.json();
      setItems(d.items || []);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  async function abrirForm() {
    setOpen(true);
    setError('');
    try {
      const r = await fetch('/api/facturacion/solicitudes/disponibles', { credentials: 'include' });
      const d = await r.json();
      setDisponibles(d.items || []);
      if (!(d.items || []).length) setModo('manual');
    } catch {}
  }

  async function copiar(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      onToast('Link copiado');
    } catch {
      window.prompt('Copia el link:', url);
    }
  }

  function textoWhatsApp(it: Item) {
    const quien = it.marca === 'cwf' ? 'CWF México' : 'Agentia';
    return `Hola${it.clienteHint?.nombre ? ' ' + it.clienteHint.nombre : ''}, aquí puedes generar tu factura de ${quien} por ${fmt(it.total)}. Solo captura tus datos fiscales: ${it.url}`;
  }

  function compartirWhatsApp(it: Item) {
    const tel = (it.clienteHint?.whatsapp || '').replace(/\D/g, '').slice(-10);
    const base = tel.length === 10 ? `https://wa.me/52${tel}` : 'https://wa.me/';
    window.open(`${base}?text=${encodeURIComponent(textoWhatsApp(it))}`, '_blank');
  }

  async function crear() {
    setError('');
    setSaving(true);
    try {
      const body =
        modo === 'cotizacion'
          ? { cotizacionFolio: folio }
          : {
              marca,
              conceptos: [{ descripcion: desc, cantidad: Number(cant), valorUnitario: Number(precio) }],
              nombre,
              whatsapp: wa,
            };
      if (modo === 'cotizacion' && !folio) throw new Error('Elige una cotización');
      const r = await fetch('/api/facturacion/solicitudes', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'No se pudo crear el link');
      await copiar(d.url);
      setOpen(false);
      setFolio(''); setDesc(''); setPrecio(''); setCant('1'); setNombre(''); setWa('');
      cargar();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error');
    } finally {
      setSaving(false);
    }
  }

  async function cancelar(token: string) {
    const r = await fetch(`/api/facturacion/solicitudes/${token}`, { method: 'DELETE', credentials: 'include' });
    if (r.ok) { onToast('Link cancelado'); cargar(); }
  }

  return (
    <div style={{ ...card, padding: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        <Link2 size={16} color="var(--fx-accent-soft)" />
        <div style={{ color: 'var(--fx-text)', fontWeight: 700, fontSize: 14 }}>Autofactura para clientes</div>
        <div style={{ color: 'var(--fx-muted)', fontSize: 12, flex: 1, minWidth: 180 }}>
          Un link por venta confirmada: el cliente captura sus datos y se factura solo.
        </div>
        <button onClick={cargar} style={btn} title="Actualizar"><RefreshCw size={12} /></button>
        <button onClick={abrirForm} style={btn}><Plus size={13} /> Nuevo link</button>
      </div>

      {open && (
        <div style={{ ...card, background: 'rgba(0,0,0,0.25)', padding: 14, marginBottom: 14, display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={() => setModo('cotizacion')} style={{ ...btn, opacity: modo === 'cotizacion' ? 1 : 0.5 }}>Cotización CWF confirmada</button>
            <button onClick={() => setModo('manual')} style={{ ...btn, opacity: modo === 'manual' ? 1 : 0.5 }}>Venta manual</button>
            <button onClick={() => setOpen(false)} style={{ ...btn, marginLeft: 'auto', background: 'none', borderColor: 'rgba(255,255,255,0.14)', color: 'var(--fx-muted)' }}><X size={12} /></button>
          </div>

          {modo === 'cotizacion' ? (
            disponibles.length ? (
              <select value={folio} onChange={(e) => setFolio(e.target.value)} style={input}>
                <option value="">Elige una cotización confirmada…</option>
                {disponibles.map((d) => (
                  <option key={d.folio} value={d.folio}>{d.folio} · {d.cliente || 'Sin nombre'} · {fmt(d.total)}</option>
                ))}
              </select>
            ) : (
              <div style={{ color: 'var(--fx-muted)', fontSize: 12 }}>No hay cotizaciones confirmadas pendientes de facturar.</div>
            )
          ) : (
            <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
              <select value={marca} onChange={(e) => setMarca(e.target.value as 'agentia' | 'cwf')} style={input}>
                <option value="agentia">Agentia</option>
                <option value="cwf">CWF México</option>
              </select>
              <input style={{ ...input, gridColumn: '1 / -1' }} placeholder="Concepto (ej. Mensualidad Agentia Pro)" value={desc} onChange={(e) => setDesc(e.target.value)} />
              <input style={input} inputMode="decimal" placeholder="Cantidad" value={cant} onChange={(e) => setCant(e.target.value)} />
              <input style={input} inputMode="decimal" placeholder="Precio SIN IVA" value={precio} onChange={(e) => setPrecio(e.target.value)} />
              <input style={input} placeholder="Cliente (opcional)" value={nombre} onChange={(e) => setNombre(e.target.value)} />
              <input style={input} inputMode="tel" placeholder="WhatsApp 10 dígitos (opcional)" value={wa} onChange={(e) => setWa(e.target.value)} />
            </div>
          )}

          {error && <div style={{ color: '#f87171', fontSize: 12 }}>{error}</div>}
          <div>
            <button onClick={crear} disabled={saving} style={btn}>
              {saving ? <Loader2 size={13} className="animate-spin" /> : <Link2 size={13} />} Generar y copiar link
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div style={{ color: 'var(--fx-muted)', fontSize: 12 }}>Cargando…</div>
      ) : !items.length ? (
        <div style={{ color: 'var(--fx-muted)', fontSize: 12 }}>Aún no hay links. Crea el primero con “Nuevo link”.</div>
      ) : (
        <div style={{ display: 'grid', gap: 8 }}>
          {items.map((it) => {
            const e = ESTADO[it.estado];
            return (
              <div key={it.token} style={{ background: 'rgba(0,0,0,0.25)', border: '1px solid rgba(255,255,255,0.10)', borderRadius: 10, padding: '10px 12px', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 180 }}>
                  <div style={{ color: 'var(--fx-text)', fontSize: 13, fontWeight: 600 }}>
                    {it.origen.folio || 'Venta manual'} · {fmt(it.total)}
                  </div>
                  <div style={{ color: 'var(--fx-muted)', fontSize: 11 }}>
                    {it.marca === 'cwf' ? 'CWF' : 'Agentia'}
                    {it.clienteHint?.nombre ? ` · ${it.clienteHint.nombre}` : ''}
                    {it.estado === 'facturada' && it.serie ? ` · ${it.serie}-${it.folioFactura} · ${it.receptorNombre || ''}` : ''}
                  </div>
                </div>
                <span style={{ color: e.color, fontSize: 11, fontWeight: 600, border: `1px solid ${e.color}55`, borderRadius: 20, padding: '2px 9px' }}>{e.label}</span>
                {it.estado === 'pendiente' && (
                  <>
                    <button style={btn} onClick={() => copiar(it.url)}><Copy size={12} /> Copiar</button>
                    <button style={btn} onClick={() => compartirWhatsApp(it)}><Send size={12} /> WhatsApp</button>
                    <button style={{ ...btn, background: 'none', borderColor: '#3a2630', color: '#c26a6a' }} onClick={() => cancelar(it.token)}><X size={12} /></button>
                  </>
                )}
                {it.estado === 'facturada' && it.uuid && (
                  <a href={`/api/facturacion/pdf/${it.uuid}`} target="_blank" rel="noreferrer" style={{ ...btn, textDecoration: 'none' }}>PDF</a>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
