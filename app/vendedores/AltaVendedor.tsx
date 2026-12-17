'use client';

import { useState } from 'react';

export function AltaVendedor() {
  const [nombre, setNombre] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [ciudad, setCiudad] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [listo, setListo] = useState<{ link?: string; panel?: string; yaExistia?: boolean } | null>(null);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/vendedores', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre, whatsapp, ciudad }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'No se pudo registrar.');
      setListo(j);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar.');
    } finally {
      setBusy(false);
    }
  }

  if (listo) {
    return (
      <div className="mt-8 rounded-2xl border border-[#4CAF50] bg-[#12301A] p-5">
        {listo.yaExistia ? (
          <p className="font-semibold">Ya estabas registrado. Te reenviamos tu link y tu panel por WhatsApp. 💚</p>
        ) : (
          <>
            <p className="text-lg font-bold">¡Listo! Ya eres vendedor de Agentia 💚</p>
            <p className="mt-3 text-sm text-[#A5D6A7]">Tu link personal (compártelo con los negocios):</p>
            <p className="mt-1 break-all rounded-lg bg-[#080D10] p-2 font-mono text-[#5CF07A]">{listo.link}</p>
            <button
              type="button"
              onClick={() => navigator.clipboard?.writeText(listo.link || '')}
              className="mt-2 rounded-lg bg-[#4CAF50] px-3 py-2 text-sm font-bold text-[#06210D]"
            >
              Copiar mi link
            </button>
            <p className="mt-4 text-sm">
              <a href={listo.panel} className="font-semibold text-[#5CF07A] underline">Abrir mi panel</a> ·{' '}
              <a href="/vendedores/guia" className="font-semibold text-[#5CF07A] underline">Leer la guía de venta</a>
            </p>
            <p className="mt-3 text-xs text-[#A5D6A7]/80">También te lo mandamos por WhatsApp. Guarda el link de tu panel: es solo tuyo.</p>
          </>
        )}
      </div>
    );
  }

  const campo = 'w-full rounded-lg border border-[#1E3524] bg-[#0F1C13] px-3 py-3 text-[#E8F5E9] outline-none focus:border-[#4CAF50]';
  return (
    <form onSubmit={enviar} className="mt-8 space-y-3">
      <input className={campo} placeholder="Tu nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} required minLength={3} />
      <input className={campo} placeholder="Tu WhatsApp (10 dígitos)" inputMode="tel" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} required />
      <input className={campo} placeholder="Tu ciudad" value={ciudad} onChange={(e) => setCiudad(e.target.value)} />
      {error && <p className="text-sm text-red-400">{error}</p>}
      <button disabled={busy} className="w-full rounded-xl bg-[#4CAF50] py-3 text-base font-extrabold text-[#06210D] disabled:opacity-60">
        {busy ? 'Registrando…' : 'Quiero mi link de vendedor'}
      </button>
      <p className="text-center text-xs text-[#A5D6A7]/70">Te mandamos tu link y la guía por WhatsApp.</p>
    </form>
  );
}
