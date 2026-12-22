/** Datos del reclutamiento de volanteros, sin dependencias (los usa el prompt del cerrador). El flujo: lib/volanteros.ts. */
export const VOLANTEROS_TEL = '56 2842 6889';
export const VOLANTEROS_PAGO = 250;
export const VOLANTEROS_CIUDADES = ['Cancún', 'Playa del Carmen', 'Mérida'] as const;

/** Lo que la IA debe saber si alguien pregunta por la chamba fuera del flujo. */
export function volanterosPrompt(): string {
  return [
    'VOLANTEROS (quien busca chamba / trabajo repartiendo volantes, o comenta CHAMBA)',
    `- Contratamos volanteros en Cancún, Playa del Carmen y Mérida: 4 horas repartiendo volantes, $${VOLANTEROS_PAGO} por día, pagados al terminar la jornada. Contratación inmediata.`,
    '- De preferencia con experiencia en campo (volanteo, promoción, encuestas, ventas en la calle), pero pueden postularse todos.',
    '- Para postularse: que escriba la palabra CHAMBA; le haces 5 preguntas y le das su folio.',
    `- Después se comunica al ${VOLANTEROS_TEL} con su folio para ver si cumple con los requisitos.`,
    '- No inventes horarios, lugares, uniformes, ni otros pagos o bonos. Si pregunta algo que no está aquí: que lo vea al comunicarse con su folio.',
  ].join('\n');
}
