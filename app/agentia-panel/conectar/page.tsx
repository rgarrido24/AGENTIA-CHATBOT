'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, Facebook } from 'lucide-react';

type Status = {
  connected: boolean;
  pageId: string | null;
  pageName: string | null;
  igAccountId: string | null;
  connectedAt: string | null;
  canConnect: boolean;
};

const ERRORS: Record<string, string> = {
  cancelled: 'Cancelaste el permiso en Facebook.',
  oauth: 'Facebook no completó el inicio de sesión. Intenta de nuevo.',
  expired: 'La sesión expiró. Intenta de nuevo.',
  no_page: 'Tu cuenta de Facebook no administra la página de Agentia.',
  subscribe: 'Se conectó la página pero Meta rechazó la suscripción de mensajes.',
};

export default function ConectarPage() {
  const [st, setSt] = useState<Status | null>(null);
  const [flash, setFlash] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('ok')) setFlash('Facebook e Instagram conectados correctamente.');
    const e = q.get('error');
    if (e) setErr(ERRORS[e] || 'No se pudo conectar.');
    fetch('/api/agentia-panel/facebook/status', { cache: 'no-store' })
      .then((r) => r.json())
      .then(setSt)
      .catch(() => setErr('No se pudo leer el estado.'));
  }, []);

  return (
    <div className="min-h-screen px-4 py-6" style={{ background: '#0a0f1a', color: '#e2e8f0' }}>
      <div className="mx-auto max-w-xl space-y-5">
        <Link href="/agentia-panel/conversaciones" className="inline-flex items-center gap-1 text-sm text-slate-400">
          <ArrowLeft className="h-4 w-4" /> Volver a conversaciones
        </Link>
        <h1 className="text-xl font-semibold">Conectar Facebook e Instagram</h1>
        <p className="text-sm text-slate-400">
          Al conectar, Agentia recibe los mensajes directos y comentarios de tu página de Facebook y tu cuenta de
          Instagram profesional para mostrarlos en tu bandeja, responderlos y automatizar respuestas. Solo se usan
          estos datos para operar tu bandeja; no se venden ni se usan para publicidad.
        </p>

        {flash && <div className="rounded-lg border border-emerald-700 bg-emerald-950/40 px-3 py-2 text-sm">{flash}</div>}
        {err && <div className="rounded-lg border border-red-800 bg-red-950/40 px-3 py-2 text-sm">{err}</div>}

        <div className="rounded-xl border border-slate-700 p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-medium">
            {st?.connected ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-400" /> Conectada
              </>
            ) : (
              <>No conectada</>
            )}
          </div>
          {st?.connected && (
            <div className="text-sm text-slate-400">
              <div>Página: {st.pageName || st.pageId}</div>
              <div>Instagram: {st.igAccountId ? `@cuenta ${st.igAccountId}` : 'no vinculado a la página'}</div>
            </div>
          )}
        </div>

        {st?.canConnect ? (
          <a
            href="/api/agentia-panel/facebook/connect"
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white"
          >
            <Facebook className="h-4 w-4" />
            {st.connected ? 'Reconectar Facebook e Instagram' : 'Conectar Facebook e Instagram'}
          </a>
        ) : (
          st && <p className="text-xs text-slate-500">La conexión solo puede iniciarla el administrador.</p>
        )}
      </div>
    </div>
  );
}
