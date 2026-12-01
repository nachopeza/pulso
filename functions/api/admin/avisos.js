// Avisos push en el panel.
// GET  /api/admin/avisos            → cuántos lectores los tienen activados (por nivel) y los últimos 30 avisos
// POST /api/admin/avisos { noticia } → «Enviar aviso»: avisa a mano de una noticia publicada (solo editores).
//                                      Una vez por noticia (si ya salió sola, tampoco); no respeta el tope ni el silencio.
import { json, fallo, leerJSON, puede, PUBLICADA } from '../../../servidor/comun.js';
import { avisar, NIVELES } from '../../../servidor/avisos.js';

export async function onRequestGet({ env }) {
  const { results: n } = await env.DB.prepare('SELECT nivel, count(*) AS n FROM avisos_suscripciones GROUP BY nivel').all();
  const suscripciones = Object.fromEntries(NIVELES.map((k) => [k, n.find((f) => f.nivel === k)?.n || 0]));
  const { results: avisos } = await env.DB.prepare(
    'SELECT clave, tipo, titulo, url, creado, enviados, fallidos, pendientes, autor FROM avisos_enviados ORDER BY creado DESC LIMIT 30'
  ).all();
  return json({ suscripciones, avisos });
}

export async function onRequestPost({ request, env, data }) {
  if (!puede.publicar(data.usuario)) return fallo('Solo un editor puede enviar avisos.', 403);
  const c = await leerJSON(request);
  const id = String(c?.noticia || '');
  const n = await env.DB.prepare(`SELECT id, titular, datos FROM noticias WHERE id = ?2 AND ${PUBLICADA}`).bind(Date.now(), id).first();
  if (!n) return fallo('Esa noticia no está publicada.', 404);
  // Si ya salió sola (importancia 4–5), no se repite
  if (await env.DB.prepare('SELECT 1 FROM avisos_enviados WHERE clave = ?').bind(`noticia:${n.id}`).first()) {
    return json({ ok: false, motivo: 'ya avisado', enviados: 0, fallidos: 0, pendientes: 0 });
  }
  const d = JSON.parse(n.datos || '{}');
  const r = await avisar(env, {
    clave: `manual:${n.id}`, tipo: 'manual', titulo: n.titular.slice(0, 120),
    cuerpo: String(d.entradilla || '').slice(0, 140), url: `/noticia/${n.id}`, autor: data.usuario.email
  });
  return json(r);
}
