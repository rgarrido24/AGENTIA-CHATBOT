/**
 * SOLO LECTURA. Quien usa su panel: por cliente, notificaciones instaladas + si trabaja sus leads.
 *   node scripts/uso-paneles.js [resellerId=luciano] [dias=30]
 *
 * Columnas:
 *  push     = dispositivos con notificaciones instaladas (desde cuando)
 *  leads    = leads recibidos en los ultimos <dias>
 *  tocados  = de esos, cuantos tienen estado distinto de "en_seguimiento" o tienen notas (alguien los trabajo)
 *  ult.toque= fecha del ultimo lead tocado (updatedAt) en todo su historial
 * Un cliente con muchos leads y 0 tocados y sin push casi seguro no entra al panel.
 */
const { MongoClient } = require("mongodb");
const mx = (d) => (d ? new Date(d).toLocaleDateString("es-MX", { timeZone: "America/Mexico_City", day: "2-digit", month: "short" }) : "-");
const pad = (s, n) => String(s).slice(0, n).padEnd(n);

(async () => {
  const reseller = (process.argv[2] || "luciano").toLowerCase();
  const dias = Number(process.argv[3]) || 30;
  const desde = new Date(Date.now() - dias * 86400000);
  const c = new MongoClient(process.env.MONGODB_URI);
  await c.connect();
  const db = c.db(process.env.MONGODB_DB || undefined);
  const col = db.collection("leads");
  const clientes = await col
    .find({ _collection_type: "reseller_client", resellerId: reseller, status: { $ne: "inactivo" } })
    .project({ clientSlug: 1, nombre: 1, status: 1 })
    .sort({ nombre: 1 })
    .toArray();

  const subs = await db.collection("portal_push_subscriptions").aggregate([
    { $match: { resellerId: reseller } },
    { $group: { _id: "$clientSlug", n: { $sum: 1 }, desde: { $min: "$createdAt" } } },
  ]).toArray();
  const subMap = Object.fromEntries(subs.map((s) => [s._id, s]));

  const tocadoQ = { $or: [{ status_seguimiento: { $nin: [null, "", "en_seguimiento", "nuevo"] } }, { notas: { $exists: true, $ne: "" } }] };
  console.log(`Panel de ${reseller} | ultimos ${dias} dias | ${clientes.length} clientes no dados de baja\n`);
  console.log(pad("cliente", 24), pad("push", 14), pad("leads", 6), pad("tocados", 8), "ult.toque");
  let sinUso = [];
  for (const cl of clientes) {
    const base = { _collection_type: { $exists: false }, resellerId: reseller, clientSlug: cl.clientSlug };
    const [leads, tocados, ult] = await Promise.all([
      col.countDocuments({ ...base, createdAt: { $gte: desde } }),
      col.countDocuments({ ...base, createdAt: { $gte: desde }, ...tocadoQ }),
      col.find({ ...base, ...tocadoQ }).project({ updatedAt: 1 }).sort({ updatedAt: -1 }).limit(1).toArray(),
    ]);
    const s = subMap[cl.clientSlug];
    const push = s ? `${s.n} (${mx(s.desde)})` : "no";
    const ut = ult[0]?.updatedAt;
    console.log(pad(cl.nombre || cl.clientSlug, 24), pad(push, 14), pad(leads, 6), pad(tocados, 8), mx(ut));
    if (!s && tocados === 0 && leads > 0) sinUso.push(`${cl.nombre || cl.clientSlug} (${leads} leads)`);
  }
  console.log(`\nSin push y sin tocar ningun lead en ${dias} dias (${sinUso.length}):`);
  sinUso.forEach((x) => console.log("  - " + x));
  await c.close();
})().catch((e) => { console.error(e); process.exit(1); });
