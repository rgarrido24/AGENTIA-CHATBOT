'use client';

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { CheckCircle2, Gift, Loader2, Wallet } from 'lucide-react';
import QRCode from 'qrcode';
import { getTenant, tenantBienvenida, tenantCashbackPct, tenantRecompensa, type TenantConfig } from '@/lib/wallet-tenant';
import { formatPuntos, loyaltyInputClass, loyaltyLabelClass, type LoyaltyClienteUi } from './_ui';
import { CumpleCampo } from './CumpleCampo';

/** iPhone/iPad: Google Wallet no guarda pases ahí; se le enseña su tarjeta en pantalla. */
function esIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function AltaClienteForm({ tenantId, tenant: tenantProp }: { tenantId: string; tenant?: TenantConfig }) {
  const tenant = tenantProp ?? getTenant(tenantId);
  const accent = tenant?.colorAcento ?? '#F2691F';
  const primary = tenant?.colorPrimario ?? '#1E2340';
  const negocioNombre = tenant?.nombre ?? 'nuestro negocio';
  const logoUrl = tenant?.logoUrl;
  const [logoOk, setLogoOk] = useState(true);

  const rec = tenant ? tenantRecompensa(tenant) : { modelo: 'cashback' as const, parametro: 1 };
  const isSellos = rec.modelo === 'sellos';
  const meta = rec.parametro;
  const bienvenida = tenant ? tenantBienvenida(tenant) : 0;
  const premio = tenant?.premio?.trim();
  const unidad = (n: number) => (isSellos ? (Math.round(n) === 1 ? 'sello' : 'sellos') : Math.round(n) === 1 ? 'punto' : 'puntos');
  const promesa = isSellos
    ? `Junta ${meta} sellos y llévate ${premio || 'tu premio'}`
    : `Te regresamos el ${tenant ? tenantCashbackPct(tenant) : 1}% de lo que compras para tu próxima visita`;

  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [cumple, setCumple] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cliente, setCliente] = useState<LoyaltyClienteUi | null>(null);
  const [esNuevo, setEsNuevo] = useState(false);
  const [bono, setBono] = useState(0);
  const [walletLoading, setWalletLoading] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [ios, setIos] = useState(false);
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => setIos(esIos()), []);

  const walletEndpoint = useMemo(() => (tenantId === 'carnitas_granada' ? '/api/wallet/carnitas' : `/api/wallet/${tenantId}`), [tenantId]);

  useEffect(() => {
    if (!cliente) return;
    QRCode.toDataURL(cliente.telefono, { margin: 1, width: 360 }).then(setQr).catch(() => setQr(null));
  }, [cliente]);

  async function abrirWallet(c: LoyaltyClienteUi) {
    setWalletLoading(true);
    setWalletError(null);
    try {
      const res = await fetch(walletEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clienteId: c.id,
          clienteNombre: (c.nombreCompleto || c.nombre).trim(),
          telefono: c.telefono,
          puntosActuales: c.puntos,
        }),
      });
      const json = (await res.json()) as { saveUrl?: string; error?: string };
      if (!res.ok || !json.saveUrl) throw new Error(json.error ?? 'No se pudo abrir Google Wallet');
      window.location.href = json.saveUrl;
    } catch (e) {
      setWalletError(e instanceof Error ? e.message : 'No se pudo abrir Google Wallet');
    } finally {
      setWalletLoading(false);
    }
  }

  async function registrar() {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/loyalty/${tenantId}/alta`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombreCompleto: nombre, telefono, fechaNacimiento: cumple }),
      });
      const json = (await res.json()) as { cliente?: LoyaltyClienteUi; esNuevo?: boolean; bono?: number; error?: string };
      if (!res.ok || !json.cliente) throw new Error(json.error ?? 'No se pudo registrar');
      setCliente(json.cliente);
      setEsNuevo(Boolean(json.esNuevo));
      setBono(json.bono ?? 0);
      // Android: un solo toque, se va directo a guardarla en Google Wallet
      if (!ios) void abrirWallet(json.cliente);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo registrar');
    } finally {
      setSubmitting(false);
    }
  }

  const listo = nombre.trim().length > 1 && telefono.replace(/\D/g, '').length >= 10;
  const saldo = cliente ? cliente.puntos : 0;

  return (
    <div
      className="min-h-screen text-white"
      style={{ backgroundColor: primary, ...({ '--loyalty-primary': primary, '--loyalty-accent': accent } as Record<string, string>) } as CSSProperties & Record<string, string>}
    >
      <div className="mx-auto max-w-md px-4 py-8">
        <div className="mb-6 text-center">
          {logoUrl && logoOk ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt={negocioNombre} className="mx-auto mb-4 h-24 w-auto object-contain" onError={() => setLogoOk(false)} />
          ) : null}
          <h1 className="font-[family-name:var(--font-space)] text-3xl font-bold tracking-tight">
            Tu tarjeta de {negocioNombre}
          </h1>
          <p className="mt-3 text-base font-semibold" style={{ color: accent }}>
            {promesa}
          </p>
          {bienvenida > 0 ? (
            <p className="mx-auto mt-3 inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-bold" style={{ backgroundColor: `${accent}26`, color: accent }}>
              <Gift className="h-4 w-4" /> Te regalamos {bienvenida} {unidad(bienvenida)} al registrarte
            </p>
          ) : null}
        </div>

        {!cliente ? (
          <div className="rounded-3xl border border-white/10 bg-white/[0.04] p-5">
            <div className="space-y-4">
              <div>
                <label className={loyaltyLabelClass()} htmlFor="nombre">Tu nombre</label>
                <input id="nombre" type="text" autoComplete="name" placeholder="María López" value={nombre} disabled={submitting} onChange={(e) => setNombre(e.target.value)} className={loyaltyInputClass()} />
              </div>
              <div>
                <label className={loyaltyLabelClass()} htmlFor="telefono">Tu WhatsApp</label>
                <input id="telefono" type="tel" inputMode="numeric" autoComplete="tel" placeholder="999 123 4567" value={telefono} disabled={submitting} onChange={(e) => setTelefono(e.target.value)} className={loyaltyInputClass()} />
              </div>
              <div>
                <label className={loyaltyLabelClass()}>Tu cumpleaños <span className="font-normal normal-case text-white/40">(opcional)</span></label>
                <CumpleCampo value={cumple} onChange={setCumple} disabled={submitting} selectClass={loyaltyInputClass()} />
              </div>
            </div>
            {error ? <p className="mt-4 text-sm text-red-400">{error}</p> : null}
            <button
              type="button"
              disabled={submitting || !listo}
              onClick={() => void registrar()}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl px-5 py-4 text-base font-bold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              style={{ backgroundColor: accent }}
            >
              {submitting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Wallet className="h-5 w-5" />}
              {submitting ? 'Creando tu tarjeta…' : 'Quiero mi tarjeta'}
            </button>
            <p className="mt-3 text-center text-xs text-white/40">Sin descargar nada. Si ya tenías tarjeta, te enseñamos tu saldo.</p>
          </div>
        ) : (
          <div className="rounded-3xl border p-5" style={{ borderColor: `${accent}59`, backgroundColor: `${accent}14` }}>
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-8 w-8 shrink-0" style={{ color: accent }} />
              <div>
                <p className="font-[family-name:var(--font-space)] text-xl font-bold">
                  {esNuevo ? `¡Listo, ${(cliente.nombre || '').split(' ')[0]}!` : `¡Hola de nuevo, ${(cliente.nombre || '').split(' ')[0]}!`}
                </p>
                {bono > 0 ? <p className="text-sm text-white/80">🎁 Ya tienes {Math.round(bono)} {unidad(bono)} de regalo</p> : null}
              </div>
            </div>

            {isSellos ? (
              <div className="mt-5 grid grid-cols-5 gap-2">
                {Array.from({ length: meta }, (_, i) => (
                  <div
                    key={i}
                    className="flex aspect-square items-center justify-center rounded-full border-2 text-lg font-bold"
                    style={i < Math.round(saldo) ? { backgroundColor: accent, borderColor: accent, color: '#fff' } : { borderColor: 'rgba(255,255,255,0.25)', color: 'rgba(255,255,255,0.3)' }}
                  >
                    {i < Math.round(saldo) ? '✓' : i + 1}
                  </div>
                ))}
              </div>
            ) : null}
            <p className="mt-4 text-center text-base">
              {isSellos ? (
                <>Llevas <b style={{ color: accent }}>{Math.round(saldo)} de {meta}</b> sellos</>
              ) : (
                <>Tienes <b style={{ color: accent }}>{formatPuntos(saldo)} puntos</b></>
              )}
            </p>

            {ios ? (
              <div className="mt-5 text-center">
                {qr ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={qr} alt="Tu código" className="mx-auto h-44 w-44 rounded-xl bg-white p-2" />
                ) : null}
                <p className="mt-3 text-sm font-semibold">Tómale captura a esta pantalla 📸</p>
                <p className="mt-1 text-sm text-white/60">En caja enseña el código o di tu número: {cliente.telefono}</p>
              </div>
            ) : (
              <div className="mt-5">
                <button
                  type="button"
                  onClick={() => void abrirWallet(cliente)}
                  disabled={walletLoading}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl px-5 py-4 text-base font-bold text-white disabled:opacity-60"
                  style={{ backgroundColor: accent }}
                >
                  {walletLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Wallet className="h-5 w-5" />}
                  {walletLoading ? 'Abriendo Google Wallet…' : 'Guardar en Google Wallet'}
                </button>
                {walletError ? <p className="mt-2 text-center text-xs text-red-400">{walletError}</p> : null}
                <p className="mt-3 text-center text-xs text-white/45">En caja di tu número: {cliente.telefono}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
