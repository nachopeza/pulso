// GET /api/articulos → los últimos artículos «A fondo» (sin el cuerpo), para la portada y la lista.
import { json } from '../../../servidor/comun.js';
import { asegurarArticulos, fichaArticulo } from '../../../servidor/articulos.js';

export async function onRequestGet({ request, env }) {
  const n = Math.min(Math.max(Number(new URL(request.url).searchParams.get('n')) || 6, 1), 30);
  await asegurarArticulos(env);
  const { results } = await env.DB.prepare('SELECT * FROM articulos WHERE retirado IS NULL ORDER BY publicado DESC LIMIT ?').bind(n).all();
  return json({ articulos: results.map(fichaArticulo) }, 200, { 'Cache-Control': 'public, max-age=120' });
}
