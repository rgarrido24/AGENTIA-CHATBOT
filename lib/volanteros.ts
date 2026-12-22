/**
 * Reclutamiento de volanteros (Cancún, Playa del Carmen y Mérida). Solo servidor.
 *
 * Quien escribe o comenta CHAMBA (o «volante», «volantero») a Agentia entra a un flujo fijo, sin IA:
 *   nombre → edad → ciudad → experiencia en campo → días disponibles → folio VOL-0001, VOL-0002… (uno por candidato)
 * y se le dice que se comunique al número de reclutamiento con su folio para ver si cumple los requisitos.
 * Los candidatos quedan en `volanteros_candidatos` y se ven en /admin/volanteros.
 * Si a media entrevista deja de contestar más de 3 días, la sesión se cierra y vuelve a contestar la IA.
 */
import { getMongoDb } from '@/lib/mongodb';
import { notifyOwner } from '@/lib/loyalty-security';

export const CANDIDATOS = 'volanteros_candidatos';
const CONTADOR = 'volanteros_contador';
import { VOLANTEROS_PAGO, VOLANTEROS_TEL } from './volanteros-info';
export { VOLANTEROS_PAGO, VOLANTEROS_TEL, volanterosPrompt } from './volanteros-info';
const VIGENCIA_MS = 3 * 24 * 60 * 60 * 1000;

export type PasoVolantero = 'nombre' | 'edad' | 'ciudad' | 'experiencia' | 'dias' | 'listo' | 'cancelado';
export type CandidatoVolantero = {
  canal: string;
  senderId: string;
  nombreRed?: string;
  whatsapp?: string;
  paso: PasoVolantero;
  datos: { nombre?: string; edad?: number; ciudad?: string; experiencia?: string; dias?: string };
  folio?: string;
  createdAt: Date;
  updatedAt: Date;
  completadoAt?: Date;
};

const norm = (s: string) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/^💬 comentario:\s*/, '')
    .trim();

/** ¿Pide la chamba? CHAMBA, «volante(s)», «volantero(a)(s)», «repartir volantes». */
export const RE_CHAMBA = /(^|[^a-z])(chamba|volantes?|volanter[oa]s?|volanteo)([^a-z]|$)/;
export const pideChamba = (texto: string) => RE_CHAMBA.test(norm(texto));
const RE_CANCELAR = /^(cancelar|cancela|salir|ya no|no me interesa|stop)\b/;

export function volanterosMensajeInicio(): string {
  return [
    '¡Hola! 🙌 Estamos contratando volanteros en Cancún, Playa del Carmen y Mérida.',
    `📍 4 horas repartiendo volantes\n💵 $${VOLANTEROS_PAGO} por día, pagados al terminar la jornada\n⚡ Contratación inmediata\n⭐ De preferencia con experiencia en campo`,
    'Te hago 5 preguntas rápidas y te doy tu folio.',
    '1/5 · ¿Cuál es tu nombre completo?',
  ].join('\n\n');
}

const PREGUNTA: Record<'nombre' | 'edad' | 'ciudad' | 'experiencia' | 'dias', string> = {
  nombre: '1/5 · ¿Cuál es tu nombre completo?',
  edad: '2/5 · ¿Cuántos años tienes?',
  ciudad: '3/5 · ¿En qué ciudad quieres trabajar: Cancún, Playa del Carmen o Mérida?',
  experiencia:
    '4/5 · ¿Has trabajado en campo antes (volanteo, promoción, encuestas, ventas en la calle)? Cuéntame dónde y cuánto tiempo, o dime «no».',
  dias: '5/5 · ¿Qué días de la semana puedes trabajar?',
};

function ciudadDe(t: string): string | null {
  const s = norm(t);
  if (/cancun/.test(s)) return 'Cancún';
  if (/playa|carmen|pdc/.test(s)) return 'Playa del Carmen';
  if (/merida/.test(s)) return 'Mérida';
  return null;
}

async function siguienteFolio(): Promise<string> {
  const db = await getMongoDb();
  const r = await db
    .collection<{ _id: string; n: number }>(CONTADOR)
    .findOneAndUpdate({ _id: 'folio' }, { $inc: { n: 1 } }, { upsert: true, returnDocument: 'after' });
  const n = Number((r as unknown as { n?: number })?.n ?? (r as unknown as { value?: { n?: number } })?.value?.n ?? 1);
  return `VOL-${String(n).padStart(4, '0')}`;
}

export function volanterosMensajeFolio(nombre: string | undefined, folio: string): string {
  const pila = String(nombre || '').trim().split(/\s+/)[0];
  return [
    `¡Listo${pila ? `, ${pila}` : ''}! ✅ Tu folio es *${folio}*.`,
    `Para ver si cumples con los requisitos, comunícate al *${VOLANTEROS_TEL}* y menciona tu folio.`,
    `Recuerda: 4 horas, $${VOLANTEROS_PAGO} por día pagados al terminar la jornada. ¡Éxito! 💚`,
  ].join('\n\n');
}

/**
 * Atiende a un candidato. Devuelve el mensaje a mandarle, o null si el mensaje no es del flujo de volanteros
 * (entonces contesta la IA como siempre).
 */
export async function atenderVolantero(p: {
  canal: string;
  senderId: string;
  texto: string;
  nombreRed?: string;
  whatsapp?: string;
}): Promise<string | null> {
  if (!p.senderId) return null;
  const texto = String(p.texto ?? '').replace(/^💬 Comentario:\s*/, '').trim();
  const db = await getMongoDb();
  const col = db.collection<CandidatoVolantero>(CANDIDATOS);
  const ahora = new Date();
  const actual = await col.findOne({ canal: p.canal, senderId: p.senderId }, { sort: { createdAt: -1 } });
  const enCurso =
    actual && !['listo', 'cancelado'].includes(actual.paso) && ahora.getTime() - new Date(actual.updatedAt).getTime() < VIGENCIA_MS;

  if (!enCurso) {
    if (!pideChamba(texto)) return null;
    if (actual?.paso === 'listo' && actual.folio) {
      return `¡Hola de nuevo! 🙌 Ya tienes tu folio *${actual.folio}*. Para ver si cumples con los requisitos, comunícate al *${VOLANTEROS_TEL}* y menciona tu folio.`;
    }
    await col.insertOne({
      canal: p.canal,
      senderId: p.senderId,
      nombreRed: p.nombreRed,
      whatsapp: p.whatsapp,
      paso: 'nombre',
      datos: {},
      createdAt: ahora,
      updatedAt: ahora,
    });
    return volanterosMensajeInicio();
  }

  const s = norm(texto);
  const paso = actual!.paso as keyof typeof PREGUNTA;
  if (RE_CANCELAR.test(s)) {
    await col.updateOne({ _id: actual!._id }, { $set: { paso: 'cancelado', updatedAt: ahora } });
    return 'Va, lo dejamos aquí. Si cambias de opinión, escribe CHAMBA y empezamos de nuevo. 🙌';
  }
  if (!texto) return PREGUNTA[paso];
  // Si vuelve a escribir CHAMBA a media entrevista, se le repite la pregunta en la que va
  if (pideChamba(texto) && texto.split(/\s+/).length <= 2) return `Vamos a medias 🙂 ${PREGUNTA[paso]}`;
  // Una pregunta suya (no una respuesta): se contesta corto y se repite la pregunta
  if (/\?\s*$/.test(texto) && paso !== 'experiencia') {
    return `Son 4 horas repartiendo volantes y se pagan $${VOLANTEROS_PAGO} por día al terminar la jornada. Los detalles de lugar y horario te los dan al comunicarte al ${VOLANTEROS_TEL} con tu folio.\n\n${PREGUNTA[paso]}`;
  }

  const set: Record<string, unknown> = { updatedAt: ahora };
  let siguiente: PasoVolantero;
  switch (paso) {
    case 'nombre': {
      if (texto.length < 3) return `¿Me lo escribes completo? ${PREGUNTA.nombre}`;
      set['datos.nombre'] = texto.slice(0, 80);
      siguiente = 'edad';
      break;
    }
    case 'edad': {
      const n = Number((texto.match(/\d{1,2}/) || [])[0]);
      if (!n || n < 14 || n > 80) return `Escríbeme tu edad con número, por ejemplo «24». ${PREGUNTA.edad}`;
      set['datos.edad'] = n;
      siguiente = 'ciudad';
      break;
    }
    case 'ciudad': {
      const c = ciudadDe(texto);
      if (!c) return `Por ahora contratamos en Cancún, Playa del Carmen y Mérida. ${PREGUNTA.ciudad}`;
      set['datos.ciudad'] = c;
      siguiente = 'experiencia';
      break;
    }
    case 'experiencia': {
      set['datos.experiencia'] = texto.slice(0, 300);
      siguiente = 'dias';
      break;
    }
    case 'dias':
    default: {
      set['datos.dias'] = texto.slice(0, 120);
      siguiente = 'listo';
      break;
    }
  }
  set.paso = siguiente;

  if (siguiente !== 'listo') {
    await col.updateOne({ _id: actual!._id }, { $set: set });
    const pila = paso === 'nombre' ? texto.trim().split(/\s+/)[0] : '';
    return `${pila ? `Mucho gusto, ${pila} 🙌\n\n` : ''}${PREGUNTA[siguiente as keyof typeof PREGUNTA]}`;
  }

  const folio = await siguienteFolio();
  set.folio = folio;
  set.completadoAt = ahora;
  await col.updateOne({ _id: actual!._id }, { $set: set });
  const d = { ...actual!.datos, dias: String(set['datos.dias']) };
  void notifyOwner(
    `🧾 Nuevo volantero ${folio}: ${d.nombre ?? '—'}, ${d.edad ?? '—'} años, ${d.ciudad ?? '—'}.\nExperiencia: ${d.experiencia ?? '—'}\nDías: ${d.dias}\n(${p.canal}${p.whatsapp ? ` · ${p.whatsapp}` : ''})\nhttps://agentia.software/admin/volanteros`,
  );
  return volanterosMensajeFolio(d.nombre, folio);
}
