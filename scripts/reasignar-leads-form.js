/**
 * Mueve al cliente correcto los leads de un formulario que cayeron en el panel de OTRO cliente
 * (formId repetido en dos clientes). Por defecto es ENSAYO: no escribe nada.
 *
 *   node scripts/reasignar-leads-form.js <formId> <slugDestino>             (ensayo)
 *   node scripts/reasignar-leads-form.js <formId> <slugDestino> --apply     (mueve, con respaldo)
 *
 * Solo toca leads con form_id = <formId> cuyo clientSlug != destino. Guarda copia de cada lead
 * movido en la coleccion leads_reasignados_backup antes de cambiarlo.
 */
const { MongoClient } = require('mongodb');
const [formId, destino] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const APPLY = process.argv.includes('--apply');
if (!formId || !destino) {
  console.log('Uso: node scripts/reasignar-leads-form.js <formId> <slugDestino> [--apply]');
  process.exit(1);
}

(async () => {
  const c = new MongoClient(process.env.MONGODB_URI);
  await c.connect();
  const db = c.db(process.env.MONGODB_DB || 'agentia_chatbot_ventas');
  const col = db.collection('leads');

  const dest = await col.findOne({ _collection_type: 'reseller_client', clientSlug: destino });
  if (!dest) { console.log('ABORTO: no existe el cliente destino ' + destino); await c.close(); return; }
  const tieneForm = (dest.formularios || []).some((f) => String(f.formId) === String(formId) && f.activo === true);
  console.log('Destino: ' + destino + ' (' + dest.nombre + ') | resellerId ' + dest.resellerId + ' | formulario activo en destino: ' + (tieneForm ? 'SI' : 'NO'));
  if (!tieneForm) { console.log('ABORTO: el formulario no esta activo en el cliente destino. Activalo primero.'); await c.close(); return; }

  const leads = await col
    .find({ form_id: String(formId), _collection_type: { $ne: 'reseller_client' }, clientSlug: { $ne: destino } })
    .toArray();
  const porCliente = {};
  leads.forEach((l) => { porCliente[l.clientSlug] = (porCliente[l.clientSlug] || 0) + 1; });
  console.log('\nLeads del formulario ' + formId + ' en OTROS clientes: ' + leads.length);
  Object.entries(porCliente).forEach(([k, v]) => console.log('  ' + k + ': ' + v));
  leads
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
    .forEach((l) => console.log('  ' + new Date(l.createdAt).toISOString().slice(0, 16) + ' | ' + String(l.clientSlug).padEnd(18) + ' | ' + String(l.nombre || '(sin nombre)').slice(0, 28)));

  if (!leads.length) { console.log('\nNada que mover.'); await c.close(); return; }
  if (!APPLY) { console.log('\nENSAYO: no se escribio nada. Para mover: agrega --apply'); await c.close(); return; }

  await db.collection('leads_reasignados_backup').insertMany(
    leads.map((l) => ({ ...l, _backup_at: new Date(), _reasignado_a: destino })),
  );
  const res = await col.bulkWrite(
    leads.map((l) => ({
      updateOne: {
        filter: { _id: l._id },
        update: { $set: { clientSlug: destino, resellerId: dest.resellerId, reasignado_desde: l.clientSlug, reasignado_at: new Date() } },
      },
    })),
  );
  console.log('\nMOVIDOS: ' + res.modifiedCount + ' de ' + leads.length + ' (respaldo en leads_reasignados_backup)');
  await c.close();
})().catch((e) => { console.error('FALLO:', e.message); process.exit(1); });
