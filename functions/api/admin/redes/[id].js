// PUT /api/admin/redes/<id> { texto?, hora?, estado?, nota?, enlace? } → corregir o decidir una pieza
// Cambiar el estado (aprobar, descartar, marcar como publicada) es cosa de un editor.
// Bluesky y X van por Buffer: al aprobar se programa; al editar una programada se programa de nuevo;
// al sacarla de «aprobada» (o borrarla) se anula en Buffer.
import { json, fallo, leerJSON, puede, limpiarPieza, ESTADOS_PIEZA } from '../../../../servidor/comun.js';
import { programar, anular, REDES_BUFFER } from '../../../../servidor/buffer.js';

export async function onRequestPut({ request, env, params, data }) {
  const u = data.usuario;
  const f = await env.DB.prepare('SELECT * FROM piezas WHERE id = ?').bind(Number(params.id)).first();
  if (!f) return fallo('No existe esa pieza.', 404);
  const c = (await leerJSON(request)) || {};
  const sets = [];

  if ('texto' in c || 'hora' in c) {
    const { pieza, errores } = limpiarPieza({ ...f, texto: c.texto ?? f.texto, hora: c.hora ?? f.hora });
    if (errores.length) return json({ error: errores[0], errores }, 400);
    sets.push(['texto', pieza.texto], ['hora', pieza.hora]);
  }
  if ('nota' in c) sets.push(['nota', String(c.nota || '').trim().slice(0, 600)]);
  if ('estado' in c) {
    if (!ESTADOS_PIEZA.includes(c.estado)) return fallo('Estado desconocido.');
    if (!puede.publicar(u)) return fallo('Solo un editor puede aprobar o descartar piezas.', 403);
    sets.push(['estado', c.estado]);
  }
  if ('enlace' in c) {
    const e = String(c.enlace || '').trim();
    if (e && !/^https:\/\/\S+$/i.test(e)) return fallo('El enlace tiene que empezar por https://');
    sets.push(['enlace', e.slice(0, 500)]);
  }
  if (!sets.length) return fallo('No hay nada que guardar.');
  // Quien la toca la está revisando: ya no se aprueba sola
  sets.push(['actualizada', Date.now()], ['auto_en', null]);
  const cambiaTexto = sets.some(([k, v]) => (k === 'texto' || k === 'hora') && v !== f[k]);
  const sale = 'estado' in c && f.estado === 'aprobada' && c.estado !== 'aprobada';
  // Si estaba programada en Buffer y cambia el texto o la hora, o deja de estar aprobada, se anula allí
  if (REDES_BUFFER.includes(f.red) && f.buffer_id && (cambiaTexto || sale || c.estado === 'aprobada')) {
    await anular(env, f);
  } else if (f.buffer_id && 'estado' in c && c.estado !== f.estado) {
    await env.DB.prepare("UPDATE piezas SET buffer_id = '' WHERE id = ?").bind(f.id).run();
  }
  await env.DB.prepare(`UPDATE piezas SET ${sets.map(([k]) => `${k} = ?`).join(', ')} WHERE id = ?`)
    .bind(...sets.map(([, v]) => v), f.id).run();
  let p = await env.DB.prepare('SELECT * FROM piezas WHERE id = ?').bind(f.id).first();
  // Aprobada (o corregida estando aprobada) → a Buffer
  let buffer = null;
  if (p.estado === 'aprobada' && REDES_BUFFER.includes(p.red) && !p.buffer_id && env.BUFFER_KEY) {
    try { buffer = await programar(env, p); } catch (e) { buffer = { ok: false, motivo: e.message }; }
    p = await env.DB.prepare('SELECT * FROM piezas WHERE id = ?').bind(f.id).first();
  }
  return json({ ok: true, pieza: p, buffer });
}

export async function onRequestDelete({ env, params, data }) {
  if (!puede.publicar(data.usuario)) return fallo('Solo un editor puede borrar piezas.', 403);
  const f = await env.DB.prepare('SELECT * FROM piezas WHERE id = ?').bind(Number(params.id)).first();
  if (f?.buffer_id) await anular(env, f);
  await env.DB.prepare('DELETE FROM piezas WHERE id = ?').bind(Number(params.id)).run();
  return json({ ok: true });
}
