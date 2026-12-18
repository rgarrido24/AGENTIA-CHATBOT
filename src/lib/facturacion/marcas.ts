// Configuración de marcas para Garrido Holdings S.A.S.
// RFC único: GHO2606309U4

import { Marca, MarcaConfig } from './types';

export const MARCAS_CONFIG: Record<Marca, MarcaConfig> = {
  agentia: {
    nombre: process.env.CSPLUG_EMISOR_NOMBRE || 'GARRIDO HOLDINGS S.A.S.', // Debe ser EXACTO a la constancia del SAT (sin régimen societario si así viene). Ajustable con CSPLUG_EMISOR_NOMBRE.
    rfc: 'GHO2606309U4',
    regimenFiscal: '601',              // General de Ley Personas Morales
    codigoPostal: process.env.CSPLUG_CP_AGENTIA || '97000',
    serie: process.env.CSPLUG_SERIE_AGENTIA || 'AG',
  },
  cwf: {
    nombre: process.env.CSPLUG_EMISOR_NOMBRE || 'GARRIDO HOLDINGS S.A.S.',
    rfc: 'GHO2606309U4',
    regimenFiscal: '601',
    codigoPostal: process.env.CSPLUG_CP_CWF || '97000',
    serie: process.env.CSPLUG_SERIE_CWF || 'CW',
  },
};

export function getMarcaConfig(marca: Marca): MarcaConfig {
  const config = MARCAS_CONFIG[marca];
  if (!config) throw new Error(`Marca desconocida: ${marca}`);
  return config;
}
