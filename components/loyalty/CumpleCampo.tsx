'use client';

import { useEffect, useState } from 'react';

/** Cumpleaños opcional con día y mes (sin año): emite '' o 'MM-DD'. Más rápido que el calendario del celular. */
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export function CumpleCampo({
  value,
  onChange,
  disabled,
  selectClass,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  selectClass: string;
}) {
  const [mes, setMes] = useState(value ? value.split('-')[0] : '');
  const [dia, setDia] = useState(value ? value.split('-')[1] : '');
  // si el padre limpia el valor (nueva venta), se limpian los dos
  useEffect(() => {
    if (!value) {
      setMes('');
      setDia('');
    }
  }, [value]);
  const cambia = (m: string, d: string) => {
    setMes(m);
    setDia(d);
    onChange(m && d ? `${m}-${d}` : '');
  };
  return (
    <div className="grid grid-cols-2 gap-2">
      <select aria-label="Día" disabled={disabled} value={dia} onChange={(e) => cambia(mes, e.target.value)} className={selectClass}>
        <option value="">Día</option>
        {Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, '0')).map((d) => (
          <option key={d} value={d}>
            {Number(d)}
          </option>
        ))}
      </select>
      <select aria-label="Mes" disabled={disabled} value={mes} onChange={(e) => cambia(e.target.value, dia)} className={selectClass}>
        <option value="">Mes</option>
        {MESES.map((m, i) => (
          <option key={m} value={String(i + 1).padStart(2, '0')}>
            {m}
          </option>
        ))}
      </select>
    </div>
  );
}
