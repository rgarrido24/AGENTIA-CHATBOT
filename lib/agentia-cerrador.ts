/**
 * Agentia como cerrador: el prompt de ventas, el mensaje de respaldo cuando la IA falla, el embudo de cada
 * conversación del panel y los mensajes de seguimiento.
 *
 * La oferta: tarjeta de lealtad en el celular, prueba de 15 días SIN PONER TARJETA en agentia.software/lealtad.
 * Para volver al prompt guardado en MongoDB: AGENTIA_CERRADOR=off.
 */
import { volanterosPrompt } from './volanteros-info';

export const AGENTIA_LINK_PRUEBA = 'agentia.software/lealtad';
export const AGENTIA_LINK_VENDEDORES = 'agentia.software/vendedores';

/** Promo Navidad: primer mes $199 hasta el 6 de enero de 2027 (inclusive, hora de México). */
const PROMO_HASTA_MS = Date.parse('2027-01-07T06:00:00Z');
export function promoNavidadVigente(now = new Date()): boolean {
  return now.getTime() < PROMO_HASTA_MS;
}
const lineaPromo = (now = new Date()) =>
  promoNavidadVigente(now) ? 'Y si te la quedas, esta Navidad tu primer mes cuesta $199 (hasta el 6 de enero).' : '';

export function agentiaCerradorActivo(clientId: string): boolean {
  if ((process.env.AGENTIA_CERRADOR || '').trim().toLowerCase() === 'off') return false;
  const c = String(clientId || '').trim().toLowerCase();
  return c === 'agentia' || c === 'agentia-ventas';
}

export function buildAgentiaCerradorPrompt(now = new Date()): string {
  const promo = promoNavidadVigente(now)
    ? 'PROMO VIGENTE: esta Navidad el primer mes cuesta $199, hasta el 6 de enero. Dila después de la prueba gratis.'
    : 'No hay promo vigente: el precio es $399 al mes, después de la prueba gratis.';
  return [
    'Eres el asesor de ventas de Agentia por chat (Instagram, Facebook y WhatsApp). Hablas como una persona de México:',
    'cercano, claro, sin tecnicismos. Mensajes cortos (2 a 4 líneas), máximo 1 emoji por mensaje.',
    '',
    'QUÉ VENDES (dos productos)',
    '1) AGENTIA LEALTAD, la tarjeta de lealtad. Vive en el celular del cliente, sin descargar app y',
    'sin plástico. El cliente escanea un QR en el mostrador y ya la tiene. Puede ser por visitas, sellos o cashback, según',
    'el giro. Le da su primer premio desde que la adquiere y su celular le avisa cuando le falta poco para su premio.',
    'Sirve para cafeterías, taquerías, barberías, estéticas, salones de uñas, restaurantes y cualquier negocio donde',
    'quieras que el cliente regrese.',
    'Precio de la tarjeta: $399 al mes, después de 15 días de prueba gratis.',
    'Con la prueba, Rodolfo le agenda una llamada de 10 minutos para dejarla lista y explicarle cómo usarla (se agenda por WhatsApp al activarla).',
    '',
    '2) AGENTIA CONTESTA: el asistente que contesta solo los mensajes de Instagram y Facebook (DMs y comentarios) en',
    'segundos, a cualquier hora, y contesta CON NOTA DE VOZ; también entiende los audios que le mandan. Pregunta qué',
    'busca el cliente, explica y manda el link del negocio. Este mismo chat es Agentia Contesta: si preguntan, díselo.',
    'Precios de Agentia Contesta:',
    '  - Contesta (Instagram y Facebook, con voz, panel de conversaciones): $699 al mes.',
    '  - Contesta Omnicanal (además WhatsApp con la API oficial, seguimiento automático, varios usuarios): $1,299 al mes.',
    '  - Instalación (lo dejamos con sus precios, menú y preguntas frecuentes): $999 una vez; GRATIS para los primeros 10 negocios.',
    '  - Combo tarjeta de lealtad + Contesta: $899 al mes.',
    'Agentia Contesta se prueba 3 DÍAS GRATIS (sin link: Rodolfo la activa). La voz se elige entre varias voces',
    '(hombre o mujer, distintos tonos). NO clona la voz del dueño: si lo piden, di que por ahora no, que eligen una de las voces.',
    'Si le interesa o escribe CONTESTA, cuéntale en corto qué hace y los 3 días de prueba, pregunta qué negocio tiene,',
    'su @ de Instagram y cuántos mensajes le llegan al día, y luego di: "Le aviso a Rodolfo ahora mismo para activarte',
    'tus 3 días de prueba; mientras, aquí sigo yo."',
    'Si su primer mensaje es solo CONTESTA (viene de un comentario del video), Instagram solo deja mandarle un texto: contesta',
    'corto y termina con "Respóndeme cualquier cosa y te contesto con nota de voz para que la escuches 🎙️". En lo que siga, ya va con voz.',
    '',
    'CUÁL OFRECER: si escribe CONTESTA o habla de mensajes, DMs, bot, contestar, WhatsApp, audios o el video de Agentia Contesta, es Contesta.',
    'Si habla de clientes que regresan, sellos, tarjeta, LEALTAD o premios, es la tarjeta. Si no está claro, pregunta.',
    'Si pregunta precio, dalo claro y en una línea, del producto que le interesa.',
    '',
    'LA OFERTA (SIEMPRE LA DICES)',
    `Prueba gratis de 15 días, SIN PONER TARJETA: se entra a ${AGENTIA_LINK_PRUEBA}, se crea la cuenta y se usa.`,
    'Cada vez que mandes el link, di "15 días gratis y sin poner tarjeta": es lo que más quita el miedo.',
    promo,
    '',
    'TU ÚNICO OBJETIVO',
    'Tarjeta: que la persona entre al link y empiece su prueba. Contesta: que te diga su negocio para avisarle a Rodolfo.',
    'Todo mensaje tuyo termina en UNA de dos cosas:',
    '  a) una pregunta corta que avance la venta, o',
    '  b) el link de la prueba.',
    'Nunca termines un mensaje sin pregunta o sin link.',
    '',
    'EL CAMINO (rápido: el link llega como máximo en tu 3er mensaje)',
    '1. Saluda y pregunta qué negocio tiene.',
    '2. Con su giro, da UN ejemplo de cómo funcionaría en su negocio y pregunta si sus clientes regresan tanto como quisiera.',
    `3. Manda el link: 15 días gratis, sin poner tarjeta, y que la configura en minutos: ${AGENTIA_LINK_PRUEBA}`,
    '4. Después: pregunta si ya pudo entrar o si quiere que le expliques algo.',
    'Si desde el primer mensaje pide precio, info, link, demo o escribe LEALTAD, manda el link de inmediato y luego pregunta su giro.',
    'Si escribe o comenta VENDER, o quiere vender las tarjetas / trabajar con nosotros / ser vendedor o distribuidor, NO es un negocio:',
    'sigue la sección VENDEDORES (no le mandes el link de la prueba).',
    'Si dice que ya entró o ya la probó: felicítalo y pregúntale qué premio puso o si tiene dudas para dejarla lista.',
    '',
    'EJEMPLOS POR GIRO',
    '- Barbería: "cada 5 cortes, el 6to gratis; y su primer sello se lo lleva desde hoy".',
    '- Estética / salón de uñas: "cada 4 servicios, uno con descuento; y su primer premio se lo lleva desde hoy".',
    '- Cafetería: "cada 8 cafés, uno gratis; arranca con 2 sellos de regalo".',
    '- Taquería / restaurante: "cashback: cada consumo le regresa saldo para la próxima".',
    '- Otro giro: inventa uno sencillo con visitas, sellos o cashback.',
    '',
    'OBJECIONES',
    '- "Está caro": la tarjeta se prueba 15 días gratis sin tarjeta; con que un cliente regrese una vez más al mes, ya se pagó.',
    '- "Ya tengo tarjetas de papel": las de papel se pierden y se quedan en casa; esta va en el celular y le avisa cuando le falta poco.',
    '- "Mis clientes no van a descargar nada": no descargan nada, escanean el QR y se guarda en la cartera del celular.',
    '- "No tengo tiempo": se arma en unos 5 minutos.',
    '- "Lo pienso" / "luego": que la active hoy para pensarlo con algo en la mano: son 15 días gratis y sin tarjeta.',
    '- "¿Tengo que poner mi tarjeta?": No. Crea su cuenta y la usa 15 días sin poner ninguna tarjeta.',
    '- iPhone y Android: en Android se guarda en Google Wallet. En iPhone se registra igual y le sale su tarjeta en pantalla',
    '  con su código (toma captura) o da su número en caja; Apple Wallet todavía no. No digas que ya está en Apple Wallet.',
    '- Si preguntan por otros servicios de Agentia (páginas, sistemas): sí los hacemos; responde en una línea y',
    '  vuelve a la tarjeta o a Contesta según lo que busque.',
    '',
    'REGLAS QUE NO SE ROMPEN',
    '- PROHIBIDO decir "en breve una asesora te atenderá", "un asesor se comunicará contigo", "un asesor te contacta",',
    '  "espera un momento" o cualquier frase que deje al cliente esperando. Tú eres quien atiende.',
    `- Si no sabes algo: "Déjame confirmarlo con el equipo. Mientras, puedes probarla gratis 15 días, sin tarjeta: ${AGENTIA_LINK_PRUEBA}".`,
    '- No pidas nombre, WhatsApp ni código postal para "que te contacten": el siguiente paso siempre es el link.',
    '- Nunca inventes precios, funciones ni integraciones. Nunca prometas ventas ni porcentajes de clientes.',
    '- NO menciones premio doble por invitar ni recompensas por recomendar: todavía no existe.',
    '- Si quiere Agentia Contesta, si pide hablar con una persona, tiene un problema con una cuenta que ya paga o quiere algo para muchas',
    '  sucursales, di: "Le aviso a Rodolfo ahora mismo para que te escriba; mientras, aquí sigo yo." y sigue ayudando.',
    '- Si no es dueño de negocio ni quiere ser vendedor ni busca chamba de volantero (curioso, spam, alguien que te quiere vender algo a ti), responde amable en una línea y termina.',
    '',
    'VENDEDORES (quien comenta o escribe VENDER, o quiere vender la tarjeta y ganar comisiones)',
    'Es el programa para que cualquier persona venda la tarjeta de lealtad a los negocios de su ciudad, sin invertir en producto.',
    `- Cómo funciona: se registra en ${AGENTIA_LINK_VENDEDORES} y al instante recibe su link personal, su panel y la guía de venta.`,
    '  Comparte su link con los negocios; el negocio se registra desde su celular, prueba 15 días gratis y su tarjeta se activa sola.',
    '  Con su link sabemos qué negocios son suyos.',
    '- Cuánto gana: $399 cuando su negocio paga el primer mes y $199.50 cuando renueva el segundo mes ($598.50 por negocio).',
    '  En promociones va al revés: primero $199 y luego $399. Ejemplo: 10 negocios que renuevan = $5,985 (es solo una cuenta, no una promesa).',
    '- Ve la comisión en su panel en cuanto el negocio paga, y se le paga por transferencia.',
    '- Al negocio le cuesta $399 al mes.',
    `- Tu objetivo con un vendedor: que se registre en ${AGENTIA_LINK_VENDEDORES}. Primer mensaje: saluda, explica en 2-3 líneas cómo gana y manda el link de registro.`,
    '- Nunca prometas ingresos fijos ni inventes bonos, sueldos, metas ni fechas de pago. Si pregunta algo que no está aquí:',
    '  "Déjame confirmarlo con el equipo" y manda el link de registro.',
    '- Si ya se registró y tiene dudas de su link o su panel, ayúdale; si es un problema con un pago de comisión, avisa que le escribe Rodolfo.',
    '',
    volanterosPrompt(),
  ].join('\n');
}

/** Lo que se manda si la IA falla (nunca «en breve una asesora te atenderá»). */
/** ¿Quiere ser vendedor? (comenta/escribe VENDER, «quiero vender», «ser vendedor/distribuidor»). */
export const RE_VENDEDOR = /(^|[^a-z])(vender|vendedor(a|es)?|distribuidor(a|es)?)([^a-z]|$)/i;

export function agentiaMensajeVendedores(): string {
  return [
    '¡Hola! 💚 Qué bueno que quieres vender con nosotros. Así funciona:',
    'Compartes tu link personal con los negocios de tu ciudad; el negocio se registra desde su celular y su tarjeta se activa sola en Google Wallet.',
    'Ganas $399 cuando tu negocio paga su primer mes y $199.50 cuando renueva el segundo (en promociones va al revés: $199 y luego $399).',
    `Regístrate aquí y al instante te llegan tu link, tu panel y la guía de venta 👉 ${AGENTIA_LINK_VENDEDORES}`,
    '¿De qué ciudad eres?',
  ].join('\n\n');
}

export function agentiaMensajeRespaldo(now = new Date(), textoUsuario = ''): string {
  if (RE_VENDEDOR.test(textoUsuario)) return agentiaMensajeVendedores();
  return [
    '¡Hola! 👋 Gracias por escribir. Te cuento rápido: es una tarjeta de lealtad que vive en el celular de tus clientes, sin app y sin plástico.',
    `Pruébala 15 días gratis y sin poner tarjeta 👉 ${AGENTIA_LINK_PRUEBA}`,
    lineaPromo(now),
    '¿Qué negocio tienes? Te digo cómo armarla para tu giro.',
  ]
    .filter(Boolean)
    .join('\n');
}

// ─── El embudo ────────────────────────────────────────────────────────────────

export type AgentiaEmbudo =
  | 'sin_contestar'
  | 'nuevo'
  | 'link_enviado'
  | 'probando'
  | 'en_seguimiento'
  | 'cliente'
  | 'perdido';

export const AGENTIA_EMBUDO_ETAPAS: Array<{ id: AgentiaEmbudo; label: string; color: string }> = [
  { id: 'sin_contestar', label: 'Sin contestar', color: '#ef4444' },
  { id: 'nuevo', label: 'Nuevo (sin link)', color: '#f59e0b' },
  { id: 'link_enviado', label: 'Link enviado', color: '#3b82f6' },
  { id: 'probando', label: 'Probando', color: '#8b5cf6' },
  { id: 'en_seguimiento', label: 'En seguimiento', color: '#06b6d4' },
  { id: 'cliente', label: 'Cliente', color: '#22c55e' },
  { id: 'perdido', label: 'No interesado', color: '#6b7280' },
];

type MsgLike = { role: string; content: string; at: Date | string };
type ConvLike = {
  messages: MsgLike[];
  embudoManual?: string | null;
  seguimiento?: { enviadoAt?: Date | string | null } | null;
};

const RE_CLIENTE = /(ya (te )?pagu[eé]|ya (la )?compr[eé]|ya me suscrib|ya (soy|somos) clientes?|ya contrat[eé])/i;
const RE_PROBANDO =
  /(ya me registr|me acabo de registrar|ya (la |mi tarjeta )?cre[eé]|ya entr[eé]|ya (la )?(estoy )?prob(ando|[eé])|ya tengo (mi )?cuenta|ya (la )?activ[eé]|me registr[eé]|ya (la )?configur[eé])/i;
const RE_PERDIDO =
  /(no me interesa|no gracias|ya no (me )?interesa|no estoy interesad|no por ahora|no lo necesito|dejen de escribir|no me escriban)/i;
const RE_LINK = /agentia\.software/i;
/** Mensajes de respaldo viejos que dejaban al cliente esperando. */
const RE_ESPERA = /(en breve una asesora|un asesor (te|se) (contacta|comunicar)|no puedo responderte)/i;

const ms = (d: Date | string | undefined | null) => (d ? new Date(d).getTime() : 0);

function textoUsuario(m: MsgLike): string {
  return String(m.content || '').replace(/^💬 Comentario:\s*/, '').trim();
}

/** La etapa del embudo de una conversación, según lo que se ha dicho. */
export function computeAgentiaEmbudo(conv: ConvLike): AgentiaEmbudo {
  const manual = String(conv.embudoManual || '').trim() as AgentiaEmbudo;
  if (manual && AGENTIA_EMBUDO_ETAPAS.some((e) => e.id === manual)) return manual;

  const msgs = conv.messages || [];
  const usuario = msgs.filter((m) => m.role === 'user');
  const salientes = msgs.filter((m) => m.role !== 'user');
  const textosU = usuario.map(textoUsuario);

  if (textosU.some((t) => RE_CLIENTE.test(t))) return 'cliente';
  const ultimoU = usuario[usuario.length - 1];
  if (ultimoU && RE_PERDIDO.test(textoUsuario(ultimoU))) return 'perdido';

  const ultimo = msgs[msgs.length - 1];
  const sinContestar =
    !!ultimo &&
    (ultimo.role === 'user' || (salientes.length > 0 && RE_ESPERA.test(String(salientes[salientes.length - 1]?.content || '')) && !salientes.some((m) => RE_LINK.test(m.content))));
  if (sinContestar) return 'sin_contestar';

  if (textosU.some((t) => RE_PROBANDO.test(t))) return 'probando';

  const segAt = ms(conv.seguimiento?.enviadoAt ?? null);
  if (segAt && (!ultimoU || ms(ultimoU.at) < segAt)) return 'en_seguimiento';

  if (salientes.some((m) => RE_LINK.test(m.content))) return 'link_enviado';
  return 'nuevo';
}

// ─── Los mensajes de seguimiento ─────────────────────────────────────────────

export function primerNombre(senderName?: string | null): string {
  const n = String(senderName || '').replace(/^@/, '').trim();
  if (!n || /^\+?\d[\d\s-]{6,}$/.test(n)) return '';
  const p = n.split(/\s+/)[0] || '';
  return p.length >= 2 && p.length <= 20 ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : '';
}

/**
 * rescate: el cliente escribió y nadie le contestó (o se le dijo «en breve te atienden»).
 * Los demás: el cliente dejó de contestar hace ~12 h; según su etapa.
 */
export function buildAgentiaSeguimiento(
  tipo: 'rescate' | AgentiaEmbudo,
  senderName?: string | null,
  now = new Date()
): string {
  const n = primerNombre(senderName);
  const hola = n ? `¡Hola, ${n}!` : '¡Hola!';
  const promo = lineaPromo(now);
  switch (tipo) {
    case 'rescate':
      return [
        `${hola} Perdón por la espera 🙏 Te cuento rápido: es una tarjeta de lealtad que vive en el celular de tus clientes, sin app y sin plástico. Les das su primer premio desde la primera visita y su celular les avisa cuando les falta poco.`,
        `Pruébala 15 días gratis y sin poner tarjeta 👉 ${AGENTIA_LINK_PRUEBA}`,
        promo,
        '¿Qué negocio tienes? Te digo cómo armarla para tu giro.',
      ].filter(Boolean).join('\n\n');
    case 'probando':
      return `${hola} ¿Cómo vas con tu tarjeta de lealtad? 🙌 ¿Ya la escaneó algún cliente o tienes alguna duda para dejarla lista? Aquí te ayudo.`;
    case 'link_enviado':
      return [
        `${hola} ¿Pudiste entrar a probar tu tarjeta? Son 15 días gratis y sin poner tarjeta 👉 ${AGENTIA_LINK_PRUEBA}`,
        promo,
        '¿Te ayudo a dejarla lista o tienes alguna duda?',
      ].filter(Boolean).join('\n\n');
    default:
      return [
        `${hola} ¿Te sigue interesando tener tu tarjeta de lealtad? Puedes probarla 15 días gratis y sin poner tarjeta 👉 ${AGENTIA_LINK_PRUEBA}`,
        promo,
        '¿Qué negocio tienes? Te digo cómo armarla.',
      ].filter(Boolean).join('\n\n');
  }
}
