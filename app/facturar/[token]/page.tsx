'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';

type Vista = {
  marca: 'agentia' | 'cwf';
  marcaNombre: string;
  estado: 'pendiente' | 'procesando' | 'facturada' | 'cancelada' | 'vencida';
  referencia: string | null;
  conceptos: { descripcion: string; cantidad: number; valorUnitario: number }[];
  subtotal: number;
  iva: number;
  total: number;
  clienteHint?: { nombre?: string };
  factura?: { serie: string; folio: string; uuid: string; receptorNombre?: string };
  error?: string;
};

const TEMAS = {
  cwf: { ink: '#1A2E1A', accent: '#C47D2E', bg: '#F5F5F0', sub: 'Flood CWF-UV · Protección para madera' },
  agentia: { ink: '#1A3D1F', accent: '#2E7D32', bg: '#F1F6F1', sub: 'agentia.software' },
};

const REGIMENES: [string, string][] = [
  ['601', 'General de Ley Personas Morales'],
  ['603', 'Personas Morales con Fines no Lucrativos'],
  ['605', 'Sueldos y Salarios'],
  ['606', 'Arrendamiento'],
  ['612', 'Personas Físicas con Actividades Empresariales y Profesionales'],
  ['616', 'Sin obligaciones fiscales'],
  ['621', 'Incorporación Fiscal'],
  ['622', 'Actividades Agrícolas, Ganaderas, Silvícolas y Pesqueras'],
  ['625', 'Régimen Simplificado de Confianza (RESICO) · Plataformas'],
  ['626', 'Régimen Simplificado de Confianza (RESICO)'],
  ['607', 'Enajenación o Adquisición de Bienes'],
  ['608', 'Demás ingresos'],
  ['610', 'Residentes en el Extranjero sin EP'],
  ['611', 'Ingresos por Dividendos'],
  ['614', 'Ingresos por intereses'],
  ['615', 'Ingresos por obtención de premios'],
  ['620', 'Sociedades Cooperativas de Producción'],
  ['623', 'Opcional para Grupos de Sociedades'],
  ['624', 'Coordinados'],
];

const USOS: [string, string][] = [
  ['G03', 'Gastos en general'],
  ['G01', 'Adquisición de mercancías'],
  ['G02', 'Devoluciones, descuentos o bonificaciones'],
  ['I01', 'Construcciones'],
  ['I04', 'Equipo de cómputo y accesorios'],
  ['I03', 'Equipo de transporte'],
  ['I02', 'Mobiliario y equipo de oficina'],
  ['D01', 'Honorarios médicos, dentales y gastos hospitalarios'],
  ['S01', 'Sin efectos fiscales'],
  ['CP01', 'Pagos'],
];

const fmt = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });

export default function AutofacturaPage() {
  const { token } = useParams<{ token: string }>();
  const [v, setV] = useState<Vista | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [f, setF] = useState({ rfc: '', nombre: '', codigoPostal: '', regimenFiscal: '', usoCFDI: 'G03', email: '', whatsapp: '' });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ serie: string; folio: string; uuid: string; enviado: { email?: string; whatsapp?: string } } | null>(null);

  useEffect(() => {
    fetch(`/api/facturar/${token}`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Link no válido');
        setV(d);
        if (d.clienteHint?.nombre) setF((p) => ({ ...p, nombre: '' }));
      })
      .catch((e) => setLoadErr(e.message));
  }, [token]);

  const t = TEMAS[v?.marca || 'agentia'];
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((p) => ({ ...p, [k]: e.target.value }));

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSending(true);
    try {
      const r = await fetch(`/api/facturar/${token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(f),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'No se pudo generar la factura');
      setDone({ ...d.factura, enviado: d.enviado || {} });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setSending(false);
    }
  }

  const css = `
    .fx *{box-sizing:border-box}
    .fx{min-height:100vh;background:${t.bg};color:#1c231c;font-family:Inter,system-ui,-apple-system,Segoe UI,sans-serif;padding:0 0 40px}
    .fx header{background:${t.ink};color:#fff;padding:22px 16px}
    .fx .wrap{max-width:560px;margin:0 auto;padding:0 16px}
    .fx header .wrap{padding:0}
    .fx h1{margin:0;font-size:22px;letter-spacing:.2px}
    .fx .sub{opacity:.75;font-size:12px;margin-top:3px}
    .fx .bar{height:4px;background:${t.accent}}
    .fx .card{background:#fff;border:1px solid #0000001a;border-radius:14px;padding:18px;margin-top:16px}
    .fx h2{font-size:13px;text-transform:uppercase;letter-spacing:.08em;color:${t.ink};margin:0 0 12px}
    .fx table{width:100%;border-collapse:collapse;font-size:13px}
    .fx td{padding:7px 0;border-bottom:1px solid #00000012;vertical-align:top}
    .fx td.r{text-align:right;white-space:nowrap;padding-left:10px}
    .fx .tot td{border:0;font-weight:700;font-size:15px;color:${t.ink}}
    .fx label{display:block;font-size:12px;font-weight:600;margin:12px 0 5px;color:#394339}
    .fx input,.fx select{width:100%;padding:11px 12px;border:1px solid #0003;border-radius:9px;font-size:16px;background:#fff;color:#1c231c}
    .fx input:focus,.fx select:focus{outline:2px solid ${t.accent};outline-offset:0}
    .fx .hint{font-size:11px;color:#6a746a;margin-top:4px}
    .fx button.main{margin-top:18px;width:100%;padding:14px;border:0;border-radius:10px;background:${t.ink};color:#fff;font-size:16px;font-weight:700;cursor:pointer}
    .fx button.main:disabled{opacity:.6}
    .fx .err{margin-top:12px;color:#b3261e;font-size:13px;background:#fdecea;border-radius:8px;padding:10px}
    .fx .dl{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px}
    .fx .dl a{flex:1;min-width:140px;text-align:center;padding:12px;border-radius:10px;background:${t.ink};color:#fff;text-decoration:none;font-weight:700}
    .fx .dl a.alt{background:#fff;color:${t.ink};border:1.5px solid ${t.ink}}
    .fx .ok{font-size:34px}
    .fx .row2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
    @media(max-width:420px){.fx .row2{grid-template-columns:1fr}}
  `;

  return (
    <div className="fx">
      <style>{css}</style>
      <header>
        <div className="wrap">
          <h1>{v?.marcaNombre || 'Facturación'}</h1>
          <div className="sub">{v ? t.sub : 'Genera tu factura'}</div>
        </div>
      </header>
      <div className="bar" />
      <div className="wrap">
        {loadErr && <div className="card"><h2>Link no disponible</h2><p>{loadErr}</p></div>}
        {!v && !loadErr && <div className="card">Cargando…</div>}

        {v && (v.estado === 'vencida' || v.estado === 'cancelada') && (
          <div className="card"><h2>Link vencido</h2><p>Este link ya no está activo. Pídele a {v.marcaNombre} que te envíe uno nuevo.</p></div>
        )}

        {v && v.estado === 'facturada' && !done && (
          <div className="card">
            <h2>Esta venta ya está facturada</h2>
            <p>Factura {v.factura?.serie}-{v.factura?.folio}{v.factura?.receptorNombre ? ` a nombre de ${v.factura.receptorNombre}` : ''}.</p>
            <div className="dl">
              <a href={`/api/facturar/${token}/pdf`} target="_blank" rel="noreferrer">Descargar PDF</a>
              <a className="alt" href={`/api/facturar/${token}/xml`}>Descargar XML</a>
            </div>
          </div>
        )}

        {v && v.estado === 'procesando' && !done && (
          <div className="card"><h2>Generando factura…</h2><p>Espera unos segundos y recarga la página.</p></div>
        )}

        {v && v.estado === 'pendiente' && !done && (
          <>
            <div className="card">
              <h2>Tu compra{v.referencia ? ` · ${v.referencia}` : ''}</h2>
              <table>
                <tbody>
                  {v.conceptos.map((c, i) => (
                    <tr key={i}>
                      <td>{c.cantidad} × {c.descripcion}</td>
                      <td className="r">{fmt(c.cantidad * c.valorUnitario)}</td>
                    </tr>
                  ))}
                  <tr><td>Subtotal</td><td className="r">{fmt(v.subtotal)}</td></tr>
                  <tr><td>IVA 16%</td><td className="r">{fmt(v.iva)}</td></tr>
                  <tr className="tot"><td>Total</td><td className="r">{fmt(v.total)}</td></tr>
                </tbody>
              </table>
            </div>

            <form className="card" onSubmit={enviar}>
              <h2>Tus datos fiscales</h2>
              <div className="hint">Captúralos tal como aparecen en tu Constancia de Situación Fiscal.</div>

              <label>RFC</label>
              <input value={f.rfc} onChange={set('rfc')} placeholder="XAXX010101000" maxLength={13} autoCapitalize="characters" required />

              <label>Nombre o razón social</label>
              <input value={f.nombre} onChange={set('nombre')} placeholder={v.clienteHint?.nombre || 'Sin régimen de capital (sin S.A. de C.V.)'} required />
              <div className="hint">Sin el régimen societario (ej. “MI EMPRESA” y no “MI EMPRESA S.A. DE C.V.”).</div>

              <div className="row2">
                <div>
                  <label>Código postal fiscal</label>
                  <input value={f.codigoPostal} onChange={set('codigoPostal')} inputMode="numeric" maxLength={5} placeholder="97000" required />
                </div>
                <div>
                  <label>Uso del CFDI</label>
                  <select value={f.usoCFDI} onChange={set('usoCFDI')} required>
                    {USOS.map(([k, n]) => <option key={k} value={k}>{k} · {n}</option>)}
                  </select>
                </div>
              </div>

              <label>Régimen fiscal</label>
              <select value={f.regimenFiscal} onChange={set('regimenFiscal')} required>
                <option value="">Selecciona…</option>
                {REGIMENES.map(([k, n]) => <option key={k} value={k}>{k} · {n}</option>)}
              </select>

              <label>Correo para recibirla (opcional)</label>
              <input type="email" value={f.email} onChange={set('email')} placeholder="tucorreo@ejemplo.com" />

              <label>WhatsApp para recibirla (opcional)</label>
              <input value={f.whatsapp} onChange={set('whatsapp')} inputMode="tel" placeholder="10 dígitos" />

              {error && <div className="err">{error}</div>}
              <button className="main" disabled={sending}>{sending ? 'Generando factura…' : `Generar factura · ${fmt(v.total)}`}</button>
              <div className="hint" style={{ marginTop: 10 }}>Al generar la factura se timbra ante el SAT y ya no se puede modificar.</div>
            </form>
          </>
        )}

        {done && (
          <div className="card" style={{ textAlign: 'center' }}>
            <div className="ok">✅</div>
            <h2 style={{ marginTop: 6 }}>¡Tu factura está lista!</h2>
            <p style={{ margin: '4px 0' }}>Factura {done.serie}-{done.folio}</p>
            <div className="hint" style={{ wordBreak: 'break-all' }}>UUID {done.uuid}</div>
            <div className="dl">
              <a href={`/api/facturar/${token}/pdf`} target="_blank" rel="noreferrer">Descargar PDF</a>
              <a className="alt" href={`/api/facturar/${token}/xml`}>Descargar XML</a>
            </div>
            {(done.enviado.email || done.enviado.whatsapp) && (
              <p className="hint" style={{ marginTop: 14 }}>
                También te la enviamos {done.enviado.email ? `a ${done.enviado.email}` : ''}{done.enviado.email && done.enviado.whatsapp ? ' y ' : ''}{done.enviado.whatsapp ? 'por WhatsApp' : ''}.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
