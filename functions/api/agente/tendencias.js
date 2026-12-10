// POST /api/agente/tendencias → el agente publica aquí «Lo que se habla» (las tendencias de redes,
// explicadas y comprobadas). Sale al momento y sustituye a la ronda anterior.
// Cabecera "Authorization: Bearer <AGENTE_KEY>". Cuerpo: { tendencias: [...] } (ver servidor/tendencias.js).
import { json, fallo, leerJSON, igualesSeguro } from '../../../servidor/comun.js';
import { asegurarTendencias, limpiarRonda } from '../../../servidor/tendencias.js';

export async function onRequestPost({ request, env }) {
  const clave = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!env.AGENTE_KEY || !clave || !(await igualesSeguro(clave, env.AGENTE_KEY))) return fallo('Clave del agente no válida.', 401);
  const { datos, errores } = limpiarRonda(await leerJSON(request));
  if (errores.length) return json({ error: 'Las tendencias tienen errores', errores }, 400);

  // Enlace a la noticia de pulso solo si existe y está publicada; si no, se quita (no es un error)
  for (const t of datos) {
    if (t.noticia && !(await env.DB.prepare("SELECT 1 FROM noticias WHERE id = ? AND estado = 'publicada'").bind(t.noticia).first())) t.noticia = null;
  }
  await asegurarTendencias(env);
  const ahora = Date.now();
  await env.DB.prepare('INSERT INTO tendencias (hora, datos) VALUES (?, ?)').bind(ahora, JSON.stringify(datos)).run();
  await env.DB.prepare('DELETE FROM tendencias WHERE hora < ?').bind(ahora - 14 * 864e5).run();
  const sitio = env.SITIO || 'https://pulso.com.es';
  return json({ ok: true, publicadas: datos.length, url: `${sitio}/tendencias` });
}
