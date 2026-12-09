/** Arranque del servidor: las tareas diarias de la tarjeta (solo en Node; ver lib/lealtad-diario.ts). */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { iniciarLealtadDiario } = await import('./lib/lealtad-diario');
    iniciarLealtadDiario();
  }
}
