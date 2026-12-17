'use client';

import { useState } from 'react';

export function CopiarLink({ link }: { link: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(link);
        setOk(true);
        setTimeout(() => setOk(false), 1500);
      }}
      className="mt-2 rounded-lg bg-[#4CAF50] px-3 py-2 text-sm font-bold text-[#06210D]"
    >
      {ok ? '¡Copiado!' : 'Copiar mi link'}
    </button>
  );
}
