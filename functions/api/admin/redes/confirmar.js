// POST /api/admin/redes/confirmar { dia, tanda? } → aprueba de una vez las piezas «Por revisar» de ese día
// (o solo las de esa tanda: «Aceptar» en el bloque de la mañana, la tarde o la noche).
// Las que tienen «Cambiar» o «Descartada» no se tocan. Bluesky y X se programan en Buffer, cada pieza a su hora;
// si alguna ya tenía que haber salido (dentro del margen de 2 horas), sale en este momento.
import { json, fallo, leerJSON, diaMadrid, puede } from '../../../../servidor/comun.js';
import { redesAlDia, redesAutomaticas } from '../../../../servidor/buffer.js';

export async function onRequestPost({ request, env, data }) {
  if (!puede.publicar(data.usuario)) return fallo('Solo un editor puede confirmar la escaleta.', 403);
  const c = (await leerJSON(request)) || {};
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(c.dia || '') ? c.dia : diaMadrid(Date.now());
  const tanda = typeof c.tanda === 'string' ? c.tanda : null;
  const r = await env.DB.prepare(
    `UPDATE piezas SET estado = 'aprobada', auto_en = NULL, actualizada = ? WHERE dia = ? AND estado = 'revisar'${tanda ? ' AND tanda = ?' : ''}`
  ).bind(Date.now(), dia, ...(tanda ? [tanda] : [])).run();
  // Se programan ya en Buffer (y lo que ya toca sale ahora)
  const al = await redesAlDia(env).catch((e) => ({ buffer: { error: e.message } }));
  const { todas } = await redesAutomaticas(env);
  return json({
    ok: true, dia, aprobadas: r.meta?.changes || 0, automaticas: todas,
    programadas: al.buffer?.programadas || 0,
    fallidas: (al.buffer?.fallidas || []).length,
    error: al.buffer?.error || null
  });
}
