/**
 * SOLO LECTURA. Por que un cliente dejo de recibir leads: linea de tiempo del panel vs Meta.
 *   node scripts/diag-leads-cliente.js <texto> [horas=48]     (parte del slug, nombre o page_id)
 * Muestra: estado de conexion, formularios activos, leads por hora en el panel, leads en Meta
 * que NO estan en el panel, y si la pagina sigue suscrita a leadgen. No imprime tokens.
 */
const crypto = require("crypto");
const { MongoClient } = require("mongodb");
const G = "https://graph.facebook.com/v21.0";
const q = encodeURIComponent;
function decrypt(packed) {
  const raw = process.env.FB_TOKEN_ENCRYPTION_KEY?.trim() || process.env.FB_APP_SECRET?.trim() || "";
  const key = crypto.createHash("sha256").update(raw).digest();
  const [iv, tag, data] = String(packed).split(":");
  const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "hex"));
  d.setAuthTag(Buffer.from(tag, "hex"));
  return Buffer.concat([d.update(Buffer.from(data, "hex")), d.final()]).toString("utf8");
}
async function gj(url) { const r = await fetch(url); return { ok: r.ok, j: await r.json().catch(() => ({})) }; }
const mx = (d) => new Date(d).toLocaleString("es-MX", { timeZone: "America/Mexico_City", hour12: false });

(async () => {
  const term = process.argv[2];
  const horas = Number(process.argv[3]) || 48;
  if (!term) throw new Error("Falta texto a buscar");
  const c = new MongoClient(process.env.MONGODB_URI);
  await c.connect();
  const col = c.db(process.env.MONGODB_DB || undefined).collection("leads");
  const rx = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  const cl = await col.findOne({ _collection_type: "reseller_client", $or: [{ clientSlug: rx }, { nombre: rx }, { "fb_connection.page_id": term }] });
  if (!cl) { console.log("Sin coincidencias"); await c.close(); return; }
  const fb = cl.fb_connection || {};
  console.log("Cliente:", cl.clientSlug, "|", cl.nombre, "| status:", cl.status);
  console.log("Conexion FB:", fb.status, "| pagina:", fb.page_name, fb.page_id, "| conectado:", fb.connected_at);
  const forms = cl.formularios || [];
  console.log("Formularios:");
  forms.forEach((f) => console.log(`  ${f.activo ? "ACTIVO " : "apagado"} ${f.formId} ${f.formName || ""} page_id=${f.page_id || "(principal)"}`));

  const since = new Date(Date.now() - horas * 3600 * 1000);
  const leads = await col.find({ clientSlug: cl.clientSlug, leadgen_id: { $exists: true }, createdAt: { $gte: since } }).project({ leadgen_id: 1, createdAt: 1, form_id: 1, es_prueba: 1, recuperado_manual: 1 }).sort({ createdAt: 1 }).toArray();
  console.log(`\nLeads en panel (ultimas ${horas}h): ${leads.length}`);
  const porHora = {};
  leads.forEach((l) => { const k = mx(l.createdAt).slice(0, 13); porHora[k] = (porHora[k] || 0) + 1; });
  Object.entries(porHora).forEach(([k, n]) => console.log("  ", k + "h", "->", n));
  if (leads.length) console.log("Primero:", mx(leads[0].createdAt), "| Ultimo:", mx(leads[leads.length - 1].createdAt));
  const inPanel = new Set(leads.map((l) => String(l.leadgen_id)));
  const manuales = leads.filter((l) => l.recuperado_manual).length;
  if (manuales) console.log("(de esos, recuperados manualmente:", manuales + ")");

  // Meta
  const tokens = [];
  if (fb.page_access_token) tokens.push({ page: fb.page_id, tok: decrypt(fb.page_access_token) });
  for (const e of cl.fb_extra_pages || []) if (e.page_access_token) tokens.push({ page: e.page_id, tok: decrypt(e.page_access_token) });
  console.log("\nMeta:");
  for (const t of tokens) {
    const s = await gj(`${G}/${t.page}/subscribed_apps?access_token=${q(t.tok)}`);
    if (!s.ok) { console.log(`  pagina ${t.page}: ERROR subscribed_apps ->`, JSON.stringify(s.j?.error || s.j).slice(0, 200)); continue; }
    const apps = (s.j.data || []).map((a) => `${a.name || a.id}[${(a.subscribed_fields || []).join(",")}]`);
    console.log(`  pagina ${t.page}: suscrita a`, apps.join(" ; ") || "NADA (webhook leadgen NO suscrito)");
  }
  for (const f of forms.filter((x) => x.activo)) {
    const cand = tokens.filter((t) => !f.page_id || String(f.page_id) === String(t.page)).concat(tokens);
    let done = false;
    for (const t of cand) {
      const r = await gj(`${G}/${f.formId}/leads?fields=id,created_time&limit=100&access_token=${q(t.tok)}`);
      if (!r.ok) { continue; }
      const rec = (r.j.data || []).filter((x) => new Date(x.created_time) >= since);
      const faltan = rec.filter((x) => !inPanel.has(String(x.id)));
      console.log(`  form ${f.formId}: ${rec.length} leads en Meta (ultimas ${horas}h), faltan en panel: ${faltan.length}`);
      faltan.slice(0, 15).forEach((x) => console.log("     falta", x.id, mx(x.created_time)));
      done = true; break;
    }
    if (!done) console.log(`  form ${f.formId}: no se pudo leer en Meta con ningun token (permiso/token)`);
  }
  await c.close();
})().catch((e) => { console.error(e.message || e); process.exit(1); });
