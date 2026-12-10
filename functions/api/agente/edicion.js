// POST /api/agente/edicion → el agente redactor entrega aquí cada edición.
// Necesita la cabecera "Authorization: Bearer <AGENTE_KEY>".
//
// Cuerpo: {
//   tipo: 'manana' | 'ronda' | 'tarde' | 'noche' | 'especial',   (opcional, 'manana' por defecto)
//         'ronda' = la actualización de cada 45 minutos: sale al momento, sin email y sin tocar el orden a mano
//   noticias: [{ id, …campos de la noticia…, propuesta: true|false, importancia: 1-5,
//                destacado?: true, fijada?: true, sustituye?: "id" }],
//   momentos: { manana, tarde, noche },   (opcional; los que no vengan se quedan como estaban)
//   retirar:  ["id", …]                   (opcional: noticias que ya no deben estar en portada)
// }
// Las "propuesta: true" quedan programadas para la hora de la edición (7:00, 14:00 o 21:00 en Madrid);
// el resto, en borrador. Si nadie las revisa antes, a esa hora salen solas.
// "sustituye" es para las actualizaciones: la nueva sale como «Actualizada» y la vieja se retira a la vez.
import {
  json, fallo, leerJSON, igualesSeguro, limpiarNoticia, importarFoto, versionStmt, enviarEmail,
  diaMadrid, horaMadrid, isoMadrid, VISIBLE, MOMENTOS, EDICIONES, claveEdicion, mismaHistoria
} from '../../../servidor/comun.js';
import { avisarNoticias } from '../../../servidor/avisos.js';

// Cuántas webs distintas hay entre las fuentes (www.elpais.com y elpais.com cuentan como una)
function medioDistintos(fuentes) {
  const webs = new Set();
  for (const f of fuentes || []) {
    try { webs.add(new URL(f.url).hostname.toLowerCase().replace(/^(www|m|amp)\./, '')); } catch { /* enlace roto: no cuenta */ }
  }
  return webs.size;
}

export async function onRequestPost({ request, env, waitUntil }) {
  const clave = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!env.AGENTE_KEY || !clave || !(await igualesSeguro(clave, env.AGENTE_KEY))) return fallo('Clave del agente no válida.', 401);

  const c = await leerJSON(request);
  if (!Array.isArray(c?.noticias) || !c.noticias.length) return fallo('La edición no trae noticias.');
  if (c.noticias.length > 20) return fallo('Como mucho 20 noticias por edición.');
  const tipo = c.tipo || 'manana';
  if (!EDICIONES[tipo]) return fallo('El tipo de edición tiene que ser "manana", "ronda", "tarde", "noche" o "especial".');
  const ronda = !!EDICIONES[tipo].alMomento;
  if (ronda && c.noticias.length > 6) return fallo('Una ronda trae como mucho 6 noticias: solo lo nuevo o lo que ha cambiado.');

  const ahora = Date.now();
  const dia = diaMadrid(ahora);
  const edicion = claveEdicion(dia, tipo, ahora);
  // La ronda sale al momento. Las demás, a su hora; si el agente llega tarde, media hora después de entregarla
  const autoEn = ronda ? ahora : Math.max(horaMadrid(dia, EDICIONES[tipo].hora), ahora + 30 * 60 * 1000);

  // 1. Comprobar todo antes de guardar nada: si algo falla, no entra nada y el agente lo corrige
  const errores = [];
  const preparadas = [];
  const ids = new Set();
  for (const [i, n] of c.noticias.entries()) {
    const id = String(n?.id || '');
    const donde = id || `noticia ${i + 1}`;
    if (!/^[a-z0-9-]{3,70}$/.test(id)) { errores.push(`${donde}: el id solo puede tener minúsculas, números y guiones`); continue; }
    if (ids.has(id)) errores.push(`${id}: id repetido`);
    ids.add(id);
    const previa = await env.DB.prepare('SELECT edicion, revisada FROM noticias WHERE id = ?').bind(id).first();
    // Se puede reenviar la misma edición (por ejemplo, tras corregir un error) mientras nadie la haya tocado
    if (previa && !(previa.edicion === edicion && !previa.revisada)) errores.push(`${id}: ya existe una noticia con ese id; usa otro`);
    const { datos, errores: e } = limpiarNoticia(n);
    e.forEach((x) => errores.push(`${id}: ${x}`));
    // Nadie revisa lo que publica el agente: cada noticia, contrastada con al menos 2 medios distintos
    // (dos webs diferentes). Con una sola fuente no se publica.
    const medios = medioDistintos(datos.fuentes);
    if (n.propuesta && medios < 2) errores.push(`${id}: contrasta con al menos 2 medios distintos (ahora ${medios}). Si solo lo cuenta uno, no se publica.`);
    const imp = n.importancia === undefined ? 3 : Number(n.importancia);
    if (!(Number.isInteger(imp) && imp >= 1 && imp <= 5)) errores.push(`${id}: la importancia va de 1 a 5`);
    // En una ronda, una noticia que es la misma historia que otra ya publicada tiene que ir como
    // actualización («sustituye»): si no, el lector ve dos veces lo mismo, o la vieja sin la novedad
    if (ronda && !n.sustituye && datos.titular) {
      const { results: cerca } = await env.DB.prepare(
        `SELECT id, titular FROM noticias WHERE ${VISIBLE} AND categoria = ?2 AND publicar_en > ?3 AND id != ?4`
      ).bind(ahora, datos.categoria, ahora - 36 * 3600000, id).all();
      const igual = cerca.find((f) => mismaHistoria(f.titular, datos.titular));
      if (igual) errores.push(`${id}: parece la misma historia que «${igual.titular}» (${igual.id}). Si es una novedad, mándala con "sustituye": "${igual.id}"; si no hay nada nuevo, no la mandes`);
    }
    let sustituye = null;
    if (n.sustituye) {
      sustituye = String(n.sustituye);
      const vieja = await env.DB.prepare(`SELECT id FROM noticias WHERE id = ?2 AND ${VISIBLE}`).bind(ahora, sustituye).first();
      if (!vieja) errores.push(`${id}: «sustituye» apunta a ${sustituye}, que no está en la web`);
      if (!n.propuesta) errores.push(`${id}: una actualización tiene que ir con "propuesta": true`);
    }
    delete datos.actualizada;
    preparadas.push({ id, datos, propuesta: !!n.propuesta, destacado: !!n.destacado, fijada: !!n.fijada,
      importancia: imp, sustituye, existe: !!previa });
  }
  if (!preparadas.some((p) => p.propuesta)) errores.push('Marca con "propuesta": true las que recomiendas publicar.');
  if (preparadas.filter((p) => p.destacado).length > 1) errores.push('Solo puede haber una destacada.');
  let momentos = null;
  if (c.momentos) {
    momentos = {};
    for (const k of MOMENTOS) {
      const m = c.momentos[k];
      if (m === undefined) continue;
      if (!m?.titulo || !Array.isArray(m.puntos)) { errores.push(`momentos.${k}: falta título o puntos`); continue; }
      momentos[k] = { titulo: String(m.titulo).slice(0, 60), puntos: m.puntos.slice(0, 4).map((p) => ({ texto: String(p?.texto || '').slice(0, 140), id: String(p?.id || '') })) };
    }
  }
  if (errores.length) return json({ error: 'La edición tiene errores', errores }, 400);

  // 2. Fotos de Wikimedia Commons: se copian a nuestro almacén (si falla, se enlaza la original)
  for (const p of preparadas) {
    if (p.datos.imagen && /^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(p.datos.imagen.src)) {
      const src = await importarFoto(env, p.datos.imagen.src, p.id);
      if (src) p.datos.imagen.src = src;
    }
  }

  // 3. Guardar
  // Una edición nueva devuelve la portada al orden automático (las rondas no: llegan cada 45 minutos
  // y borrarían el orden que hayas puesto a mano en el panel)
  const stmts = ronda ? [] : [env.DB.prepare('UPDATE noticias SET orden = NULL WHERE orden IS NOT NULL')];
  const retirar = new Set((Array.isArray(c.retirar) ? c.retirar : []).slice(0, 40).map(String));
  for (const p of preparadas) {
    if (p.propuesta) p.datos.fecha = isoMadrid(autoEn);
    else delete p.datos.fecha;
    if (p.sustituye) { p.datos.actualizada = isoMadrid(autoEn); p.datos.sustituye = p.sustituye; retirar.add(p.sustituye); }
    if (p.existe) stmts.push(env.DB.prepare('DELETE FROM noticias WHERE id = ?').bind(p.id));
    stmts.push(env.DB.prepare(
      `INSERT INTO noticias (id, estado, publicar_en, revisada, propuesta, destacado, fijada, importancia, categoria, titular, datos, edicion, autor, creada, actualizada)
       VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, 'agente', ?, ?)`
    ).bind(p.id, p.propuesta ? 'publicada' : 'borrador', p.propuesta ? autoEn : null, p.propuesta ? 1 : 0,
      p.destacado ? 1 : 0, p.fijada ? 1 : 0, p.importancia, p.datos.categoria, p.datos.titular, JSON.stringify(p.datos), edicion, ahora, ahora),
    versionStmt(env, p.id, 'agente', p.sustituye ? `actualiza a ${p.sustituye}` : p.propuesta ? 'propuesta por el agente' : 'borrador del agente'));
  }
  const hora = isoMadrid(autoEn).slice(11, 16);
  for (const id of retirar) {
    stmts.push(env.DB.prepare(`UPDATE noticias SET retirar_en = ?2, actualizada = ?1 WHERE id = ?3 AND ${VISIBLE} AND fijada = 0`)
      .bind(ahora, autoEn, id), versionStmt(env, id, 'agente', `el agente propone retirarla a las ${hora}`));
  }
  if (momentos && Object.keys(momentos).length) {
    // Los momentos que no manda (por ejemplo, la mañana en la edición de la tarde) se quedan como estaban
    const previos = await env.DB.prepare('SELECT datos FROM momentos WHERE desde <= ? ORDER BY desde DESC LIMIT 1').bind(autoEn).first();
    const juntos = { ...(previos ? JSON.parse(previos.datos) : {}), ...momentos };
    stmts.push(env.DB.prepare(
      `INSERT INTO momentos (desde, datos, autor, actualizado) VALUES (?, ?, 'agente', ?)
       ON CONFLICT (desde) DO UPDATE SET datos = excluded.datos, actualizado = excluded.actualizado`
    ).bind(autoEn, JSON.stringify(juntos), ahora));
  }
  await env.DB.batch(stmts);
  // Una ronda ya está publicada: lo importante (4–5) avisa a los lectores al momento
  if (ronda) {
    const avisos = avisarNoticias(env, preparadas.filter((p) => p.propuesta).map((p) => ({
      id: p.id, importancia: p.importancia, titular: p.datos.titular, categoria: p.datos.categoria, sustituye: p.sustituye
    }))).catch(() => null);
    if (waitUntil) waitUntil(avisos); else await avisos;
  }

  // 4. Sin email: pulso funciona solo (desde el 6 de diciembre de 2026). La edición se ve en el panel;
  // si un agente necesita que Nacho decida algo, usa /api/agente/aviso.
  const propuestas = preparadas.filter((p) => p.propuesta);
  return json({ ok: true, dia, tipo, edicion, publicaA: isoMadrid(autoEn), noticias: preparadas.length, propuestas: propuestas.length, email: false });
}
