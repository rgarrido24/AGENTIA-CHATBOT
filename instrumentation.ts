/**
 * Tareas diarias dentro del servidor de Render (producción no corre en Vercel, así que sus crons no llegan aquí).
 * Una vez al día, desde las 15:00 UTC (9 am CDMX): vencimientos de la tarjeta y acompañamiento de negocios.
 * Un candado en Mongo por día evita que corra dos veces (varias instancias o reinicios).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (!process.env.RENDER || process.env.LEALTAD_DIARIO === 'off') return;

  const correr = async () => {
    try {
      const ahora = new Date();
      if (ahora.getUTCHours() < 15) return;
      const { getMongoDb } = await import('@/lib/mongodb');
      const db = await getMongoDb();
      const id = `lealtad-diario-${ahora.toISOString().slice(0, 10)}`;
      try {
        await db.collection('cron_locks').insertOne({ _id: id as never, at: ahora });
      } catch {
        return; // ya corrió hoy
      }
      const { procesarVencimientos } = await import('@/lib/lealtad-renovaciones');
      const { acompanarNegocios } = await import('@/lib/lealtad-acompana');
      const v = await procesarVencimientos();
      const a = await acompanarNegocios();
      await db.collection('cron_locks').updateOne({ _id: id as never }, { $set: { vencimientos: v, acompana: a, fin: new Date() } });
      console.warn('[lealtad-diario]', JSON.stringify({ v, a }));
    } catch (e) {
      console.error('[lealtad-diario] falló', e);
    }
  };

  setTimeout(() => void correr(), 60 * 1000);
  setInterval(() => void correr(), 30 * 60 * 1000);
}
