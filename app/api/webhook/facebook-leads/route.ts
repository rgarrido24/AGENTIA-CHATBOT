import { runLeadWhatsAppAutomation } from '@/lib/wa-automation';
import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getMongoDb } from '@/lib/mongodb';
import { notifyPortalNewLeadAfterInsert } from '@/lib/portal-push';
import { fetchMetaLeadById } from '@/lib/facebook-lead-connect';
import { isMetaTestLeadFields } from '@/lib/facebook-test-lead';

const DEFAULT_PUBLIC_ORIGIN = 'https://agentia.software';

function absolutePublicAssetUrl(pathOrUrl: string | null | undefined): string | null {
  const raw = String(pathOrUrl ?? '').trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw;
  const path = raw.startsWith('/') ? raw : `/${raw}`;
  const origin = (process.env.NEXT_PUBLIC_SITE_URL || process.env.AGENTIA_PUBLIC_URL || DEFAULT_PUBLIC_ORIGIN).replace(/\/$/, '');
  return `${origin}${path}`;
}

// ─── Firma Meta (solo cuando viene cabecera x-hub-signature-256) ──────────────
function verifyMetaSignature(body: string, signature: string): boolean {
  const secret = process.env.FB_APP_SECRET;
  if (!secret) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  } catch {
    return false;
  }
}

// ─── GET — Meta webhook verification ─────────────────────────────────────────
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const mode = searchParams.get('hub.mode');
  const token = searchParams.get('hub.verify_token');
  const challenge = searchParams.get('hub.challenge');
  const expected =
    process.env.FB_VERIFY_TOKEN?.trim() ||
    process.env.META_VERIFY_TOKEN?.trim() ||
    '';
  if (mode === 'subscribe' && expected && token === expected) {
    console.log('[fb-leads] webhook verify OK');
    return new NextResponse(challenge, { status: 200 });
  }
  console.warn('[fb-leads] webhook verify FAIL', { mode, hasExpected: Boolean(expected) });
  return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
}

// ─── POST — Recibe leads de Meta Webhook O de Zapier (JSON plano) ─────────────
export async function POST(req: NextRequest) {
  console.log('[FB-LEADS] Handler ejecutado:', new Date().toISOString());
  const rawBody = await req.text();
  try {
    console.log('WEBHOOK RECIBIDO:', JSON.stringify(JSON.parse(rawBody)));
  } catch {
    console.log('WEBHOOK RECIBIDO:', JSON.stringify(rawBody));
  }
  console.log('[fb-leads] POST recibido, bytes:', rawBody.length);

  // Si llega firma de Meta, verificarla. Sin firma → Zapier/externo → continuar.
  const signature = req.headers.get('x-hub-signature-256');
  if (signature) {
    if (!verifyMetaSignature(rawBody, signature)) {
      console.error('[fb-leads] Firma Meta inválida');
      return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
    }
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    console.error('[fb-leads] JSON inválido:', rawBody.slice(0, 200));
    return NextResponse.json({ error: 'Bad JSON' }, { status: 400 });
  }

  payload = normalizeIncomingLeadPayload(payload);
  console.log('[fb-leads] keys:', Object.keys(payload).join(', '));
  console.log('[fb-leads] Payload:', JSON.stringify(payload).slice(0, 500));

  // Meta solo permite UNA URL de callback por objeto (Page): los DMs y comentarios de
  // Facebook/Instagram llegan aquí junto con los leads, así que se reenvían al handler social.
  try {
    const entries = Array.isArray(payload.entry) ? (payload.entry as Array<Record<string, any>>) : [];
    const social = entries
      .map((e) => ({
        ...e,
        messaging: Array.isArray(e?.messaging) ? e.messaging : undefined,
        changes: Array.isArray(e?.changes) ? e.changes.filter((c: any) => c?.field !== 'leadgen') : undefined,
      }))
      .filter((e) => (e.messaging && e.messaging.length) || (e.changes && e.changes.length));
    if (social.length) {
      const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
      const proto = req.headers.get('x-forwarded-proto') ?? 'https';
      const base = host ? `${proto}://${host}` : 'https://agentia.software';
      console.log('[fb-leads] reenviando evento social a /api/webhook:', social.length);
      await fetch(`${base}/api/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ object: payload.object ?? 'page', entry: social }),
      }).catch((e) => console.error('[fb-leads] reenvío social falló:', e));
    }
  } catch (e) {
    console.error('[fb-leads] error al reenviar evento social:', e);
  }

  // Procesar antes de responder: en serverless el handler se corta al devolver 200
  // y notifyPortalNewLead nunca llegaba a ejecutarse en leads reales.
  try {
    await processLead(payload);
    console.error('[PWA PUSH] processLead finalizado OK');
  } catch (err) {
    console.error('[fb-leads] Error al procesar:', err);
  }
  return NextResponse.json({ ok: true });
}

/** Zapier a veces envía el objeto dentro de `body`, `data` o `payload`. Meta webhook usa `entry[]` en la raíz. */
function normalizeIncomingLeadPayload(p: Record<string, unknown>): Record<string, unknown> {
  if (p && Array.isArray(p.entry)) return p;
  const nested = [p.body, p.data, p.payload, p.fields, (p as { lead?: unknown }).lead];
  for (const c of nested) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) continue;
    const o = c as Record<string, unknown>;
    if (Array.isArray(o.entry)) continue;
    const looksZapier =
      'Nombre' in o ||
      'Email' in o ||
      'Whatsapp' in o ||
      'WhatsApp' in o ||
      'full_name' in o ||
      'first_name' in o ||
      'nombre_completo' in o ||
      'phone_number' in o ||
      'whatsapp_number' in o ||
      'email' in o;
    if (looksZapier) {
      console.log('[fb-leads] usando payload anidado (Zapier/plantilla)');
      return o;
    }
  }
  return p;
}

/**
 * Respaldo permanente (solo lectura operativa): la colección `leads_backup` solo debe
 * recibir `insertOne` desde esta app — cero updates, cero deletes.
 * Cada copia conserva los campos del lead + `backedUpAt` + `source_collection`.
 */
async function insertLeadBackup(
  db: Awaited<ReturnType<typeof getMongoDb>>,
  snapshot: Record<string, unknown>
): Promise<void> {
  await db.collection('leads_backup').insertOne({
    ...snapshot,
    backedUpAt: new Date(),
    source_collection: 'leads',
  });
}

// ─── Lookup de reseller/cliente por formId ───────────────────────────────────
type ResellerMatch = { resellerId: string; clientSlug: string; alertNumber?: string } | null;

/**
 * Encuentra el cliente al que pertenece un formId. Si el mismo formId está
 * configurado en MÚLTIPLES clientes (error de configuración que rompería el
 * aislamiento de privacidad), loggea CRITICAL y elige determinísticamente
 * el más reciente por createdAt como fallback — pero deja la advertencia en
 * los logs para que el operador corrija la duplicación.
 */
async function resolveResellerByFormId(formId: string): Promise<ResellerMatch> {
  if (!formId) return null;
  try {
    const db = await getMongoDb();
    const matches = await db
      .collection('leads')
      .find({
        _collection_type: 'reseller_client',
        // $elemMatch: formId y activo deben cumplirse en el MISMO formulario. Con dos condiciones
        // sueltas, un cliente con ese formId apagado y otro formulario activo tambien coincidia
        // (leads de un cliente caian en el panel de otro).
        formularios: { $elemMatch: { formId, activo: true } },
      })
      .project({ resellerId: 1, clientSlug: 1, alertNumber: 1, nombre: 1, createdAt: 1, _id: 0 })
      .toArray();

    if (matches.length === 0) return null;

    if (matches.length > 1) {
      console.error(
        `[fb-leads] ⚠️ CONFLICTO DE PRIVACIDAD: el formId "${formId}" está configurado en ${matches.length} clientes a la vez: ` +
          matches
            .map((m) => `${m.resellerId}/${m.clientSlug} (${m.nombre || 'sin nombre'})`)
            .join(' | ') +
          '. Esto NUNCA debe pasar — los leads quedarán mezclados entre clientes. Corregir en el dashboard del reseller.',
      );
    }

    // Elegir el más reciente determinísticamente cuando hay duplicados
    const chosen = matches.sort((a, b) => {
      const ta = a.createdAt ? new Date(a.createdAt as Date).getTime() : 0;
      const tb = b.createdAt ? new Date(b.createdAt as Date).getTime() : 0;
      return tb - ta;
    })[0];

    return {
      resellerId:  String(chosen.resellerId),
      clientSlug:  String(chosen.clientSlug),
      alertNumber: chosen.alertNumber ? String(chosen.alertNumber) : undefined,
    };
  } catch (err) {
    console.error('[fb-leads] resolveResellerByFormId error:', (err as Error)?.message);
    return null;
  }
}

// ─── Normalización de teléfono (foco Argentina, fallback internacional) ──────
/**
 * Convierte teléfonos en formato local argentino al E.164 que necesita WhatsApp.
 *
 *   "01157550180"     (AR local 11 dígitos)        → "5491157550180"
 *   "1157550180"      (AR 10 dígitos sin prefijo)  → "5491157550180"
 *   "541157550180"    (AR + país pero sin 9 móvil) → "5491157550180"
 *   "5491157550180"   (ya OK)                      → "5491157550180"
 *   "+52 1 5512345678" (México)                    → "5215512345678"  (intacto)
 *
 * Si el número ya tiene un código de país distinto a 54 lo respeta tal cual
 * (10+ dígitos sin `0` inicial = E.164 internacional).
 */
function normalizePhone(raw: string): string {
  let d = (raw || '').replace(/\D/g, '');
  if (!d) return '';

  // Ya en formato AR móvil correcto
  if (d.startsWith('549') && d.length === 13) return d;

  // 54 + 10 dígitos sin el 9 móvil → insertar 9
  if (d.startsWith('54') && d.length === 12) return `549${d.slice(2)}`;

  // Cualquier número internacional con >= 12 dígitos y SIN 0 inicial:
  // ya está en E.164, lo respetamos (MX 52, US 1, ES 34, etc.).
  if (d.length >= 12 && !d.startsWith('0')) return d;

  // Formato local AR con prefijo nacional "0" (11 dígitos típico: 0XX + número)
  if (d.startsWith('0') && d.length === 11) return `549${d.slice(1)}`;

  // 10 dígitos sin prefijo → asumimos AR móvil (CABA, Córdoba, etc.)
  if (d.length === 10) return `549${d}`;

  // 11 dígitos con 9 al inicio (raro pero posible)
  if (d.length === 11 && d.startsWith('9')) return `54${d}`;

  return d;
}

// ─── Resolución de nombre y teléfono con fallbacks ───────────────────────────
/**
 * Los formularios de Meta no comparten un esquema de campos: unos traen
 * "Full Name", otros "First Name" + "Last Name" y otros una pregunta
 * personalizada ("nombre_completo", "nombre"). Este lookup normaliza la clave
 * (minúsculas, sin acentos, espacios/guiones → "_") para que da igual cómo
 * venga escrita en el formulario.
 */
function normalizeFieldKey(key: string): string {
  return String(key)
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s.\-]+/g, '_');
}

function indexFields(...sources: Array<Record<string, unknown> | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const src of sources) {
    if (!src) continue;
    for (const [k, v] of Object.entries(src)) {
      if (v === null || v === undefined) continue;
      const value = Array.isArray(v) ? String(v[0] ?? '') : String(v);
      if (!value.trim()) continue;
      const nk = normalizeFieldKey(k);
      if (!out[nk]) out[nk] = value.trim();
    }
  }
  return out;
}

function firstField(fields: Record<string, string>, keys: string[]): string {
  for (const k of keys) {
    const v = fields[normalizeFieldKey(k)];
    if (v && v.trim()) return v.trim();
  }
  return '';
}

const SIN_NOMBRE = 'Sin nombre';

type ResolvedName = {
  /** Nombre a guardar; "Sin nombre" si ningún campo conocido trajo dato. */
  nombre: string;
  /** El nombre es un @usuario de Instagram, no un nombre real. */
  esUsuarioIg: boolean;
};

/**
 * Resuelve el nombre del lead probando, en orden: full_name →
 * first_name + last_name → nombre_completo → nombre → variantes conocidas.
 * Aplica a todos los clientes y formularios: no hay reglas por form_id.
 */
function resolveLeadName(formFields: Record<string, unknown>): ResolvedName {
  const fields = indexFields(formFields);

  const directo = firstField(fields, ['full_name']);
  const first = firstField(fields, ['first_name']);
  const last = firstField(fields, ['last_name']);
  const compuesto = first ? [first, last].filter(Boolean).join(' ') : '';

  const resuelto =
    directo ||
    compuesto ||
    firstField(fields, [
      'nombre_completo',
      'nombre',
      'name',
      'nombre_y_apellido',
      'nombre_y_apellidos',
    ]);

  if (!resuelto) return { nombre: SIN_NOMBRE, esUsuarioIg: false };

  // Un @usuario de Instagram es el único dato que Meta manda en algunos casos:
  // se usa como nombre, pero marcado para que el panel lo distinga.
  return { nombre: resuelto, esUsuarioIg: resuelto.startsWith('@') };
}

/**
 * Teléfono con la misma lógica de fallback: algunos formularios traen el
 * número bajo `whatsapp_number` en lugar de `phone_number`, y a veces a nivel
 * raíz del payload y no dentro de form_fields.
 */
function resolveLeadPhone(
  formFields: Record<string, unknown>,
  rootPayload?: Record<string, unknown>,
): string {
  const fields = indexFields(formFields, rootPayload);
  return firstField(fields, [
    'phone_number',
    'telefono',
    'phone',
    'whatsapp_number',
    'whatsapp',
    'numero_de_whatsapp',
    'celular',
    'movil',
  ]);
}

// ─── Router: detecta formato y deriva ────────────────────────────────────────
async function processLead(payload: Record<string, unknown>) {
  const isZapier =
    'full_name' in payload ||
    'phone_number' in payload ||
    'email' in payload ||
    'Nombre' in payload ||
    'Whatsapp' in payload ||
    'WhatsApp' in payload ||
    'Email' in payload ||
    'Phone' in payload ||
    'phone' in payload ||
    // Formularios que solo traen las variantes alternativas de nombre/teléfono
    'first_name' in payload ||
    'nombre_completo' in payload ||
    'whatsapp_number' in payload;

  if (isZapier) {
    await processZapierLead(payload);
  } else if (Array.isArray(payload.entry)) {
    await processMetaWebhook(payload);
  } else {
    console.warn('[fb-leads] Formato desconocido:', JSON.stringify(payload).slice(0, 200));
  }
}

// ─── Alerta WhatsApp al admin cuando llega un lead FB ────────────────────────
async function enqueueAdminAlert(
  db: Awaited<ReturnType<typeof getMongoDb>>,
  lead: {
    leadId:       string;
    clientId:     string;
    resellerMatch: { resellerId: string; clientSlug: string; alertNumber?: string } | null;
    dedupKey?:    string;
  }
) {
  const fromClient = lead.resellerMatch?.alertNumber?.trim();
  const alertNumber = fromClient || process.env.FB_ALERT_NUMBER;
  console.log(
    '[fb-leads] alerta WhatsApp:',
    fromClient
      ? `documento cliente (${lead.resellerMatch?.clientSlug})`
      : 'variable FB_ALERT_NUMBER (sin alertNumber en el cliente)',
    '→',
    alertNumber ?? '(no definido)'
  );
  if (!alertNumber) {
    console.warn('[fb-leads] sin alerta: no hay alertNumber en cliente ni FB_ALERT_NUMBER en el servidor');
    return;
  }

  // Deduplicación: evita doble aviso por reintentos de Meta (mismo leadgen) o Zapier (mismo Lead Id).
  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000);
  const existing = await db.collection('outbound_messages').findOne(
    lead.dedupKey
      ? {
          source: 'admin-alert',
          dedupKey: lead.dedupKey,
          createdAt: { $gte: fiveMinAgo },
        }
      : {
          leadId: lead.leadId,
          source: 'admin-alert',
          createdAt: { $gte: fiveMinAgo },
        }
  );
  if (existing) {
    console.log(`[fb-leads] alerta bloqueada por duplicado — dedupKey/leadId: ${lead.dedupKey ?? lead.leadId}`);
    return;
  }

  const { resellerId, clientSlug } = lead.resellerMatch ?? { resellerId: '', clientSlug: '' };
  // WhatsApp/Facebook cachea el preview (Open Graph) por URL exacta.
  // Agregamos un cache-buster estable por leadId para que el logo/preview correcto se refresque.
  const portalUrl = resellerId && clientSlug
    ? `https://agentia.software/portal/${resellerId}/cliente/${clientSlug}?lid=${encodeURIComponent(lead.leadId)}`
    : `https://agentia.software/portal`;

  let mediaUrl: string | null = null;
  if (resellerId) {
    const resellerDoc = await db.collection('leads').findOne(
      { _collection_type: 'reseller', resellerId },
      { projection: { brandLogo: 1 } }
    );
    mediaUrl = absolutePublicAssetUrl(resellerDoc?.brandLogo ? String(resellerDoc.brandLogo) : null);
  }

  const message =
    `🚨 ATENCION🚨\n` +
    `¡Nuevo ingreso de LEAD!\n\n` +
    `Visita tu panel para contactarlo👇\n` +
    portalUrl;

  await db.collection('outbound_messages').insertOne({
    senderId:  alertNumber,
    clientId:  lead.clientId,
    leadId:    lead.leadId,
    source:    'admin-alert',
    ...(lead.dedupKey ? { dedupKey: lead.dedupKey } : {}),
    message,
    ...(mediaUrl ? { mediaUrl } : {}),
    createdAt: new Date(),
  });
  console.log(
    `[fb-leads] alerta encolada para ${alertNumber} → ${portalUrl}` + (mediaUrl ? ` (media: ${mediaUrl})` : '')
  );
}

/** Cola alerta WhatsApp vía `lead_alerts` (bridge pollAndSendAlerts) al ingresar lead FB. */
async function insertFbLeadHighActivityAlert(
  db: Awaited<ReturnType<typeof getMongoDb>>,
  params: {
    leadId: string;
    resellerMatch: ResellerMatch;
    nombre: string;
    whatsapp: string;
    email: string;
  }
): Promise<void> {
  const resellerClient = params.resellerMatch;
  const resellerId = resellerClient?.resellerId?.trim();
  if (!resellerId || resellerId === 'unknown') {
    console.warn('[fb-leads] lead_alerts omitido: sin resellerId válido');
    return;
  }

  const clientSlug = resellerClient?.clientSlug?.trim() || '';
  const alertNumber =
    resellerClient?.alertNumber?.trim() || process.env.FB_ALERT_NUMBER?.trim() || '';
  if (!alertNumber) {
    console.warn('[fb-leads] lead_alerts omitido: sin alertNumber en reseller_client ni FB_ALERT_NUMBER');
    return;
  }

  const existing = await db.collection('lead_alerts').findOne({ leadId: params.leadId });
  if (existing) {
    console.log(`[fb-leads] lead_alerts ya existe para leadId=${params.leadId}, omitiendo`);
    return;
  }

  const whatsapp = params.whatsapp.trim();
  const email = params.email.trim();
  const nombre = params.nombre.trim();
  const notifyWhatsappTo = normalizePhone(alertNumber);

  await db.collection('lead_alerts').insertOne({
    clientId: resellerId,
    resellerId,
    leadId: params.leadId,
    platform: 'facebook',
    reason: 'high_activity',
    senderId: whatsapp ? `${whatsapp}@s.whatsapp.net` : '',
    senderName: nombre || undefined,
    notifyWhatsappTo,
    lastMessage: `Nuevo lead: ${nombre || 'Sin nombre'} - ${whatsapp || email || 'sin contacto'}`,
    createdAt: new Date(),
  });
  console.log('ALERTA INSERTADA:', {
    clientSlug,
    alertNumber: resellerClient?.alertNumber,
    notifyWhatsappTo,
  });
}

// ─── Formato Zapier: JSON plano ───────────────────────────────────────────────
async function processZapierLead(data: Record<string, unknown>) {
  console.log('[fb-leads/zapier] keys recibidos:', Object.keys(data).join(', '));

  // Nombre y teléfono con los fallbacks generales (Zapier manda el formulario plano)
  const { nombre: full_name, esUsuarioIg } = resolveLeadName(data);
  const resolvedName = full_name === SIN_NOMBRE ? '' : full_name;
  const phone_raw = resolveLeadPhone(data);
  const email         = String(data['Email']        ?? data.email         ?? data.correo    ?? '').trim();
  const campaign_name = String(data.campaign_name   ?? data.campaña       ?? '').trim();
  const ad_name       = String(data.ad_name         ?? data.anuncio       ?? '').trim();
  const form_id       = String(data['Form Id']      ?? data.form_id       ?? '').trim();
  const adset_name    = String(data.adset_name      ?? '').trim();
  const lead_id_meta  = String(data['Lead Id']      ?? data['lead_id']    ?? '').trim();
  const platform_src  = String(data['Platform']     ?? 'facebook').trim();
  const page_name     = String(data['Page Name']    ?? '').trim();
  const form_name     = String(data['Form Name']    ?? '').trim();

  // Guardar TODOS los campos del formulario para poder recuperarlos después
  // (p. ej. si el nombre vino en un campo no estándar y se guardó como "Sin nombre")
  const form_fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== null && v !== undefined && v !== '') {
      form_fields[k] = String(v);
    }
  }

  console.log(
    `[fb-leads/zapier] nombre="${full_name}"${esUsuarioIg ? ' (usuario IG)' : ''} ` +
      `tel="${phone_raw}" campaña="${campaign_name}"`,
  );
  console.log(
    `[fb-leads/zapier] form_fields (${Object.keys(form_fields).length}): ` +
      JSON.stringify(form_fields).slice(0, 400),
  );

  if (!phone_raw && !email && !resolvedName) {
    console.warn('[fb-leads/zapier] Sin datos de contacto, ignorando');
    return;
  }

  const clientId = process.env.FB_CLIENT_ID ?? 'agentia-ventas';
  const phone    = phone_raw ? normalizePhone(phone_raw) : '';
  // senderId: prefer real phone, then Zapier Lead Id, never Form Id
  const senderId = phone || (lead_id_meta ? `fb_lead_${lead_id_meta}` : `fb_ts_${Date.now()}`);
  // leadId: unique per submission — phone (or Lead Id) + timestamp
  const leadId   = `${senderId}_fb-zapier_${clientId}_${Date.now()}`;
  const now      = new Date();
  const db       = await getMongoDb();

  // Resolve reseller/client from form_id
  const resellerMatch = await resolveResellerByFormId(form_id);
  if (resellerMatch) {
    console.log(`[fb-leads/zapier] Reseller match: ${resellerMatch.resellerId}/${resellerMatch.clientSlug}`);
  } else if (form_id) {
    console.warn(`[fb-leads/zapier] form_id "${form_id}" no tiene reseller → resellerId: "unknown"`);
  }

  const leadDoc = {
    leadId,
    clientId,
    pageId:          'fb-zapier',
    senderId,
    senderName:      full_name,
    nombre:          full_name,
    ...(esUsuarioIg ? { nombre_es_usuario_ig: true } : {}),
    telefono:        phone        || undefined,
    email:           email        || undefined,
    platform:        'facebook',
    source:          'facebook',
    source_meta:     true,
    pipeline:        'agentia',
    canal_origen:    'fb-ads',
    campana:         campaign_name || undefined,
    adset:           adset_name    || undefined,
    form_id:         form_id       || undefined,
    form_name:       form_name     || undefined,
    page_name:       page_name     || undefined,
    platform_src:    platform_src  || undefined,
    form_fields,
    resellerId:      resellerMatch?.resellerId  ?? 'unknown',
    clientSlug:      resellerMatch?.clientSlug  ?? undefined,
    lastMessage:     `Lead desde FB Ads — ${campaign_name || ad_name || 'Sin campaña'}`,
    lastMessageAt:   now,
    tags:            ['fb-ads', campaign_name].filter(Boolean),
    status:          'nuevos',
    status_vendedor: 'nuevo',
    bot_status:      'active',
    messageCount:    1,
    createdAt:       now,
    updatedAt:       now,
  };

  await db.collection('leads').insertOne(leadDoc);
  const savedZapier = await db.collection('leads').findOne({ leadId });
  if (savedZapier) {
    const snap = { ...savedZapier } as Record<string, unknown> & { _id?: unknown };
    delete snap._id;
    await insertLeadBackup(db, snap);
  }

  console.log(`[fb-leads/zapier] Lead insertado: ${leadId}`);

  await insertFbLeadHighActivityAlert(db, {
    leadId,
    resellerMatch,
    nombre: full_name,
    whatsapp: phone,
    email,
  });

  // NO enviar nada al teléfono del lead: solo cola hacia el WhatsApp del reseller/cliente (admin-alert).
  // dedup: mismo Lead Id de Meta en reintentos; si no viene Lead Id, cada alta tiene leadId distinto (pruebas Zapier no se bloquean por teléfono).
  const dedupKey = [
    'zapier',
    clientId,
    resellerMatch?.resellerId || 'unknown',
    resellerMatch?.clientSlug || 'unknown',
    form_id || 'noform',
    lead_id_meta || leadId,
  ].join('|');
  await enqueueAdminAlert(db, { leadId, clientId, resellerMatch, dedupKey });

  console.log('[FB-LEADS] Lead insertado (zapier), disparando PWA push:', { leadId });
  await notifyPortalNewLeadAfterInsert(leadId);
  void runLeadWhatsAppAutomation({
    resellerId: resellerMatch?.resellerId ?? '',
    clientSlug: resellerMatch?.clientSlug ?? '',
    leadId,
    nombre: full_name,
    telefono: phone,
  });
}

// ─── Formato Meta nativo (entry.changes[].field === 'leadgen') ────────────────
type FieldData = { name: string; values: string[] };

async function processMetaWebhook(payload: Record<string, unknown>) {
  const entries = (payload.entry as Array<Record<string, unknown>>) ?? [];
  const db = await getMongoDb();

  for (const entry of entries) {
    const changes = (entry.changes as Array<Record<string, unknown>>) ?? [];
    for (const change of changes) {
      if (change.field !== 'leadgen') continue;
      const value = change.value as Record<string, unknown>;

      const leadgen_id    = String(value.leadgen_id    ?? '');
      let form_id         = String(value.form_id       ?? '');
      const ad_id         = String(value.ad_id         ?? '');
      let ad_name         = String(value.ad_name       ?? '');
      let adset_name      = String(value.adset_name    ?? '');
      let campaign_name   = String(value.campaign_name ?? '');
      const page_id       = String(value.page_id       ?? entry.id ?? '');

      let fieldData: FieldData[] = (value.field_data as FieldData[]) ?? [];
      const needsFetch = !fieldData.some((f) => f?.values?.[0]);
      if (needsFetch && leadgen_id) {
        const fetched = await fetchMetaLeadById(leadgen_id, page_id);
        if (fetched?.field_data?.length) {
          fieldData = fetched.field_data;
          if (!form_id && fetched.form_id) form_id = String(fetched.form_id);
          if (!ad_name && fetched.ad_name) ad_name = String(fetched.ad_name);
          if (!adset_name && fetched.adset_name) adset_name = String(fetched.adset_name);
          if (!campaign_name && fetched.campaign_name) campaign_name = String(fetched.campaign_name);
        }
      }

      const field = (name: string) => fieldData.find((f) => f.name === name)?.values?.[0] ?? '';

      // Mapa plano de todo el formulario para los fallbacks de nombre/teléfono.
      const rawFields: Record<string, string> = {};
      for (const fd of fieldData) {
        if (fd?.name && fd.values?.[0]) rawFields[fd.name] = fd.values[0];
      }

      // Lead de prueba de Meta (botón "Probar leads" del panel): se guarda para comprobar
      // que el webhook y el ruteo funcionan, pero sin alertas ni push al asesor.
      const esPrueba = isMetaTestLeadFields(rawFields);
      const { nombre: resolvedName, esUsuarioIg } = resolveLeadName(rawFields);
      const full_name = esPrueba ? 'PRUEBA Agentia' : resolvedName === SIN_NOMBRE ? '' : resolvedName;
      const phone_raw = esPrueba ? '' : resolveLeadPhone(rawFields, value);
      const email     = esPrueba ? '' : field('email') || field('correo');

      console.log(
        `[fb-leads/meta] ${esPrueba ? '(PRUEBA) ' : ''}nombre="${resolvedName}"${esUsuarioIg ? ' (usuario IG)' : ''} ` +
          `tel="${phone_raw}" campos=${Object.keys(rawFields).join(',')}`,
      );

      // Save ALL field_data entries (excluding the three standard ones)
      const STANDARD_META = new Set(['full_name','nombre_completo','name','phone_number','telefono','phone','email','correo']);
      const form_fields: Record<string, string> = {};
      for (const fd of fieldData) {
        if (!STANDARD_META.has(fd.name) && fd.values?.[0]) {
          form_fields[fd.name] = fd.values[0];
        }
      }

      if (!phone_raw && !email && !full_name) {
        console.warn('[fb-leads/meta] Sin datos en leadgen_id:', leadgen_id);
        continue;
      }

      const clientId      = process.env.FB_CLIENT_ID ?? 'agentia-ventas';
      const phone         = phone_raw ? normalizePhone(phone_raw) : '';
      const senderId      = phone || `fb_${leadgen_id}`;
      const leadId        = `${senderId}_${page_id}_${clientId}`;
      const now           = new Date();
      const resellerMatch = await resolveResellerByFormId(form_id);

      const result = await db.collection('leads').updateOne(
        { leadId },
        {
          $set: {
            senderName:    full_name || undefined,
            nombre:        full_name || undefined,
            ...(esUsuarioIg ? { nombre_es_usuario_ig: true } : {}),
            telefono:      phone    || undefined,
            email:         email    || undefined,
            platform:      'facebook',
            source:        'facebook',
            source_meta:   true,
            pipeline:      'agentia',
            canal_origen:  'fb-ads',
            campana:       campaign_name || undefined,
            adset:         adset_name   || undefined,
            form_id:       form_id      || undefined,
            leadgen_id:    leadgen_id   || undefined,
            ...(esPrueba ? { es_prueba: true } : {}),
            resellerId:    resellerMatch?.resellerId ?? 'unknown',
            clientSlug:    resellerMatch?.clientSlug ?? undefined,
            ...(Object.keys(form_fields).length > 0 ? { form_fields } : {}),
            lastMessage:   `Lead desde FB Ads — ${campaign_name || ad_name || 'Sin campaña'}`,
            lastMessageAt: now,
            tags:          ['fb-ads', campaign_name].filter(Boolean),
            updatedAt:     now,
          },
          $setOnInsert: {
            leadId,
            clientId,
            pageId:          page_id,
            senderId,
            status:          'nuevos',
            status_vendedor: 'nuevo',
            bot_status:      'active',
            createdAt:       now,
          },
          $inc: { messageCount: 1 },
        },
        { upsert: true }
      );

      // Respaldo solo en alta nueva (no en cada actualización del mismo leadId)
      if (result.upsertedCount > 0) {
        const saved = await db.collection('leads').findOne({ leadId });
        if (saved) {
          const snap = { ...saved } as Record<string, unknown> & { _id?: unknown };
          delete snap._id;
          await insertLeadBackup(db, snap);
        }

        if (!esPrueba) {
          await insertFbLeadHighActivityAlert(db, {
            leadId,
            resellerMatch,
            nombre: full_name,
            whatsapp: phone,
            email,
          });
        }
      }

      if (esPrueba) {
        console.log(`[fb-leads/meta] Lead de PRUEBA guardado sin alertas: ${leadId} | form: ${form_id} | cliente: ${resellerMatch?.clientSlug ?? 'SIN ASIGNAR'}`);
        continue;
      }

      // NO enviar ningún mensaje al lead. Solo alerta al admin (Luciano).
      const dedupKey = [
        'meta',
        clientId,
        resellerMatch?.resellerId || 'unknown',
        resellerMatch?.clientSlug || 'unknown',
        form_id || 'noform',
        leadgen_id || senderId,
      ].join('|');
      await enqueueAdminAlert(db, { leadId, clientId, resellerMatch, dedupKey });

      if (result.upsertedCount > 0) {
        console.log('[FB-LEADS] Lead insertado (meta), disparando PWA push:', { leadId, form_id });
        await notifyPortalNewLeadAfterInsert(leadId);
        void runLeadWhatsAppAutomation({
          resellerId: resellerMatch?.resellerId ?? '',
          clientSlug: resellerMatch?.clientSlug ?? '',
          leadId,
          nombre: full_name,
          telefono: phone,
        });
      } else {
        console.error('[PWA PUSH] omitido en fb-leads/meta: lead ya existía (upsertedCount=0)', {
          leadId,
          form_id,
        });
      }

      console.log(`[fb-leads/meta] Lead guardado: ${leadId} | campaña: ${campaign_name}`);
    }
  }
}
