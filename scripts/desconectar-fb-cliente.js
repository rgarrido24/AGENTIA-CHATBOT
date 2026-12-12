/**
 * Desconecta la pagina de Facebook guardada en un cliente (cuando la misma pagina se paso a otro panel).
 * Por defecto es ENSAYO. Guarda copia del fb_connection en leads_reasignados_backup.
 *
 *   node scripts/desconectar-fb-cliente.js <slug> [--apply]
 *
 * Pone fb_connection.status='disconnected' y borra el token. NO borra leads ni formularios.
 */
const { MongoClient } = require('mongodb');
const slug = process.argv.slice(2).find((a) => !a.startsWith('--'));
const APPLY = process.argv.includes('--apply');
if (!slug) { console.log('Uso: node scripts/desconectar-fb-cliente.js <slug> [--apply]'); process.exit(1); }

(async () => {
  const c = new MongoClient(process.env.MONGODB_URI);
  await c.connect();
  const db = c.db(process.env.MONGODB_DB || 'agentia_chatbot_ventas');
  const col = db.collection('leads');
  const cli = await col.findOne({ _collection_type: 'reseller_client', clientSlug: slug });
  if (!cli) { console.log('No existe el cliente ' + slug); await c.close(); return; }
  const fb = cli.fb_connection;
  if (!fb) { console.log('El cliente no tiene fb_connection. Nada que hacer.'); await c.close(); return; }
  console.log('Cliente: ' + slug + ' (' + cli.nombre + ') | panel: ' + cli.status);
  console.log('fb_connection: status=' + fb.status + ' page_id=' + fb.page_id + ' page_name=' + fb.page_name + ' connected_at=' + fb.connected_at);
  const otros = await col.find({ _collection_type: 'reseller_client', clientSlug: { $ne: slug }, 'fb_connection.page_id': fb.page_id }).project({ clientSlug: 1, 'fb_connection.status': 1, 'fb_connection.connected_at': 1 }).toArray();
  console.log('Otros clientes con la MISMA pagina: ' + (otros.length ? otros.map((o) => o.clientSlug + ' [' + o.fb_connection.status + ']').join(', ') : 'ninguno'));
  if (!otros.length) console.log('OJO: ningun otro cliente tiene esta pagina; desconectar lo dejaria sin conexion.');
  if (!APPLY) { console.log('\nENSAYO: no se cambio nada. Repite con --apply'); await c.close(); return; }
  await db.collection('leads_reasignados_backup').insertOne({ tipo: 'fb_connection_desconectada', clientSlug: slug, fb_connection: fb, at: new Date() });
  const r = await col.updateOne(
    { _id: cli._id },
    { $set: { 'fb_connection.status': 'disconnected', 'fb_connection.disconnected_at': new Date() }, $unset: { 'fb_connection.page_access_token': '' } },
  );
  console.log('\nLISTO. Modificados: ' + r.modifiedCount + ' (respaldo guardado)');
  await c.close();
})().catch((e) => { console.error(e); process.exit(1); });
