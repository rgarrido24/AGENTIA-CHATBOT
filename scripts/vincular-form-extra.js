/**
 * Verifica contra Meta con el token de las paginas EXTRA de un cliente y, con --apply, liga el
 * formulario a la pagina que lo contiene (formularios[].page_id) y lo deja activo.
 *   node scripts/vincular-form-extra.js <clientSlug> <formId>           (solo revisa)
 *   node scripts/vincular-form-extra.js <clientSlug> <formId> --apply   (guarda, con respaldo)
 */
const { MongoClient } = require('mongodb');
const crypto = require('crypto');
const fs = require('fs');
const GRAPH = 'https://graph.facebook.com/v21.0';
const [slug, formId] = process.argv.slice(2).filter(a => !a.startsWith('--'));
const APPLY = process.argv.includes('--apply');
if (!slug || !formId) { console.log('Uso: node scripts/vincular-form-extra.js <clientSlug> <formId> [--apply]'); process.exit(1); }
const key = () => crypto.createHash('sha256').update((process.env.FB_TOKEN_ENCRYPTION_KEY || process.env.FB_APP_SECRET || '').trim()).digest();
function dec(p) {
  const [i, t, d] = String(p).split(':');
  const c = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(i, 'hex'));
  c.setAuthTag(Buffer.from(t, 'hex'));
  return Buffer.concat([c.update(Buffer.from(d, 'hex')), c.final()]).toString('utf8');
}
async function get(path, token) {
  try { const r = await fetch(GRAPH + path, { headers: { Authorization: 'Bearer ' + token } }); return await r.json().catch(() => ({})); }
  catch (e) { return { error: { message: String(e.message || e) } }; }
}
const err = b => (b && b.error ? '#' + (b.error.code || '?') + ' ' + String(b.error.message || '').slice(0, 160) : null);

MongoClient.connect(process.env.MONGODB_URI).then(async client => {
  const col = client.db(process.env.MONGODB_DB || 'agentia_chatbot_ventas').collection('leads');
  const cli = await col.findOne({ _collection_type: 'reseller_client', clientSlug: slug });
  if (!cli) { console.log('No existe el cliente', slug); process.exit(1); }
  const otros = await col.find({ _collection_type: 'reseller_client', 'formularios.formId': formId, 'formularios.activo': true, clientSlug: { $ne: slug } }, { projection: { clientSlug: 1, nombre: 1 } }).toArray();
  if (otros.length) console.log('⚠️  El formulario está ACTIVO en otro cliente:', otros.map(o => o.clientSlug).join(', '));
  const appTok = (process.env.FB_APP_ID || '') + '|' + (process.env.FB_APP_SECRET || '');
  let dueña = null;
  for (const p of cli.fb_extra_pages || []) {
    let tok; try { tok = dec(p.page_access_token); } catch { console.log('Página', p.page_id, '- no pude descifrar token'); continue; }
    const dbg = await get('/debug_token?input_token=' + encodeURIComponent(tok) + '&access_token=' + encodeURIComponent(appTok), appTok);
    const valido = !!(dbg.data && dbg.data.is_valid);
    const sub = await get('/' + p.page_id + '/subscribed_apps', tok);
    const leadgen = (sub.data || []).some(a => (a.subscribed_fields || []).includes('leadgen'));
    const mf = await get('/' + p.page_id + '/leadgen_forms?fields=id,name,status,leads_count&limit=100', tok);
    console.log('\nPágina extra:', p.page_id, '|', p.page_name, '| token válido:', valido, '| suscrita a leadgen:', leadgen);
    if (err(sub)) console.log('  subscribed_apps:', err(sub));
    if (err(mf)) console.log('  leadgen_forms:', err(mf));
    (mf.data || []).forEach(x => console.log('   ', x.id, '|', x.status, '| leads:', x.leads_count, '|', x.name));
    const f = (mf.data || []).find(x => String(x.id) === String(formId));
    if (f) dueña = { p, f, valido, leadgen };
  }
  if (!dueña) { console.log('\n⛔ El formulario', formId, 'NO está en ninguna de las páginas extra de', slug); process.exit(1); }
  console.log('\n✅ El formulario', formId, 'pertenece a', dueña.p.page_id, '(' + dueña.p.page_name + ') | estado:', dueña.f.status);
  if (!dueña.valido || !dueña.leadgen) console.log('⚠️  Token no válido o sin suscripción leadgen: reconectar la página.');
  if (!APPLY) { console.log('\n(DRY-RUN: no se cambió nada. Agrega --apply para guardar.)'); process.exit(0); }
  fs.writeFileSync('/tmp/respaldo-' + slug + '-' + Date.now() + '.json', JSON.stringify(cli.formularios || [], null, 2));
  const forms = (cli.formularios || []).slice();
  const i = forms.findIndex(x => String(x.formId) === String(formId));
  const nuevo = { ...(i >= 0 ? forms[i] : {}), formId, formName: dueña.f.name, activo: true, page_id: dueña.p.page_id };
  if (i >= 0) forms[i] = nuevo; else forms.push(nuevo);
  await col.updateOne({ _id: cli._id }, { $set: { formularios: forms } });
  console.log('Guardado. Formularios ahora:'); forms.forEach(x => console.log('  ', x.formId, '| activo:', x.activo, '| page:', x.page_id || '(principal)'));
  process.exit(0);
}).catch(e => { console.log('Error:', e.message); process.exit(1); });
