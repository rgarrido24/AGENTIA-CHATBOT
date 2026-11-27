/**
 * Auditoria de leads por cliente (solo lectura). Compara el volumen de leads por semana en el panel,
 * y contra Meta en los ultimos 14 dias (cuantos leads tiene Meta que NO llegaron al panel).
 *   node scripts/auditoria-leads-luciano.js [resellerId=luciano] [semanas=8]
 */
const { MongoClient } = require('mongodb');
const crypto = require('crypto');
const G = 'https://graph.facebook.com/v21.0';
const RES = process.argv[2] || 'luciano';
const WEEKS = Number(process.argv[3] || 8);
const DAY = 864e5;
const key = () => crypto.createHash('sha256').update((process.env.FB_TOKEN_ENCRYPTION_KEY || process.env.FB_APP_SECRET || '').trim()).digest();
function dec(p) { const [i, t, d] = String(p).split(':'); const c = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(i, 'hex')); c.setAuthTag(Buffer.from(t, 'hex')); return Buffer.concat([c.update(Buffer.from(d, 'hex')), c.final()]).toString('utf8'); }
async function metaLeads(formId, token, since) {
  let url = G + '/' + formId + '/leads?fields=id,created_time,field_data&limit=100';
  const out = [];
  for (let n = 0; url && n < 8; n++) {
    const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    const j = await r.json().catch(() => ({}));
    if (j.error) throw new Error('#' + j.error.code);
    const page = j.data || [];
    out.push(...page.filter(l => new Date(l.created_time) >= since));
    if (page.length && new Date(page[page.length - 1].created_time) < since) break;
    url = j.paging && j.paging.next ? j.paging.next : null;
  }
  return out;
}
const esPrueba = l => (l.field_data || []).some(x => /<\s*test lead/i.test(String((x.values || [])[0] || '')));

MongoClient.connect(process.env.MONGODB_URI).then(async cl => {
  const col = cl.db(process.env.MONGODB_DB || 'agentia_chatbot_ventas').collection('leads');
  const clients = await col.find({ _collection_type: 'reseller_client', resellerId: RES }).toArray();
  const now = Date.now();
  const since14 = new Date(now - 14 * DAY);
  console.log('Clientes de', RES + ':', clients.length, '| semanas:', WEEKS, '\n');
  const rows = [];
  for (const c of clients) {
    const leads = await col.find({ clientSlug: c.clientSlug, _collection_type: { $ne: 'reseller_client' }, es_prueba: { $ne: true }, createdAt: { $gte: new Date(now - WEEKS * 7 * DAY) } }, { projection: { createdAt: 1, leadgen_id: 1 } }).toArray();
    const wk = Array(WEEKS).fill(0);
    let last = 0;
    leads.forEach(l => { const t = new Date(l.createdAt).getTime(); last = Math.max(last, t); const i = Math.floor((now - t) / (7 * DAY)); if (i >= 0 && i < WEEKS) wk[i]++; });
    const ult = await col.find({ clientSlug: c.clientSlug, _collection_type: { $ne: 'reseller_client' }, es_prueba: { $ne: true } }, { projection: { createdAt: 1 } }).sort({ createdAt: -1 }).limit(1).toArray();
    const base = wk.slice(2).reduce((a, b) => a + b, 0) / Math.max(1, WEEKS - 2);
    const act = wk[0], prev = wk[1];
    const alertas = [];
    if (base >= 3 && act < base * 0.5) alertas.push('BAJA ' + Math.round((1 - act / base) * 100) + '%');
    if (base >= 1 && act === 0) alertas.push('SIN LEADS 7d');
    if (c.status !== 'activo') alertas.push('cliente ' + c.status);
    if (!c.fb_connection || c.fb_connection.status !== 'connected') alertas.push('FB desconectado');
    // Meta vs panel (14 dias), solo formularios activos
    let faltan = '-', metaTot = '-';
    const forms = (c.formularios || []).filter(f => f.activo);
    if (!forms.length) alertas.push('sin formulario activo');
    else {
      let m = 0, f = 0, err = '';
      const mainTok = c.fb_connection && c.fb_connection.page_access_token;
      for (const fm of forms) {
        const ex = (c.fb_extra_pages || []).find(p => fm.page_id && String(p.page_id) === String(fm.page_id));
        const packed = (ex && ex.page_access_token) || mainTok;
        if (!packed) { err = 'sin token'; continue; }
        try {
          const ml = (await metaLeads(fm.formId, dec(packed), since14)).filter(l => !esPrueba(l));
          const ids = ml.map(l => String(l.id));
          const ya = ids.length ? await col.countDocuments({ leadgen_id: { $in: ids } }) : 0;
          m += ml.length; f += ids.length - ya;
        } catch (e) { err = e.message; }
      }
      if (err) { alertas.push('Meta no lee (' + err + ')'); }
      else { metaTot = m; faltan = f; if (f > 0) alertas.push('FALTAN ' + f + ' en panel'); }
    }
    rows.push({ slug: c.clientSlug, act, prev, base: Math.round(base * 10) / 10, ult: ult[0] ? new Date(ult[0].createdAt).toISOString().slice(0, 10) : '-', metaTot, faltan, alertas, wk });
  }
  rows.sort((a, b) => b.alertas.length - a.alertas.length);
  console.log('slug | sem actual | sem previa | prom sem anteriores | ultimo lead | Meta 14d | faltan | ALERTAS');
  rows.forEach(r => console.log([r.slug, r.act, r.prev, r.base, r.ult, r.metaTot, r.faltan, r.alertas.join(', ') || 'ok'].join(' | ')));
  const tot = rows.reduce((a, r) => a + r.act, 0), totPrev = rows.reduce((a, r) => a + r.prev, 0);
  const sem = Array(WEEKS).fill(0); rows.forEach(r => r.wk.forEach((v, i) => sem[i] += v));
  console.log('\nTOTAL leads por semana (de la mas reciente a la mas antigua):', sem.join(', '));
  console.log('Esta semana:', tot, '| semana previa:', totPrev, '| con alertas:', rows.filter(r => r.alertas.length).length, 'de', rows.length);
  console.log('Faltan en panel (Meta 14d):', rows.reduce((a, r) => a + (Number(r.faltan) || 0), 0));
  process.exit(0);
}).catch(e => { console.log('Error:', e.message); process.exit(1); });
