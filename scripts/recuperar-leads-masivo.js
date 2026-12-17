/**
 * Recupera leads de Meta para TODOS los clientes conectados (reseller_client con fb_connection),
 * reutilizando scripts/recuperar-leads-meta.js (misma deduplicacion por leadgen_id / telefono+fecha).
 * Usa el token de PAGINA de cada cliente (no gasta el limite de llamadas de la app).
 *
 *   SINCE=2026-12-02 node scripts/recuperar-leads-masivo.js            (ENSAYO: no escribe nada)
 *   APPLY=1 SINCE=2026-12-02 node scripts/recuperar-leads-masivo.js    (inserta de verdad)
 *   ... node scripts/recuperar-leads-masivo.js <texto-de-slug>         (solo clientes cuyo slug contenga el texto)
 *
 * SINCE es obligatorio (AAAA-MM-DD, hora Mexico). No imprime tokens.
 */
const { MongoClient } = require('mongodb');
const { spawnSync } = require('child_process');
const path = require('path');

const SINCE = process.env.SINCE;
const APPLY = process.env.APPLY === '1';
const FILTER = (process.argv[2] || '').toLowerCase();
if (!SINCE || !/^\d{4}-\d{2}-\d{2}$/.test(SINCE)) {
  console.log('Falta SINCE=AAAA-MM-DD. Ej: SINCE=2026-12-02 node scripts/recuperar-leads-masivo.js');
  process.exit(1);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const n = (re, s) => { const m = re.exec(s); return m ? Number(m[1]) : null; };

(async () => {
  const c = new MongoClient(process.env.MONGODB_URI);
  await c.connect();
  const col = c.db(process.env.MONGODB_DB || 'agentia_chatbot_ventas').collection('leads');
  const clientes = await col
    .find({ _collection_type: 'reseller_client', 'fb_connection.page_id': { $exists: true }, status: { $ne: 'suspendido' } })
    .project({ clientSlug: 1, nombre: 1, formularios: 1 })
    .toArray();
  await c.close();

  const lista = clientes
    .filter((x) => !FILTER || String(x.clientSlug).toLowerCase().includes(FILTER))
    .sort((a, b) => String(a.clientSlug).localeCompare(String(b.clientSlug)));
  console.log((APPLY ? 'APLICANDO' : 'ENSAYO (no escribe)') + ' | desde ' + SINCE + ' | clientes: ' + lista.length + '\n');

  let totMeta = 0, totNuevos = 0, totIns = 0, errores = 0, sinForm = 0;
  for (const cl of lista) {
    const forms = [...new Set((cl.formularios || []).filter((f) => f && f.formId && f.activo !== false).map((f) => String(f.formId)))];
    if (!forms.length) { sinForm++; console.log('SIN FORM  ' + cl.clientSlug); continue; }
    for (const formId of forms) {
      const r = spawnSync(process.execPath, [path.join(__dirname, 'recuperar-leads-meta.js'), cl.clientSlug, formId], {
        env: { ...process.env, SINCE, APPLY: APPLY ? '1' : '0' },
        encoding: 'utf8',
        timeout: 120000,
      });
      const out = (r.stdout || '') + (r.stderr || '');
      const err = /Graph #|ABORTO|Error|TypeError/i.test(out) && !/INSERTADOS|a insertar/.test(out);
      if (err || r.status !== 0 && !/a insertar/.test(out)) {
        errores++;
        const linea = out.split('\n').find((l) => /Graph #|ABORTO|Error/i.test(l)) || 'fallo sin detalle';
        console.log('ERROR     ' + cl.clientSlug + ' form ' + formId + ' -> ' + linea.slice(0, 160));
        continue;
      }
      const enMeta = n(/Leads en Meta para el formulario: (\d+)/, out);
      const desde = n(/Desde [\d-]+: (\d+)/, out);
      const nuevos = n(/a insertar: (\d+)/, out);
      const ins = n(/INSERTADOS: (\d+)/, out);
      totMeta += desde != null ? desde : enMeta || 0;
      totNuevos += nuevos || 0;
      totIns += ins || 0;
      console.log(
        (APPLY ? 'OK        ' : 'ENSAYO    ') + cl.clientSlug.padEnd(24) + ' form ' + formId +
          ' | en Meta desde ' + SINCE + ': ' + (desde != null ? desde : enMeta) + ' | nuevos: ' + (nuevos || 0) +
          (APPLY ? ' | insertados: ' + (ins || 0) : ''),
      );
      await sleep(1500);
    }
  }
  console.log('\nResumen: clientes ' + lista.length + ' | sin formulario ' + sinForm + ' | errores ' + errores +
    ' | leads en Meta desde ' + SINCE + ' ' + totMeta + ' | nuevos ' + totNuevos + (APPLY ? ' | INSERTADOS ' + totIns : ''));
  if (!APPLY) console.log('Fue ENSAYO. Para insertar: APPLY=1 SINCE=' + SINCE + ' node scripts/recuperar-leads-masivo.js');
})().catch((e) => { console.error('FALLO:', e.message); process.exit(1); });
