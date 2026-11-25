import type { Db } from 'mongodb';
import { FB_GRAPH_VERSION } from '@/lib/facebook-lead-connect';
import { decryptFbToken } from '@/lib/fb-token-crypto';
import { isMetaTestLeadFields } from '@/lib/facebook-test-lead';
import type { ResellerClient } from '@/lib/reseller-auth';

/**
 * Recupera leads que Meta tiene guardados en un formulario y que nunca llegaron al panel del cliente
 * (conexión caída, formulario sin ligar, token vencido…). Misma lógica que scripts/recuperar-leads-meta.js,
 * pero con vista previa (apply=false) y sin leads de prueba de Meta.
 */

const MAX_DAYS = 90; // Meta conserva los leads ~90 días
const MAX_PAGES = 20;

export type RecoverPreviewRow = { fecha: string; nombre: string; telefono: string };

export type RecoverResult =
  | {
      ok: true;
      total: number;
      existentes: number;
      pruebas: number;
      aInsertar: number;
      insertados: number;
      filas: RecoverPreviewRow[];
    }
  | { ok: false; error: string };

function normPhone(p: unknown): string {
  const d = String(p || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('549')) return d;
  if (d.startsWith('54')) return '549' + d.slice(2);
  if (d.length === 10) return '549' + d;
  return d;
}
const last10 = (t: unknown) => String(t || '').replace(/\D/g, '').slice(-10);
const STANDARD = new Set(['full_name', 'nombre_completo', 'name', 'phone_number', 'telefono', 'phone', 'email', 'correo']);

type MetaLead = {
  id: string;
  created_time: string;
  field_data?: Array<{ name: string; values: string[] }>;
  ad_name?: string;
  adset_name?: string;
  campaign_name?: string;
};

async function fetchAll(formId: string, token: string, since: Date): Promise<MetaLead[]> {
  let url =
    `https://graph.facebook.com/${FB_GRAPH_VERSION}/${encodeURIComponent(formId)}/leads` +
    `?fields=id,created_time,field_data,ad_name,adset_name,campaign_name&limit=100`;
  const out: MetaLead[] = [];
  for (let n = 0; url && n < MAX_PAGES; n++) {
    const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' });
    const j = (await r.json().catch(() => ({}))) as {
      data?: MetaLead[];
      error?: { code?: number; message?: string };
      paging?: { next?: string };
    };
    if (j.error) {
      const e = new Error(`#${j.error.code ?? '?'} ${String(j.error.message || '').slice(0, 160)}`);
      (e as Error & { meta?: boolean }).meta = true;
      throw e;
    }
    out.push(...(j.data || []));
    url = j.paging?.next || '';
  }
  return out.filter((l) => new Date(l.created_time) >= since);
}

/** Candidatos de token para un formulario: la página a la que está ligado, luego la principal, luego las extras. */
function tokenCandidates(client: ResellerClient, formId: string): Array<{ page_id: string; token: string }> {
  const frm = (client.formularios || []).find((f) => String(f.formId) === String(formId));
  const all: Array<{ page_id: string; packed?: string }> = [];
  const fb = client.fb_connection;
  const extras = client.fb_extra_pages || [];
  if (frm?.page_id) {
    const e = extras.find((p) => String(p.page_id) === String(frm.page_id));
    if (e) all.push({ page_id: e.page_id, packed: e.page_access_token });
    if (fb?.page_id && String(fb.page_id) === String(frm.page_id)) all.push({ page_id: fb.page_id, packed: fb.page_access_token });
  }
  if (fb?.page_id) all.push({ page_id: fb.page_id, packed: fb.page_access_token });
  extras.forEach((e) => all.push({ page_id: e.page_id, packed: e.page_access_token }));
  const seen = new Set<string>();
  const out: Array<{ page_id: string; token: string }> = [];
  for (const c of all) {
    if (!c.packed || seen.has(c.page_id)) continue;
    seen.add(c.page_id);
    try {
      out.push({ page_id: String(c.page_id), token: decryptFbToken(c.packed) });
    } catch {
      /* token ilegible: se ignora */
    }
  }
  return out;
}

export async function recoverFormLeads(opts: {
  db: Db;
  client: ResellerClient;
  formId: string;
  sinceDays: number;
  apply: boolean;
}): Promise<RecoverResult> {
  const { db, client, formId, apply } = opts;
  const sinceDays = Math.min(Math.max(Math.floor(opts.sinceDays) || 0, 1), MAX_DAYS);
  const since = new Date(Date.now() - sinceDays * 864e5);

  if (!(client.formularios || []).some((f) => String(f.formId) === String(formId))) {
    return { ok: false, error: 'Ese formulario no está registrado en este cliente.' };
  }
  const cands = tokenCandidates(client, formId);
  if (!cands.length) {
    return { ok: false, error: 'Este cliente no tiene una página de Facebook conectada. Conectala primero.' };
  }

  let meta: MetaLead[] | null = null;
  let PAGE = '';
  let lastErr = '';
  for (const c of cands) {
    try {
      meta = await fetchAll(formId, c.token, since);
      PAGE = c.page_id;
      break;
    } catch (e) {
      lastErr = (e as Error).message;
    }
  }
  if (!meta) {
    return {
      ok: false,
      error: `Meta no deja leer este formulario con las páginas conectadas (${lastErr}). Reconectá Facebook con la página que tiene el formulario.`,
    };
  }

  const slug = client.clientSlug;
  const docs = meta.map((L) => {
    const fd: Record<string, string> = {};
    (L.field_data || []).forEach((x) => {
      if (x?.name && x.values?.[0]) fd[x.name] = x.values[0];
    });
    const nombre =
      fd.full_name || fd.nombre_completo || fd.name || fd.nombre || [fd.first_name, fd.last_name].filter(Boolean).join(' ') || '';
    const telKey =
      ['phone_number', 'whatsapp_number', 'telefono', 'phone', 'whatsapp', 'numero_de_whatsapp', 'celular'].find((k) => fd[k]) ||
      Object.keys(fd).find((k) => /phone|tel|whats|celu|numero|number/i.test(k) && /\d{6,}/.test(String(fd[k])));
    const tel = normPhone(telKey ? fd[telKey] : '');
    const form_fields: Record<string, string> = {};
    Object.keys(fd).forEach((k) => {
      if (!STANDARD.has(k)) form_fields[k] = fd[k];
    });
    const fecha = new Date(L.created_time);
    const campana = L.campaign_name || '';
    return {
      esPrueba: isMetaTestLeadFields(fd),
      doc: {
        leadId: (tel || 'fb_' + L.id) + '_' + PAGE + '_agentia-ventas',
        adset: L.adset_name || '',
        bot_status: 'active',
        campana,
        canal_origen: 'fb-ads',
        clientId: 'agentia-ventas',
        clientSlug: slug,
        createdAt: fecha,
        email: fd.email || fd.correo || '',
        form_fields,
        form_id: formId,
        lastMessage: 'Lead desde FB Ads - ' + campana,
        lastMessageAt: fecha,
        leadgen_id: String(L.id),
        messageCount: 1,
        nombre,
        pageId: PAGE,
        pipeline: 'agentia',
        platform: 'facebook',
        resellerId: client.resellerId || 'luciano',
        senderId: tel,
        senderName: nombre,
        source: 'facebook',
        source_meta: true,
        status: 'nuevos',
        status_vendedor: 'nuevo',
        tags: ['fb-ads', campana].filter(Boolean),
        telefono: tel,
        updatedAt: fecha,
        recuperado_manual: true,
      },
    };
  });

  const reales = docs.filter((d) => !d.esPrueba).map((d) => d.doc);
  const pruebas = docs.length - reales.length;
  const col = db.collection('leads');

  const ya = await col
    .find(
      { $or: [{ leadgen_id: { $in: reales.map((d) => d.leadgen_id) } }, { leadId: { $in: reales.map((d) => d.leadId) } }] },
      { projection: { leadgen_id: 1, leadId: 1 } },
    )
    .toArray();
  const yaI = new Set(ya.map((x) => x.leadgen_id));
  const yaL = new Set(ya.map((x) => x.leadId));

  // Mismo teléfono (últimos 10 dígitos) en el cliente a ±2 días: es el mismo lead que entró por otra vía.
  const minFecha = reales.length ? new Date(Math.min(...reales.map((d) => d.createdAt.getTime())) - 3 * 864e5) : new Date();
  const previos = await col
    .find(
      { clientSlug: slug, _collection_type: { $ne: 'reseller_client' }, createdAt: { $gte: minFecha } },
      { projection: { telefono: 1, senderId: 1, createdAt: 1 } },
    )
    .toArray();
  const telPrevio = new Map<string, number[]>();
  previos.forEach((x) => {
    [x.telefono, x.senderId].forEach((t) => {
      const k = last10(t);
      if (k.length >= 8) telPrevio.set(k, (telPrevio.get(k) || []).concat(new Date(x.createdAt as Date).getTime()));
    });
  });
  const mismoTel = (d: (typeof reales)[number]) => {
    const k = last10(d.telefono);
    return k.length >= 8 && (telPrevio.get(k) || []).some((t) => Math.abs(t - d.createdAt.getTime()) <= 2 * 864e5);
  };

  const nuevos = reales
    .filter((d) => !yaI.has(d.leadgen_id) && !yaL.has(d.leadId) && !mismoTel(d))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  let insertados = 0;
  if (apply && nuevos.length) {
    const res = await col.insertMany(nuevos as unknown as Record<string, unknown>[], { ordered: false });
    insertados = res.insertedCount;
  }

  return {
    ok: true,
    total: docs.length,
    existentes: reales.length - nuevos.length,
    pruebas,
    aInsertar: nuevos.length,
    insertados,
    filas: nuevos.map((d) => ({
      fecha: d.createdAt.toISOString(),
      nombre: d.nombre || '(sin nombre)',
      telefono: d.telefono || '(sin teléfono)',
    })),
  };
}
