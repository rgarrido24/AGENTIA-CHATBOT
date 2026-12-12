import crypto from 'crypto';
import { getMongoDb } from '@/lib/mongodb';
import type { ResellerClient } from '@/lib/reseller-auth';
import { hashClientPassword } from '@/lib/client-auth';
import { decryptFbToken, encryptFbToken } from '@/lib/fb-token-crypto';
import {
  fbConnectUserMessage,
  type FbConnectErrorCode,
  type FbConnectReveal,
} from '@/lib/facebook-connect-messages';

export { fbConnectUserMessage };
export type { FbConnectErrorCode, FbConnectReveal };

export const FB_GRAPH_VERSION = 'v21.0';
const FB_OAUTH_SCOPES_DEFAULT = [
  'pages_show_list',
  'pages_manage_metadata',
  'pages_manage_ads',
  'leads_retrieval',
].join(',');
/**
 * Permisos del login clásico. Se puede sobreescribir con la variable FB_OAUTH_SCOPES en Render
 * (p. ej. agregando pages_read_engagement) y revertir quitando la variable, sin redeploy de código.
 */
export const FB_OAUTH_SCOPES = (process.env.FB_OAUTH_SCOPES || '').trim() || FB_OAUTH_SCOPES_DEFAULT;
export const FB_OAUTH_SESSION_COOKIE = 'fb_oauth_sid';
export const FB_CONNECT_REVEAL_COOKIE = 'fb_connect_reveal';
export const FB_OAUTH_SESSION_TTL_MS = 15 * 60 * 1000;
export const FB_REVEAL_TTL_MS = 10 * 60 * 1000;

export type FbPageChoice = {
  id: string;
  name: string;
  access_token: string;
};

export type FbLeadForm = {
  id: string;
  name: string;
  status?: string;
  created_time?: string;
};

export type FbOauthSessionDoc = {
  sessionId: string;
  resellerId: string;
  clientSlug: string;
  pages: Array<{ id: string; name: string; access_token_enc: string }>;
  /** true = agregar una página extra al cliente (no reemplaza la principal). */
  addPage?: boolean;
  /** Resumen técnico (sin tokens) de lo que devolvió Meta al listar páginas. */
  debug?: string[];
  expiresAt: Date;
  createdAt: Date;
};

export type ResellerFormulario = ResellerClient['formularios'][number];

const STATE_MAX_AGE_MS = 20 * 60 * 1000;

export function getPublicOrigin(): string {
  const raw =
    process.env.FB_OAUTH_REDIRECT_ORIGIN?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.AGENTIA_PUBLIC_URL?.trim() ||
    'https://agentia.software';
  return raw.replace(/\/$/, '');
}

export function getFbOauthRedirectUri(): string {
  if (process.env.FB_OAUTH_REDIRECT_URI?.trim()) {
    return process.env.FB_OAUTH_REDIRECT_URI.trim();
  }
  return `${getPublicOrigin()}/api/portal/facebook/oauth/callback`;
}

export function getFbAppId(): string {
  return (process.env.FB_APP_ID || process.env.FACEBOOK_APP_ID || '').trim();
}

function hmacSecret(): string {
  return (process.env.FB_APP_SECRET || process.env.FB_TOKEN_ENCRYPTION_KEY || 'fb-oauth-fallback').trim();
}

function signPayload(payload: string): string {
  return crypto.createHmac('sha256', hmacSecret()).update(payload).digest('base64url');
}

export function signOauthState(resellerId: string, clientSlug: string, addPage = false): string {
  const body = JSON.stringify({
    r: resellerId,
    c: clientSlug,
    a: addPage ? 1 : 0,
    n: crypto.randomBytes(8).toString('hex'),
    e: Date.now() + STATE_MAX_AGE_MS,
  });
  const payload = Buffer.from(body).toString('base64url');
  return `${payload}.${signPayload(payload)}`;
}

export function verifyOauthState(state: string): { resellerId: string; clientSlug: string; addPage: boolean } | null {
  const idx = state.lastIndexOf('.');
  if (idx < 1) return null;
  const payload = state.slice(0, idx);
  const sig = state.slice(idx + 1);
  const expected = signPayload(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      r?: string;
      c?: string;
      a?: number;
      e?: number;
    };
    if (!parsed.r || !parsed.c || !parsed.e || Date.now() > parsed.e) return null;
    return { resellerId: parsed.r, clientSlug: parsed.c, addPage: parsed.a === 1 };
  } catch {
    return null;
  }
}

export function signReveal(data: FbConnectReveal): string {
  const payload = Buffer.from(JSON.stringify(data)).toString('base64url');
  return `${payload}.${signPayload(payload)}`;
}

export function verifyReveal(token: string): FbConnectReveal | null {
  const idx = token.lastIndexOf('.');
  if (idx < 1) return null;
  const payload = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expected = signPayload(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as FbConnectReveal;
  } catch {
    return null;
  }
}

export function generateClientPortalPassword(nombre: string): string {
  const first = String(nombre || '')
    .trim()
    .split(/\s+/)[0] || 'cliente';
  const clean = first
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
  return `${clean || 'cliente'}${new Date().getFullYear()}`;
}

/** Solo formularios que siguen corriendo. PAUSED / ARCHIVED / DRAFT / sin status → activo:false. */
export function isActiveLeadgenStatus(status: string | undefined): boolean {
  return String(status || '').toUpperCase() === 'ACTIVE';
}

function formTime(f: FbLeadForm): number {
  const t = f.created_time ? Date.parse(f.created_time) : NaN;
  return Number.isFinite(t) ? t : 0;
}

/**
 * Regla por defecto: UN solo formulario activo por cliente.
 *  - Si el cliente ya tenia uno activo que sigue ACTIVE en Meta, se conserva...
 *  - ...salvo que haya un formulario ACTIVE nuevo (que no conocíamos) y más reciente que el activo: ese pasa a ser el único.
 *  - Si no tenia ninguno activo, se activa el ACTIVE más reciente.
 *  - multi=true (caso extraordinario): se activan todos los ACTIVE, como antes.
 */
export function pickActiveFormIds(
  existing: ResellerFormulario[] | undefined,
  incoming: FbLeadForm[],
  multi = false,
): Set<string> {
  const activeMeta = incoming.filter((f) => isActiveLeadgenStatus(f.status));
  if (multi) return new Set(activeMeta.map((f) => String(f.id)));
  if (activeMeta.length === 0) return new Set();

  const metaById = new Map(activeMeta.map((f) => [String(f.id), f]));
  const known = new Set((existing ?? []).map((f) => String(f.formId || '').trim()));
  const keptIds = (existing ?? [])
    .filter((f) => f.activo && metaById.has(String(f.formId || '').trim()))
    .map((f) => String(f.formId).trim());

  // Más reciente primero (si Meta no da fecha, se respeta el orden en que llegó, que es del más nuevo al más viejo).
  const ordered = [...activeMeta].sort((a, b) => formTime(b) - formTime(a));
  const newest = ordered[0];

  if (keptIds.length === 0) return new Set([String(newest.id)]);

  const newestKnown = known.has(String(newest.id));
  const keptNewestTime = Math.max(...keptIds.map((id) => formTime(metaById.get(id)!)));
  if (!newestKnown && formTime(newest) > keptNewestTime) return new Set([String(newest.id)]);
  // Conserva solo el más reciente de los que ya estaban activos (deja de ser multi si venia de varios).
  const keepOne = keptIds
    .map((id) => metaById.get(id)!)
    .sort((a, b) => formTime(b) - formTime(a))[0];
  return new Set([String(keepOne.id)]);
}

export function mergeFormularios(
  existing: ResellerFormulario[] | undefined,
  incoming: FbLeadForm[],
  multi = false,
  pageId?: string,
): ResellerFormulario[] {
  const activeIds = pickActiveFormIds(existing, incoming, multi);
  const map = new Map<string, ResellerFormulario>();
  for (const f of existing ?? []) {
    const id = String(f.formId || '').trim();
    if (!id) continue;
    // Formularios de OTRA página del mismo cliente: no se tocan.
    if (pageId && f.page_id && f.page_id !== pageId) {
      map.set(id, { ...f, formId: id });
      continue;
    }
    map.set(id, {
      ...f,
      formId: id,
      activo: false,
    });
  }
  for (const form of incoming) {
    const id = String(form.id || '').trim();
    if (!id) continue;
    const prev = map.get(id);
    map.set(id, {
      formId: id,
      formName: (form.name || '').trim() || prev?.formName || id,
      plataforma: prev?.plataforma || 'fb/ig',
      activo: activeIds.has(id),
      ...(pageId ? { page_id: pageId } : {}),
    });
  }
  return Array.from(map.values());
}

export function buildFacebookOauthUrl(state: string): string {
  const appId = getFbAppId();
  const redirectUri = getFbOauthRedirectUri();
  const configId = process.env.FB_LOGIN_CONFIG_ID?.trim();
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    state,
    response_type: 'code',
    auth_type: 'rerequest',
  });
  if (configId) {
    params.set('config_id', configId);
  } else {
    params.set('scope', FB_OAUTH_SCOPES);
  }
  return `https://www.facebook.com/${FB_GRAPH_VERSION}/dialog/oauth?${params.toString()}`;
}

type GraphErrorBody = {
  error?: { message?: string; error_user_msg?: string; error_user_title?: string; code?: number };
};

async function graphRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, cache: 'no-store' });
  const json = (await res.json().catch(() => ({}))) as T & GraphErrorBody;
  if (!res.ok || json.error) {
    const msg =
      json.error?.error_user_msg ||
      json.error?.error_user_title ||
      json.error?.message ||
      `Graph API ${res.status}`;
    const err = new Error(msg) as Error & { graphCode?: number };
    err.graphCode = json.error?.code;
    throw err;
  }
  return json;
}

export async function exchangeCodeForUserToken(code: string): Promise<string> {
  const params = new URLSearchParams({
    client_id: getFbAppId(),
    client_secret: process.env.FB_APP_SECRET || '',
    redirect_uri: getFbOauthRedirectUri(),
    code,
  });
  const data = await graphRequest<{ access_token?: string }>(
    `https://graph.facebook.com/${FB_GRAPH_VERSION}/oauth/access_token?${params.toString()}`,
  );
  if (!data.access_token) throw new Error('Sin access_token en el intercambio OAuth');
  return data.access_token;
}

export async function exchangeForLongLivedUserToken(shortToken: string): Promise<string> {
  const params = new URLSearchParams({
    grant_type: 'fb_exchange_token',
    client_id: getFbAppId(),
    client_secret: process.env.FB_APP_SECRET || '',
    fb_exchange_token: shortToken,
  });
  try {
    const data = await graphRequest<{ access_token?: string }>(
      `https://graph.facebook.com/${FB_GRAPH_VERSION}/oauth/access_token?${params.toString()}`,
    );
    return data.access_token || shortToken;
  } catch {
    return shortToken;
  }
}

async function graphCollect<T>(firstUrl: string): Promise<T[]> {
  const out: T[] = [];
  let nextUrl: string | undefined = firstUrl;
  let guard = 0;
  while (nextUrl && guard < 10) {
    const chunk: { data?: T[]; paging?: { next?: string } } = await graphRequest(nextUrl);
    if (Array.isArray(chunk.data)) out.push(...chunk.data);
    nextUrl = chunk.paging?.next;
    guard += 1;
  }
  return out;
}

function redactSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSecrets);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (/token|secret|authorization/i.test(k) && typeof v === 'string') {
        out[k] = v ? `[redacted len=${v.length}]` : v;
      } else {
        out[k] = redactSecrets(v);
      }
    }
    return out;
  }
  return value;
}

function safeGraphUrl(url: string): string {
  return url
    .replace(/access_token=[^&]+/gi, 'access_token=[redacted]')
    .replace(/input_token=[^&]+/gi, 'input_token=[redacted]')
    .replace(/client_secret=[^&]+/gi, 'client_secret=[redacted]');
}

let debugSink: string[] | null = null;
export function startListDebug(): string[] {
  debugSink = [];
  return debugSink;
}

async function graphGetLogged(url: string, label: string): Promise<Record<string, unknown>> {
  console.log(`[fb-connect] GET ${label}`, safeGraphUrl(url));
  try {
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    const json = (await res.json().catch(() => ({ parse_error: true }))) as Record<string, unknown>;
    console.log(
      `[fb-connect] ${label} status=${res.status}`,
      JSON.stringify(redactSecrets(json)).slice(0, 8000),
    );
    if (debugSink) {
      const rows = Array.isArray(json.data) ? (json.data as unknown[]).length : '-';
      const hasNext = Boolean((json.paging as { next?: string } | undefined)?.next);
      const err = (json.error as { message?: string } | undefined)?.message;
      debugSink.push(`${label}: http=${res.status} filas=${rows} siguiente=${hasNext ? 'si' : 'no'}${err ? ' error=' + err.slice(0, 120) : ''}`);
      if (label === 'me/permissions' && Array.isArray(json.data)) {
        debugSink.push(
          'permisos: ' +
            (json.data as Array<{ permission?: string; status?: string }>)
              .map((r) => `${r.permission}=${r.status}`)
              .join(', '),
        );
      }
    }
    return json;
  } catch (err) {
    console.error(`[fb-connect] ${label} fetch failed`, (err as Error).message);
    return { error: { message: (err as Error).message } };
  }
}

function graphDataRows(json: Record<string, unknown>): Array<Record<string, unknown>> {
  return Array.isArray(json.data) ? (json.data as Array<Record<string, unknown>>) : [];
}

function upsertPage(map: Map<string, FbPageChoice>, row: { id?: unknown; name?: unknown; access_token?: unknown }) {
  const id = String(row.id ?? '').trim();
  if (!id) return;
  const prev = map.get(id);
  const token = String(row.access_token ?? '').trim() || prev?.access_token || '';
  map.set(id, {
    id,
    name: String(row.name ?? prev?.name ?? id),
    access_token: token,
  });
}

type DebugGranularScope = { scope?: string; target_ids?: string[] };

const PAGE_GRANULAR_SCOPES = new Set([
  'pages_show_list',
  'pages_manage_metadata',
  'pages_manage_ads',
  'leads_retrieval',
  'pages_read_engagement',
  'pages_manage_posts',
]);

function isLikelyPageId(id: string): boolean {
  if (!id) return false;
  if (id.startsWith('act_')) return false;
  return /^\d+$/.test(id);
}

async function pageIdsFromDebugToken(userToken: string): Promise<string[]> {
  const appId = getFbAppId();
  const appSecret = process.env.FB_APP_SECRET || '';
  if (!appId || !appSecret) {
    console.error('[fb-connect] debug_token skipped: falta FB_APP_ID o FB_APP_SECRET');
    return [];
  }
  const appToken = `${appId}|${appSecret}`;
  const url =
    `https://graph.facebook.com/${FB_GRAPH_VERSION}/debug_token` +
    `?input_token=${encodeURIComponent(userToken)}` +
    `&access_token=${encodeURIComponent(appToken)}`;
  const json = await graphGetLogged(url, 'debug_token');
  const data = (json.data ?? json) as Record<string, unknown>;
  const ids = new Set<string>();
  const granular = Array.isArray(data.granular_scopes) ? (data.granular_scopes as DebugGranularScope[]) : [];
  for (const g of granular) {
    const scope = String(g.scope || '');
    if (scope && !PAGE_GRANULAR_SCOPES.has(scope)) continue;
    for (const raw of g.target_ids ?? []) {
      const id = String(raw || '').trim();
      if (isLikelyPageId(id)) ids.add(id);
    }
  }
  console.log(
    '[fb-connect] debug_token summary',
    JSON.stringify({
      type: data.type,
      is_valid: data.is_valid,
      scopes: data.scopes,
      granular_scopes: granular.map((g) => ({ scope: g.scope, target_ids: g.target_ids })),
      page_ids: [...ids],
    }),
  );
  return [...ids];
}

async function fetchPageAsChoice(pageId: string, userToken: string): Promise<FbPageChoice | null> {
  const url =
    `https://graph.facebook.com/${FB_GRAPH_VERSION}/${encodeURIComponent(pageId)}` +
    `?fields=id,name,access_token` +
    `&access_token=${encodeURIComponent(userToken)}`;
  const json = await graphGetLogged(url, `page/${pageId}`);
  if (json.error || !json.id) {
    console.warn('[fb-connect] page lookup failed', pageId, json.error ? redactSecrets(json.error) : 'sin id');
    return null;
  }
  const token = String(json.access_token ?? '').trim();
  if (!token) {
    console.warn('[fb-connect] page sin access_token', pageId, String(json.name ?? ''));
    return null;
  }
  return {
    id: String(json.id),
    name: String(json.name ?? json.id),
    access_token: token,
  };
}

async function collectBusinessPages(userToken: string, map: Map<string, FbPageChoice>): Promise<void> {
  const bizUrl =
    `https://graph.facebook.com/${FB_GRAPH_VERSION}/me/businesses` +
    `?fields=id,name` +
    `&limit=100` +
    `&access_token=${encodeURIComponent(userToken)}`;
  const businesses: Array<Record<string, unknown>> = [];
  let nextBiz: string | undefined = bizUrl;
  for (let i = 0; nextBiz && i < 10; i++) {
    const bizJson = await graphGetLogged(nextBiz, i === 0 ? 'me/businesses' : `me/businesses (pag ${i + 1})`);
    businesses.push(...graphDataRows(bizJson));
    const n = (bizJson.paging as { next?: string } | undefined)?.next;
    nextBiz = typeof n === 'string' && n ? n : undefined;
  }
  console.log('[fb-connect] me/businesses count', businesses.length);
  debugSink?.push(`negocios=${businesses.length}`);

  // Con decenas de portafolios hay que ir en paralelo (por tandas) o la conexión tarda minutos.
  const before = map.size;
  const savedSink = debugSink;
  debugSink = null; // no inundar el diagnóstico con una línea por portafolio
  const queue = businesses.map((b) => String(b.id ?? '').trim()).filter(Boolean);
  const worker = async () => {
    for (let bizId = queue.shift(); bizId; bizId = queue.shift()) {
      const accountsByBizUrl =
        `https://graph.facebook.com/${FB_GRAPH_VERSION}/me/accounts` +
        `?fields=id,name,access_token,tasks` +
        `&business=${encodeURIComponent(bizId)}` +
        `&limit=100` +
        `&access_token=${encodeURIComponent(userToken)}`;
      const found = await ingestPagedPages(map, accountsByBizUrl, `me/accounts?business=${bizId}`);
      if (found > 0) continue; // ya se obtuvieron las páginas de este portafolio: ahorra llamadas (límite de la app)
      for (const edge of ['owned_pages', 'client_pages'] as const) {
        const pagesUrl =
          `https://graph.facebook.com/${FB_GRAPH_VERSION}/${encodeURIComponent(bizId)}/${edge}` +
          `?fields=id,name,access_token` +
          `&limit=50` +
          `&access_token=${encodeURIComponent(userToken)}`;
        await ingestPagedPages(map, pagesUrl, `business/${bizId}/${edge}`);
      }
    }
  };
  await Promise.all(Array.from({ length: 10 }, () => worker()));
  debugSink = savedSink;
  debugSink?.push(`paginas_nuevas_desde_negocios=${map.size - before}`);
}

function ingestPageRows(map: Map<string, FbPageChoice>, json: Record<string, unknown>, label: string) {
  const rows = graphDataRows(json);
  for (const row of rows) upsertPage(map, row);
  console.log(`[fb-connect] ${label} count`, rows.length);
}

/** Lee una conexión de páginas y sigue paging.next (Meta suele devolver menos filas que `limit`). */
async function ingestPagedPages(map: Map<string, FbPageChoice>, firstUrl: string, label: string): Promise<number> {
  let url: string | undefined = firstUrl;
  let guard = 0;
  let total = 0;
  while (url && guard < 20) {
    const json = await graphGetLogged(url, guard === 0 ? label : `${label} (pag ${guard + 1})`);
    total += graphDataRows(json).length;
    ingestPageRows(map, json, label);
    const next = (json.paging as { next?: string } | undefined)?.next;
    url = typeof next === 'string' && next ? next : undefined;
    guard += 1;
  }
  return total;
}

/**
 * Lista páginas autorizadas. Login for Business (asset-scoped) a menudo deja
 * GET /me/accounts vacío aunque el usuario eligió 1 página: las páginas de
 * Meta Business Suite no salen ahí sin business_management. En ese caso se
 * leen los target_ids de debug_token y se pide GET /{page-id}?fields=access_token.
 */
export async function listUserPages(userToken: string): Promise<FbPageChoice[]> {
  const map = new Map<string, FbPageChoice>();
  const haveUsable = () => [...map.values()].some((p) => p.id && p.access_token);

  const accountsUrl =
    `https://graph.facebook.com/${FB_GRAPH_VERSION}/me/accounts` +
    `?fields=id,name,access_token,tasks` +
    `&limit=100` +
    `&access_token=${encodeURIComponent(userToken)}`;
  await ingestPagedPages(map, accountsUrl, 'me/accounts');

  // Ahorro de llamadas a Meta: con token de usuario cada llamada cuenta contra el limite
  // de la app (200 x usuarios/hora). Si me/accounts ya trajo paginas con token, no hace falta
  // el resto de rutas de rescate; solo se corren (y se loguean me y me/permissions) si vino vacio.
  if (!haveUsable()) {
  await graphGetLogged(
    `https://graph.facebook.com/${FB_GRAPH_VERSION}/me` +
      `?fields=id,name` +
      `&access_token=${encodeURIComponent(userToken)}`,
    'me',
  );
  await graphGetLogged(
    `https://graph.facebook.com/${FB_GRAPH_VERSION}/me/permissions` +
      `?access_token=${encodeURIComponent(userToken)}`,
    'me/permissions',
  );

  const nestedAccountsUrl =
    `https://graph.facebook.com/${FB_GRAPH_VERSION}/me` +
    `?fields=accounts.limit(100){id,name,access_token,tasks}` +
    `&access_token=${encodeURIComponent(userToken)}`;
  const nestedJson = await graphGetLogged(nestedAccountsUrl, 'me?fields=accounts');
  const nestedAccounts = (nestedJson.accounts ?? {}) as Record<string, unknown>;
  ingestPageRows(map, nestedAccounts, 'me.accounts nested');

  const assignedUrl =
    `https://graph.facebook.com/${FB_GRAPH_VERSION}/me/assigned_pages` +
    `?fields=id,name,access_token` +
    `&limit=100` +
    `&access_token=${encodeURIComponent(userToken)}`;
  await ingestPagedPages(map, assignedUrl, 'me/assigned_pages');

  const fromToken = await pageIdsFromDebugToken(userToken);
  for (const pageId of fromToken) {
    const existing = map.get(pageId);
    if (existing?.access_token) continue;
    const fetched = await fetchPageAsChoice(pageId, userToken);
    if (fetched) map.set(pageId, fetched);
    else upsertPage(map, { id: pageId, name: existing?.name ?? pageId });
  }

  await collectBusinessPages(userToken, map);

  for (const [id, page] of [...map.entries()]) {
    if (page.access_token) continue;
    const fetched = await fetchPageAsChoice(id, userToken);
    if (fetched) map.set(id, fetched);
  }
  }

  const usable = [...map.values()].filter((p) => p.id && p.access_token);
  debugSink?.push(`candidatas=${map.size} con_token=${usable.length}`);
  console.log(
    '[fb-connect] pages resolved',
    JSON.stringify({
      candidates: [...map.values()].map((p) => ({ id: p.id, name: p.name, has_token: Boolean(p.access_token) })),
      usable: usable.length,
    }),
  );
  return usable;
}

export async function listPageLeadgenForms(pageId: string, pageToken: string): Promise<FbLeadForm[]> {
  const url =
    `https://graph.facebook.com/${FB_GRAPH_VERSION}/${encodeURIComponent(pageId)}/leadgen_forms` +
    `?fields=id,name,status,created_time` +
    `&limit=50` +
    `&access_token=${encodeURIComponent(pageToken)}`;
  const rows = await graphCollect<{ id?: string; name?: string; status?: string; created_time?: string }>(url);
  return rows
    .filter((f) => f.id)
    .map((f) => ({
      id: String(f.id),
      name: String(f.name || f.id),
      status: f.status ? String(f.status).toUpperCase() : undefined,
      created_time: f.created_time ? String(f.created_time) : undefined,
    }));
}

export function usableLeadgenForms(forms: FbLeadForm[]): FbLeadForm[] {
  return forms.filter((f) => isActiveLeadgenStatus(f.status));
}

const LEADGEN_DELETED_STATUS = new Set(['DELETED']);

export function isUsableLeadgenStatus(status: string | undefined): boolean {
  return isActiveLeadgenStatus(status);
}

export function summarizeLeadgenForms(forms: FbLeadForm[]): string {
  return forms
    .map((f) => `${f.name || f.id} (${f.status || 'sin estado'})`)
    .join(', ');
}

export async function subscribePageToLeadgen(pageId: string, pageToken: string): Promise<void> {
  const url = `https://graph.facebook.com/${FB_GRAPH_VERSION}/${encodeURIComponent(pageId)}/subscribed_apps`;
  const body = new URLSearchParams({
    subscribed_fields: 'leadgen',
    access_token: pageToken,
  });
  console.log('[fb-connect] POST subscribed_apps', pageId, 'fields=leadgen');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    cache: 'no-store',
  });
  const json = (await res.json().catch(() => ({ parse_error: true }))) as Record<string, unknown> & GraphErrorBody;
  console.log(
    '[fb-connect] subscribed_apps POST result',
    pageId,
    `http=${res.status}`,
    JSON.stringify(redactSecrets(json)).slice(0, 4000),
  );
  if (!res.ok || json.error || json.success === false) {
    const msg =
      json.error?.error_user_msg ||
      json.error?.error_user_title ||
      json.error?.message ||
      `subscribed_apps HTTP ${res.status}`;
    const err = new Error(msg) as Error & { graphCode?: number };
    err.graphCode = json.error?.code;
    throw err;
  }

  const checkUrl =
    `${url}?fields=id,subscribed_fields` +
    `&access_token=${encodeURIComponent(pageToken)}`;
  const check = await graphGetLogged(checkUrl, `subscribed_apps GET ${pageId}`);
  const rows = graphDataRows(check);
  const appId = getFbAppId();
  const ours = rows.find((row) => !appId || String(row.id ?? '') === appId) ?? rows[0];
  const fields = Array.isArray(ours?.subscribed_fields)
    ? (ours.subscribed_fields as unknown[]).map((f) => String(f))
    : [];
  const hasLeadgen = fields.includes('leadgen');
  console.log(
    '[fb-connect] subscribed_apps confirm',
    JSON.stringify({
      pageId,
      appId: ours?.id ?? null,
      subscribed_fields: fields,
      leadgen: hasLeadgen,
      apps: rows.length,
    }),
  );
  if (!hasLeadgen) {
    throw new Error('subscribed_apps no listó leadgen después del POST');
  }
}

export async function saveOauthSession(doc: FbOauthSessionDoc): Promise<void> {
  const db = await getMongoDb();
  await db.collection('fb_oauth_sessions').updateOne(
    { sessionId: doc.sessionId },
    { $set: doc },
    { upsert: true },
  );
}

export async function loadOauthSession(sessionId: string): Promise<FbOauthSessionDoc | null> {
  if (!sessionId) return null;
  const db = await getMongoDb();
  const doc = await db.collection<FbOauthSessionDoc>('fb_oauth_sessions').findOne({ sessionId });
  if (!doc) return null;
  if (new Date(doc.expiresAt).getTime() < Date.now()) {
    await db.collection('fb_oauth_sessions').deleteOne({ sessionId });
    return null;
  }
  return doc;
}

export async function deleteOauthSession(sessionId: string): Promise<void> {
  const db = await getMongoDb();
  await db.collection('fb_oauth_sessions').deleteOne({ sessionId });
}

export function newOauthSessionId(): string {
  return crypto.randomBytes(24).toString('hex');
}

export type CompleteFbConnectionResult =
  | { ok: true; reveal: FbConnectReveal | null; pageName: string; formsCount: number; pausedForms: boolean }
  | { ok: false; code: FbConnectErrorCode; message: string };

/** Cliente con 2+ páginas: guarda la página extra, suscribe leadgen y activa sus formularios (multi_formulario). */
async function addExtraPage(a: {
  db: Awaited<ReturnType<typeof getMongoDb>>;
  filter: Record<string, unknown>;
  client: ResellerClient;
  page: FbPageChoice;
  persistable: FbLeadForm[];
  forms: FbLeadForm[];
}): Promise<CompleteFbConnectionResult> {
  const { db, filter, client, page, persistable, forms } = a;
  if (forms.length === 0) {
    return { ok: false, code: 'no_forms', message: fbConnectUserMessage('no_forms') };
  }
  try {
    await subscribePageToLeadgen(page.id, page.access_token);
  } catch (err) {
    console.error('[fb-connect] extra subscribed_apps FAIL', page.id, (err as Error).message);
    return { ok: false, code: 'subscribe', message: fbConnectUserMessage('subscribe') };
  }
  let encrypted: string;
  try {
    encrypted = encryptFbToken(page.access_token);
  } catch {
    return { ok: false, code: 'config', message: fbConnectUserMessage('config') };
  }
  // La página principal conserva sus formularios: se etiquetan con su page_id si aún no lo tenían.
  const primaryId = client.fb_connection?.page_id;
  const existing = (client.formularios ?? []).map((f) => (f.page_id || !primaryId ? f : { ...f, page_id: primaryId }));
  const formularios = mergeFormularios(existing, persistable, true, page.id);
  const now = new Date();
  const extras = (client.fb_extra_pages ?? []).filter((p) => p.page_id !== page.id);
  extras.push({ status: 'connected', page_id: page.id, page_name: page.name, page_access_token: encrypted, connected_at: now });
  await db.collection('leads').updateOne(filter, {
    $set: { fb_extra_pages: extras, formularios, multi_formulario: true, updatedAt: now },
  });
  const activeCount = formularios.filter((f) => f.page_id === page.id && f.activo).length;
  console.log('[fb-connect] pagina extra guardada', client.clientSlug, page.id, 'forms activos', activeCount);
  return { ok: true, reveal: null, pageName: page.name, formsCount: activeCount, pausedForms: false };
}

export async function completeFacebookPageConnection(opts: {
  resellerId: string;
  clientSlug: string;
  page: FbPageChoice;
  /** Agrega la página como EXTRA (sin reemplazar la principal). */
  addPage?: boolean;
}): Promise<CompleteFbConnectionResult> {
  const { resellerId, clientSlug, page } = opts;
  const db = await getMongoDb();
  const filter = {
    _collection_type: 'reseller_client' as const,
    resellerId,
    clientSlug,
  };
  const client = await db.collection<ResellerClient>('leads').findOne(filter);
  if (!client) {
    return { ok: false, code: 'generic', message: 'No encontramos ese cliente. Volvé al listado e intentá de nuevo.' };
  }

  const primaryId = client.fb_connection?.status === 'connected' ? client.fb_connection.page_id : undefined;
  const addExtra = opts.addPage === true && !!primaryId && primaryId !== page.id;

  let listed: FbLeadForm[];
  try {
    listed = await listPageLeadgenForms(page.id, page.access_token);
  } catch (err) {
    console.error('[fb-connect] leadgen_forms', (err as Error).message);
    return {
      ok: false,
      code: 'no_forms',
      message:
        'No pudimos leer los formularios de esa página. Revisá que el perfil tenga permiso para ver leads y volvé a intentar.',
    };
  }
  console.log(
    '[fb-connect] leadgen_forms',
    page.id,
    listed.length ? summarizeLeadgenForms(listed) : '(ninguno)',
  );
  const persistable = listed.filter((f) => !LEADGEN_DELETED_STATUS.has(String(f.status || '').toUpperCase()));
  const forms = usableLeadgenForms(persistable);
  if (addExtra) return addExtraPage({ db, filter, client, page, persistable, forms });
  const activeForms = persistable.filter((f) => pickActiveFormIds(client.formularios, persistable, client.multi_formulario === true).has(f.id));
  const wasConnected = client.fb_connection?.status === 'connected';

  if (forms.length === 0 && !wasConnected) {
    if (listed.length > 0) {
      return { ok: false, code: 'forms_unusable', message: fbConnectUserMessage('forms_unusable') };
    }
    return { ok: false, code: 'no_forms', message: fbConnectUserMessage('no_forms') };
  }

  try {
    await subscribePageToLeadgen(page.id, page.access_token);
    console.log('[fb-connect] subscribed_apps OK', page.id, clientSlug);
  } catch (err) {
    console.error('[fb-connect] subscribed_apps FAIL', page.id, clientSlug, (err as Error).message);
    if (!wasConnected) {
      return { ok: false, code: 'subscribe', message: fbConnectUserMessage('subscribe') };
    }
  }

  const formularios = mergeFormularios(
    client.formularios,
    persistable,
    client.multi_formulario === true,
    client.multi_formulario === true ? page.id : undefined,
  );
  let encrypted: string;
  try {
    encrypted = encryptFbToken(page.access_token);
  } catch (err) {
    console.error('[fb-connect] encrypt', (err as Error).message);
    return { ok: false, code: 'config', message: fbConnectUserMessage('config') };
  }

  const now = new Date();
  const $set: Record<string, unknown> = {
    'fb_connection.status': 'connected',
    'fb_connection.page_id': page.id,
    'fb_connection.page_name': page.name,
    'fb_connection.page_access_token': encrypted,
    'fb_connection.connected_at': now,
    formularios,
    updatedAt: now,
  };

  let reveal: FbConnectReveal | null = null;
  // Clientes nuevos (alta desde el panel, con clave temporal que nadie vio) o sin clave: se genera
  // una contraseña y se muestra el link. Clientes que ya usaban el panel (p. ej. migrados de
  // Zapier) conservan su clave: NO hay que cambiarla y dejarlos afuera.
  const needsNewPassword = !client.clientPasswordHash || client.passwordTemp === true;
  if (!wasConnected && needsNewPassword) {
    const password = generateClientPortalPassword(client.nombre);
    $set.clientPasswordHash = hashClientPassword(password);
    $set.passwordTemp = false;
    reveal = {
      clientSlug,
      nombre: client.nombre,
      password,
      portalUrl: `${getPublicOrigin()}/portal/${resellerId}/cliente/${clientSlug}`,
      pageName: page.name,
      formsCount: activeForms.length,
    };
  }

  await db.collection('leads').updateOne(filter, { $set });
  if (forms.length > activeForms.length) {
    console.log('[fb-connect] formularios ACTIVE en Meta sin enrutar (regla de 1 formulario):', clientSlug, forms.length - activeForms.length);
  }
  console.log(
    '[fb-connect] saved',
    clientSlug,
    'active',
    forms.length,
    'stored',
    formularios.length,
    wasConnected ? 'reconnect' : 'first',
  );
  return {
    ok: true,
    reveal,
    pageName: page.name,
    formsCount: activeForms.length,
    pausedForms: forms.length === 0,
  };
}

export async function resolvePageAccessToken(pageId: string): Promise<string | null> {
  if (!pageId) return process.env.FB_PAGE_ACCESS_TOKEN?.trim() || null;
  try {
    const db = await getMongoDb();
    // Una misma pagina puede estar guardada en varios paneles (p. ej. se movio de un cliente a otro).
    // findOne tomaba el primero en orden natural, casi siempre el viejo con token muerto, y el lead no
    // se podia leer. Ahora se prueban todos, del conexion mas reciente al mas viejo.
    const clients = await db
      .collection<ResellerClient>('leads')
      .find(
        {
          _collection_type: 'reseller_client',
          $or: [
            { 'fb_connection.page_id': pageId, 'fb_connection.status': 'connected' },
            { 'fb_extra_pages.page_id': pageId },
          ],
        },
        { projection: { 'fb_connection.page_access_token': 1, 'fb_connection.page_id': 1, 'fb_connection.connected_at': 1, fb_extra_pages: 1 } },
      )
      .toArray();
    const ts = (v: unknown) => {
      const t = v ? new Date(v as string | number | Date).getTime() : 0;
      return Number.isFinite(t) ? t : 0;
    };
    const candidates = clients
      .map((client) => {
        const extra = client?.fb_extra_pages?.find((p) => p.page_id === pageId);
        const isMain = client?.fb_connection?.page_id === pageId;
        const packed = isMain ? client.fb_connection?.page_access_token : extra?.page_access_token;
        const at = isMain ? ts((client.fb_connection as { connected_at?: unknown })?.connected_at) : ts((extra as { connected_at?: unknown } | undefined)?.connected_at);
        return { packed, at };
      })
      .filter((c) => c.packed)
      .sort((x, y) => y.at - x.at);
    for (const c of candidates) {
      try {
        return decryptFbToken(c.packed as string);
      } catch (err) {
        console.error('[fb-connect] no se pudo descifrar page token', (err as Error).message);
      }
    }
  } catch (err) {
    console.error('[fb-connect] resolvePageAccessToken', (err as Error).message);
  }
  return process.env.FB_PAGE_ACCESS_TOKEN?.trim() || null;
}

export type MetaLeadRecord = {
  field_data?: Array<{ name: string; values: string[] }>;
  form_id?: string;
  ad_id?: string;
  ad_name?: string;
  adset_name?: string;
  campaign_name?: string;
};

export async function fetchMetaLeadById(leadgenId: string, pageId: string): Promise<MetaLeadRecord | null> {
  if (!leadgenId) return null;
  const token = await resolvePageAccessToken(pageId);
  if (!token) {
    console.warn('[fb-connect] sin page token para leadgen_id', leadgenId, 'page', pageId);
    return null;
  }
  try {
    const fields = [
      'id',
      'created_time',
      'ad_id',
      'ad_name',
      'adset_id',
      'adset_name',
      'campaign_id',
      'campaign_name',
      'form_id',
      'field_data',
      'platform',
    ].join(',');
    const url =
      `https://graph.facebook.com/${FB_GRAPH_VERSION}/${encodeURIComponent(leadgenId)}` +
      `?fields=${fields}` +
      `&access_token=${encodeURIComponent(token)}`;
    return await graphRequest<MetaLeadRecord>(url);
  } catch (err) {
    console.error('[fb-connect] GET leadgen', leadgenId, 'page', pageId, (err as Error).message);
    return null;
  }
}
