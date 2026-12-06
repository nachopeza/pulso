// POST /api/agente/articulo → el agente publica aquí un artículo «A fondo». Sale al momento.
// Cabecera "Authorization: Bearer <AGENTE_KEY>".
// Cuerpo: { id, titulo, entradilla, tema, claves: [...], cuerpo: [bloques], fuentes: [{medio,url}], imagen? }
// (los bloques del cuerpo están explicados en servidor/articulos.js). Reenviar el mismo id lo corrige.
import { json, fallo, leerJSON, igualesSeguro, importarFoto } from '../../../servidor/comun.js';
import { asegurarArticulos, limpiarArticulo, minutosLectura } from '../../../servidor/articulos.js';

export async function onRequestPost({ request, env }) {
  const clave = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!env.AGENTE_KEY || !clave || !(await igualesSeguro(clave, env.AGENTE_KEY))) return fallo('Clave del agente no válida.', 401);
  const c = await leerJSON(request);
  const id = String(c?.id || '');
  if (!/^[a-z0-9-]{3,70}$/.test(id)) return fallo('El id solo puede tener minúsculas, números y guiones (3 a 70).');
  const { datos, errores } = limpiarArticulo(c);
  if (errores.length) return json({ error: 'El artículo tiene errores', errores }, 400);

  await asegurarArticulos(env);
  const previo = await env.DB.prepare('SELECT publicado, retirado FROM articulos WHERE id = ?').bind(id).first();
  if (previo?.retirado) return fallo('Ese artículo se retiró desde el panel: no se vuelve a publicar. Usa otro id.', 409);
  // Si ya existe una noticia con ese id, mejor otro (las direcciones de la web no deben chocar)
  if (await env.DB.prepare('SELECT 1 FROM noticias WHERE id = ?').bind(id).first()) return fallo('Ya hay una noticia con ese id: usa otro.');

  if (datos.imagen && /^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(datos.imagen.src)) {
    const src = await importarFoto(env, datos.imagen.src, id);
    if (src) datos.imagen.src = src;
  }
  const ahora = Date.now();
  await env.DB.prepare(
    `INSERT INTO articulos (id, titulo, tema, datos, publicado, actualizado) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET titulo = excluded.titulo, tema = excluded.tema, datos = excluded.datos, actualizado = excluded.actualizado`
  ).bind(id, datos.titulo, datos.tema, JSON.stringify(datos), previo?.publicado || ahora, ahora).run();
  const sitio = env.SITIO || 'https://pulso.com.es';
  return json({ ok: true, id, nuevo: !previo, url: `${sitio}/a-fondo/${id}`, minutos: minutosLectura(datos) });
}
