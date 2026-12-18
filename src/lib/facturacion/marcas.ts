// Configuración de marcas para Garrido Holdings
// RFC único: GHO2606309U4
// Datos tomados de la Constancia de Situación Fiscal (22-jul-2026):
//   Razón social: GARRIDO HOLDINGS (sin régimen societario) · Régimen 626 (RESICO) · CP 97345

import { Marca, MarcaConfig } from './types';

const NOMBRE_SAT = process.env.CSPLUG_EMISOR_NOMBRE || 'GARRIDO HOLDINGS';
const REGIMEN = process.env.CSPLUG_REGIMEN || '626'; // 626 = Régimen Simplificado de Confianza
const CP_FISCAL = '97345';

export const MARCAS_CONFIG: Record<Marca, MarcaConfig> = {
  agentia: {
    nombre: NOMBRE_SAT,
    rfc: 'GHO2606309U4',
    regimenFiscal: REGIMEN,
    codigoPostal: process.env.CSPLUG_CP_AGENTIA || CP_FISCAL,
    serie: process.env.CSPLUG_SERIE_AGENTIA || 'AG',
  },
  cwf: {
    nombre: NOMBRE_SAT,
    rfc: 'GHO2606309U4',
    regimenFiscal: REGIMEN,
    codigoPostal: process.env.CSPLUG_CP_CWF || CP_FISCAL,
    serie: process.env.CSPLUG_SERIE_CWF || 'CW',
  },
};

export function getMarcaConfig(marca: Marca): MarcaConfig {
  const config = MARCAS_CONFIG[marca];
  if (!config) throw new Error(`Marca desconocida: ${marca}`);
  return config;
}
