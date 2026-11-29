import { getMongoDb } from '@/lib/mongodb';
import {
  FB_GRAPH_VERSION,
  buildFacebookOauthUrl,
  signOauthState,
} from '@/lib/facebook-lead-connect';
import { AGENTIA_FB_PAGE_ID } from '@/lib/agentia-panel';

/** Marca en el state OAuth para distinguir el login "bandeja social" del login de leads del portal. */
export const SOCIAL_STATE_RESELLER = '__social__';
export const SOCIAL_CLIENT_ID = 'agentia';

const SOCIAL_SCOPES_DEFAULT = [
  'pages_show_list',
  'pages_messaging',
  'pages_manage_metadata',
  'pages_read_engagement',
  'pages_read_user_content',
  'pages_manage_engagement',
  'instagram_basic',
  'instagram_manage_messages',
  'instagram_manage_comments',
].join(',');

/** Se puede sobreescribir con SOCIAL_OAUTH_SCOPES en Render sin redeploy de código. */
export function getSocialScopes(): string {
  return (process.env.SOCIAL_OAUTH_SCOPES || '').trim() || SOCIAL_SCOPES_DEFAULT;
}

export function buildSocialOauthUrl(): string {
  const state = signOauthState(SOCIAL_STATE_RESELLER, SOCIAL_CLIENT_ID, false);
  const url = new URL(buildFacebookOauthUrl(state));
  url.searchParams.delete('config_id');
  url.searchParams.set('scope', getSocialScopes());
  return url.toString();
}

async function graph<T = any>(path: string, token: string, init?: RequestInit): Promise<T> {
  const sep = path.includes('?') ? '&' : '?';
  const res = await fetch(
    `https://graph.facebook.com/${FB_GRAPH_VERSION}/${path}${sep}access_token=${encodeURIComponent(token)}`,
    { ...init, cache: 'no-store' },
  );
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || json.error) throw new Error(json?.error?.message || `Graph ${res.status}`);
  return json as T;
}

export type SocialConnectResult = {
  pageId: string;
  pageName: string;
  igAccountId: string | null;
  subscribed: string[];
};

/** Guarda el token de la página en business_configs y suscribe los webhooks de mensajes/comentarios. */
export async function completeSocialConnection(page: {
  id: string;
  name: string;
  access_token: string;
}): Promise<SocialConnectResult> {
  const ig = await graph<{ instagram_business_account?: { id: string } }>(
    `${page.id}?fields=instagram_business_account`,
    page.access_token,
  ).catch(() => ({} as any));
  const igAccountId: string | null = ig?.instagram_business_account?.id || null;

  const subscribed: string[] = [];
  await graph(
    `${page.id}/subscribed_apps?subscribed_fields=messages,messaging_postbacks,feed`,
    page.access_token,
    { method: 'POST' },
  );
  subscribed.push('messages', 'messaging_postbacks', 'feed');
  if (igAccountId) {
    try {
      await graph(`${igAccountId}/subscribed_apps?subscribed_fields=comments,messages`, page.access_token, {
        method: 'POST',
      });
      subscribed.push('instagram:comments', 'instagram:messages');
    } catch (e) {
      console.warn('[social-connect] IG subscribe', (e as Error).message);
    }
  }

  const db = await getMongoDb();
  const set: Record<string, unknown> = {
    pageId: page.id,
    accessToken: page.access_token,
    socialConnectedAt: new Date(),
    socialPageName: page.name,
    updatedAt: new Date(),
  };
  if (igAccountId) set.igAccountId = igAccountId;
  await db
    .collection('business_configs')
    .updateOne(
      { clientId: SOCIAL_CLIENT_ID },
      { $set: set, $setOnInsert: { clientId: SOCIAL_CLIENT_ID } },
      { upsert: true },
    );
  return { pageId: page.id, pageName: page.name, igAccountId, subscribed };
}

export async function getSocialStatus() {
  const db = await getMongoDb();
  const doc: any = await db.collection('business_configs').findOne({ clientId: SOCIAL_CLIENT_ID });
  return {
    connected: Boolean(doc?.accessToken && doc?.pageId),
    pageId: doc?.pageId || null,
    pageName: doc?.socialPageName || null,
    igAccountId: doc?.igAccountId || null,
    connectedAt: doc?.socialConnectedAt || null,
    expectedPageId: AGENTIA_FB_PAGE_ID,
  };
}
