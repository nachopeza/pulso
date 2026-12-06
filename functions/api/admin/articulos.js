// GET  /api/admin/articulos → todos los artículos «A fondo» (también los retirados), para el panel
// POST /api/admin/articulos { id, retirar: true|false } → lo quita de la web o lo vuelve a poner
import { json, fallo, leerJSON, puede } from '../../../servidor/comun.js';
import { asegurarArticulos, fichaArticulo } from '../../../servidor/articulos.js';

export async function onRequestGet({ env }) {
  await asegurarArticulos(env);
  const { results } = await env.DB.prepare('SELECT * FROM articulos ORDER BY publicado DESC LIMIT 200').all();
  return json({ articulos: results.map((f) => ({ ...fichaArticulo(f), retirado: !!f.retirado })) });
}

export async function onRequestPost({ request, env, data }) {
  if (!puede.publicar(data.usuario)) return fallo('Solo un editor puede retirar artículos.', 403);
  const c = await leerJSON(request);
  await asegurarArticulos(env);
  const r = await env.DB.prepare('UPDATE articulos SET retirado = ?, actualizado = ? WHERE id = ?')
    .bind(c?.retirar ? Date.now() : null, Date.now(), String(c?.id || '')).run();
  if (!r.meta?.changes) return fallo('Ese artículo no existe.', 404);
  return json({ ok: true });
}
