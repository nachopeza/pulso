// POST /api/agente/ultimahora → el agente pone (o quita) la «Última hora» de la portada.
// Necesita la cabecera "Authorization: Bearer <AGENTE_KEY>".
// Cuerpo: { texto, detalle: ["línea", …] (hasta 5), id?: "noticia-enlazada", horas?: 1-48 (3 por defecto) }
//         o { quitar: true }
// Sale al momento (no espera a ninguna edición): es para resultados y noticias que no pueden esperar.
// Si se vuelve a enviar, sustituye a la anterior (así se van actualizando los resultados).
import { json, fallo, leerJSON, igualesSeguro, guardarUltimaHora, enviarEmail } from '../../../servidor/comun.js';
import { avisarUltimaHora } from '../../../servidor/avisos.js';

export async function onRequestPost({ request, env, waitUntil }) {
  const clave = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!env.AGENTE_KEY || !clave || !(await igualesSeguro(clave, env.AGENTE_KEY))) return fallo('Clave del agente no válida.', 401);
  const c = await leerJSON(request);
  if (!c) return fallo('Falta el cuerpo (JSON).');
  if (c.id) {
    const existe = await env.DB.prepare("SELECT id FROM noticias WHERE id = ? AND estado = 'publicada'").bind(String(c.id)).first();
    if (!existe) return fallo(`No hay ninguna noticia publicada con id «${c.id}». Publícala antes o quita "id".`);
  }
  const previa = await env.DB.prepare("SELECT valor FROM ajustes WHERE clave = 'ultimahora'").first();
  const textoPrevio = previa ? (JSON.parse(previa.valor || 'null') || {}).texto : null;
  let guardada;
  try { guardada = await guardarUltimaHora(env, c.quitar ? null : c, 'agente'); }
  catch (e) { return fallo(e.message); }
  // Una Última hora nueva avisa a los lectores que tienen los avisos activados
  if (guardada.nueva) {
    const p = avisarUltimaHora(env, guardada.valor).catch(() => null);
    if (waitUntil) waitUntil(p); else await p;
  }
  // Una Última hora NUEVA (no una actualización de la misma) avisa por email al equipo:
  // con las rondas cada 45 minutos, es lo único que llega por correo además de la edición de la mañana.
  let email = false;
  if (!c.quitar && c.texto && c.texto !== textoPrevio) {
    const { results: equipo } = await env.DB.prepare("SELECT email FROM usuarios WHERE activo = 1 AND rol IN ('admin', 'editor')").all();
    if (equipo.length) {
      email = await enviarEmail(env, {
        para: equipo.map((u) => u.email),
        asunto: `Última hora publicada: ${String(c.texto).slice(0, 90)}`,
        boton: { texto: 'Revisar en el panel', url: `${env.SITIO}/admin/#/portada` },
        texto: [
          'El agente ha puesto una Última hora en la portada. Ya se ve en la web.',
          String(c.texto),
          ...(Array.isArray(c.detalle) ? c.detalle.slice(0, 5).map((x) => `  · ${x}`) : []),
          'Si no debe estar, quítala desde el panel (Portada → Última hora).',
          'pulso'
        ].join('\n\n')
      }).catch(() => false);
    }
  }
  return json({ ok: true, email });
}
