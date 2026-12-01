// POST   /api/admin/redes/video?pieza=<id>  (cuerpo: el vídeo, MP4 o MOV) → lo guarda para esa pieza de TikTok
// DELETE /api/admin/redes/video?pieza=<id> → quita el vídeo
// Si la pieza ya estaba aprobada, se (re)programa en Buffer con el vídeo nuevo.
import { json, fallo } from '../../../../servidor/comun.js';
import { guardarVideo, borrarVideo, MAX_VIDEO, TIPOS_VIDEO } from '../../../../servidor/videos.js';
import { programar, anular } from '../../../../servidor/buffer.js';

async function pieza(env, request) {
  const id = Number(new URL(request.url).searchParams.get('pieza'));
  return id ? env.DB.prepare('SELECT * FROM piezas WHERE id = ?').bind(id).first() : null;
}

export async function onRequestPost({ request, env }) {
  const p = await pieza(env, request);
  if (!p) return fallo('No existe esa pieza.', 404);
  if (p.red !== 'tiktok') return fallo('Solo las piezas de TikTok llevan vídeo.');
  const tipo = (request.headers.get('Content-Type') || '').split(';')[0];
  if (!TIPOS_VIDEO[tipo]) return fallo('Formato no admitido: sube un vídeo MP4 o MOV.', 415);
  if (Number(request.headers.get('Content-Length') || 0) > MAX_VIDEO) return fallo('El vídeo pesa demasiado (máximo 95 MB).', 413);
  const cuerpo = await request.arrayBuffer();
  if (!cuerpo.byteLength || cuerpo.byteLength > MAX_VIDEO) return fallo('El vídeo está vacío o pesa demasiado (máximo 95 MB).', 413);
  // Si estaba programada con el vídeo anterior, se anula y se vuelve a programar con el nuevo
  if (p.buffer_id) await anular(env, p);
  const ruta = await guardarVideo(env, p.id, cuerpo, tipo);
  await env.DB.prepare('UPDATE piezas SET actualizada = ? WHERE id = ?').bind(Date.now(), p.id).run();
  let buffer = null;
  const f = await env.DB.prepare('SELECT * FROM piezas WHERE id = ?').bind(p.id).first();
  if (f.estado === 'aprobada' && env.BUFFER_KEY) {
    try { buffer = await programar(env, f); } catch (e) { buffer = { ok: false, motivo: e.message }; }
  }
  return json({ ok: true, video: ruta, buffer }, 201);
}

export async function onRequestDelete({ request, env }) {
  const p = await pieza(env, request);
  if (!p) return fallo('No existe esa pieza.', 404);
  if (p.buffer_id) await anular(env, p);
  await borrarVideo(env, p.id);
  return json({ ok: true });
}
