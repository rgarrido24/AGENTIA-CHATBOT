/** SABUCAN — Google Wallet loyalty helpers (server-only secrets) */

export {
  POINTS_RATE,
  calcularPuntos,
} from '@/lib/wallet-sabucan-points';
import { TENANTS, tenantRecompensa, type TenantConfig } from '@/lib/wallet-tenant';
import { buildLoyaltyObjectTextModules } from '@/lib/wallet-pass-modules';
import { heroTarjetaImagen } from '@/lib/wallet-hero';

export const SABUCAN_WALLET_CLASS_SUFFIX = 'sabucan_lealtad';

const WALLET_SCOPE = 'https://www.googleapis.com/auth/wallet_object.issuer';

export type GoogleWalletServiceAccount = {
  client_email: string;
  private_key: string;
};

export function getWalletIssuerId(): string | null {
  const id = (process.env.GOOGLE_WALLET_ISSUER_ID ?? '').trim();
  return id || null;
}

export function getWalletServiceAccount(): GoogleWalletServiceAccount | null {
  const raw = (process.env.GOOGLE_WALLET_SERVICE_ACCOUNT_JSON ?? '').trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<GoogleWalletServiceAccount>;
    if (!parsed.client_email || !parsed.private_key) return null;
    return {
      client_email: parsed.client_email,
      private_key: parsed.private_key.replace(/\\n/g, '\n'),
    };
  } catch {
    return null;
  }
}

export function sabucanClassId(issuerId: string): string {
  return `${issuerId}.${SABUCAN_WALLET_CLASS_SUFFIX}`;
}

export function sabucanObjectId(issuerId: string, clienteId: string): string {
  const safe = String(clienteId).replace(/[^a-zA-Z0-9_-]/g, '-');
  return `${issuerId}.sabucan-${safe}`;
}

export async function getWalletAccessToken(): Promise<string | null> {
  const sa = getWalletServiceAccount();
  if (!sa) return null;
  try {
    const { google } = await import('googleapis');
    const auth = new google.auth.GoogleAuth({
      credentials: {
        client_email: sa.client_email,
        private_key: sa.private_key,
      },
      scopes: [WALLET_SCOPE],
    });
    const client = await auth.getClient();
    const tokenResponse = await client.getAccessToken();
    return tokenResponse.token ?? null;
  } catch (e) {
    console.warn(
      '[wallet-sabucan] access token:',
      e instanceof Error ? e.message : e,
    );
    return null;
  }
}

/**
 * Actualiza el saldo del loyalty object ya guardado en Google Wallet.
 * Si el pase no existe (cliente nunca lo agregó), falla en silencio.
 */
export async function actualizarPaseWallet(
  objectId: string,
  puntosNuevos: number,
  tenant?: TenantConfig,
): Promise<boolean> {
  const id = String(objectId ?? '').trim();
  if (!id) return false;

  const rec = tenant ? tenantRecompensa(tenant) : null;
  const esSellos = rec?.modelo === 'sellos';
  const balance = Math.max(0, Number(puntosNuevos) || 0);
  const balanceStr = esSellos
    ? String(Math.round(balance))
    : (Math.round(balance * 10) / 10).toFixed(1);

  const patch: Record<string, unknown> = {
    loyaltyPoints: {
      label: esSellos ? (tenant?.tarroHero ? 'Visitas' : 'Sellos') : 'Puntos',
      balance: { string: balanceStr },
    },
  };
  if (esSellos && tenant?.tarroHero && tenant.visitasMes) {
    const pos = Math.max(0, Math.min(6, Math.round(balance)));
    patch.heroImage = {
      sourceUri: { uri: `${tenant.tarroHero}${pos}-6.png?v=1` },
      contentDescription: { defaultValue: { language: 'es', value: `Llevas ${pos} de 6 visitas este mes` } },
    };
  } else if (esSellos && tenant?.tarroHero && rec) {
    const meta = rec.parametro;
    const pos = balance > 0 && balance % meta === 0 ? meta : balance % meta;
    patch.heroImage = {
      sourceUri: { uri: `${tenant.tarroHero}${pos}-${meta}.png?v=1` },
      contentDescription: { defaultValue: { language: 'es', value: `Tu tarro: ${pos} de ${meta} visitas` } },
    };
  } else if (tenant && !tenant.tarroHero) {
    const hero = heroTarjetaImagen(tenant, balance);
    if (hero) patch.heroImage = hero;
  }
  if (tenant) {
    patch.textModulesData = buildLoyaltyObjectTextModules(tenant, balance);
  }

  try {
    const accessToken = await getWalletAccessToken();
    if (!accessToken) return false;

    const url = `https://walletobjects.googleapis.com/walletobjects/v1/loyaltyObject/${encodeURIComponent(id)}`;
    const res = await fetch(url, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(patch),
    });

    if (!res.ok) {
      // 404 = pase no instalado aún — esperado y silencioso
      if (res.status !== 404) {
        const body = await res.text().catch(() => '');
        console.warn(
          `[wallet-sabucan] PATCH ${res.status} object=${id}`,
          body.slice(0, 300),
        );
      }
      return false;
    }
    return true;
  } catch (e) {
    console.warn(
      '[wallet-sabucan] actualizarPaseWallet:',
      e instanceof Error ? e.message : e,
    );
    return false;
  }
}

/** Sync Wallet genérico por objectId completo. */
export async function syncWalletPuntosByObjectId(
  objectId: string,
  puntosNuevos: number,
  tenant?: TenantConfig,
): Promise<void> {
  try {
    if (!objectId) return;
    await actualizarPaseWallet(objectId, puntosNuevos, tenant);
  } catch (e) {
    console.warn(
      '[wallet] syncWalletPuntosByObjectId:',
      e instanceof Error ? e.message : e,
    );
  }
}

/** Construye objectId del cliente y hace PATCH; nunca lanza. */
export async function syncSabucanWalletPuntos(
  clienteId: string,
  puntosNuevos: number,
): Promise<void> {
  try {
    const issuerId = getWalletIssuerId();
    if (!issuerId || !clienteId) return;
    const objectId = sabucanObjectId(issuerId, clienteId);
    await actualizarPaseWallet(objectId, puntosNuevos, TENANTS.sabucan);
  } catch (e) {
    console.warn(
      '[wallet-sabucan] syncSabucanWalletPuntos:',
      e instanceof Error ? e.message : e,
    );
  }
}
