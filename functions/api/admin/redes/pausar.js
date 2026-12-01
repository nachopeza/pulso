// POST /api/admin/redes/pausar { dia, tanda } → «Parar»: esa tanda ya no se aprueba sola.
// Sus piezas siguen «por revisar» hasta que las apruebes (una a una o con «Aceptar»).
import { json, fallo, leerJSON, diaMadrid, puede } from '../../../../servidor/comun.js';

export async function onRequestPost({ request, env, data }) {
  if (!puede.publicar(data.usuario)) return fallo('Solo un editor puede parar la escaleta.', 403);
  const c = (await leerJSON(request)) || {};
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(c.dia || '') ? c.dia : diaMadrid(Date.now());
  if (typeof c.tanda !== 'string' || !c.tanda) return fallo('Falta la tanda.');
  const r = await env.DB.prepare(
    "UPDATE piezas SET auto_en = NULL WHERE dia = ? AND tanda = ? AND estado = 'revisar' AND auto_en IS NOT NULL"
  ).bind(dia, c.tanda).run();
  return json({ ok: true, paradas: r.meta?.changes || 0 });
}
