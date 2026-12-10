// GET /api/noticias → lo que ve el lector, con el mismo formato que tenía data/noticias.json.
// Las programadas aparecen solas al llegar su hora: no hace falta que nada "las publique".
import { json, VISIBLE, PORTADA_HORAS, isoMadrid, montarPortada, leerUltimaHora, leerRecuento, diaMadrid } from '../../../servidor/comun.js';
import { asegurarArticulos, fichaArticulo } from '../../../servidor/articulos.js';
import { rondaVigente } from '../../../servidor/tendencias.js';

export async function onRequestGet({ env }) {
  const ahora = Date.now();
  const desde = ahora - PORTADA_HORAS * 60 * 60 * 1000;

  let { results: filas } = await env.DB.prepare(
    `SELECT * FROM noticias WHERE ${VISIBLE} AND (publicar_en >= ?2 OR fijada = 1) ORDER BY publicar_en DESC LIMIT 60`
  ).bind(ahora, desde).all();
  // Si un día falla todo, la portada no se queda vacía: enseña las últimas publicadas
  if (filas.length < 6) {
    ({ results: filas } = await env.DB.prepare(
      `SELECT * FROM noticias WHERE ${VISIBLE} ORDER BY publicar_en DESC LIMIT 12`
    ).bind(ahora).all());
  }

  // Última hora activa: si enlaza una noticia que no está en la lista (más de 48 h), se añade
  const ultimaHora = await leerUltimaHora(env, ahora);
  if (ultimaHora?.id && !filas.some((f) => f.id === ultimaHora.id)) {
    const extra = await env.DB.prepare(`SELECT * FROM noticias WHERE ${VISIBLE} AND id = ?2`).bind(ahora, ultimaHora.id).first();
    if (extra) filas.push(extra);
  }
  // Orden: última hora, después tu orden a mano o la destacada, y el automático (ver montarPortada)
  const { lista, destacada, aMano } = montarPortada(filas, ahora, ultimaHora);
  const noticias = lista.map((f, i) => {
    const d = JSON.parse(f.datos);
    // importancia y sustituye: el «algoritmo pulso» del navegador ordena con ellas (ver js/app.js)
    return { ...d, id: f.id, categoria: f.categoria, destacado: f.id === destacada, orden: i + 1, importancia: f.importancia || 3,
      fecha: d.fecha || isoMadrid(f.publicar_en) };
  });
  const ids = new Set(noticias.map((n) => n.id));
  // Cuántos comentarios tiene cada una (para el botón «Comentar»)
  if (noticias.length) {
    const { results: cuentas } = await env.DB.prepare(
      `SELECT noticia, count(*) AS n FROM comentarios WHERE estado = 'visible' AND noticia IN (${noticias.map(() => '?').join(',')}) GROUP BY noticia`
    ).bind(...noticias.map((n) => n.id)).all();
    const porId = Object.fromEntries(cuentas.map((c) => [c.noticia, c.n]));
    for (const n of noticias) n.comentarios = porId[n.id] || 0;
  }

  const mom = await env.DB.prepare('SELECT * FROM momentos WHERE desde <= ? ORDER BY desde DESC LIMIT 1').bind(ahora).first();
  let momentos = null;
  if (mom) {
    momentos = JSON.parse(mom.datos);
    for (const m of Object.values(momentos)) m.puntos = (m.puntos || []).filter((p) => ids.has(p.id));
  }
  const anuncio = await env.DB.prepare("SELECT valor FROM ajustes WHERE clave = 'anuncio'").first();
  // Cuenta atrás de la cabecera (se edita en el panel, en Portada): se deja de enviar pasado «hasta»
  const ajCita = await env.DB.prepare("SELECT valor FROM ajustes WHERE clave = 'cita'").first();
  let cita = ajCita?.valor ? JSON.parse(ajCita.valor) : null;
  if (cita && diaMadrid(ahora) > (cita.hasta || cita.fecha)) cita = null;
  // Banners activos (el panel, en Publicidad)
  const ajBanners = await env.DB.prepare("SELECT valor FROM ajustes WHERE clave = 'banners'").first();
  const banners = (ajBanners?.valor ? JSON.parse(ajBanners.valor) : []).filter((b) => b.activo);
  // Límite de lectura sin cuenta: { gratis: 5, dias: 7, desde: "2026-11-30T00:00:00+01:00" }
  // (sin ajuste, con gratis 0 o antes de "desde" → sin límite)
  const ajusteLectura = await env.DB.prepare("SELECT valor FROM ajustes WHERE clave = 'lectura'").first();
  let lectura = ajusteLectura?.valor ? JSON.parse(ajusteLectura.valor) : null;
  if (lectura?.desde && Date.parse(lectura.desde) > ahora) lectura = null;

  // "Actualizado": lo último que ha cambiado de lo que se ve
  // Recuento en directo (noche electoral): va en la misma respuesta, así no hace falta otra petición
  const recuento = await leerRecuento(env);
  // «A fondo»: los 3 últimos artículos (de la última semana) para la tarjeta de la portada
  let articulos = [];
  try {
    await asegurarArticulos(env);
    ({ results: articulos } = await env.DB.prepare('SELECT * FROM articulos WHERE retirado IS NULL AND publicado >= ? ORDER BY publicado DESC LIMIT 3')
      .bind(ahora - 7 * 24 * 3600000).all());
  } catch (e) { articulos = []; }
  // «Lo que se habla»: la última ronda de tendencias (si tiene menos de 8 horas)
  let tendencias = null;
  try { tendencias = await rondaVigente(env, ahora); } catch (e) { tendencias = null; }
  const ultima = Math.max(0, mom?.desde || 0, mom?.actualizado || 0, ultimaHora?.desde || 0,
    ...filas.map((f) => Math.max(f.publicar_en, Math.min(f.actualizada, ahora))));

  return json({
    actualizado: isoMadrid(ultima || ahora),
    aMano,
    anuncio: anuncio?.valor ? JSON.parse(anuncio.valor) : null,
    cita,
    banners,
    lectura: lectura ? { gratis: lectura.gratis, dias: lectura.dias } : null,
    momentos,
    recuento,
    ultimaHora: ultimaHora ? { texto: ultimaHora.texto, detalle: ultimaHora.detalle, id: ultimaHora.id,
      desde: isoMadrid(ultimaHora.desde), hasta: isoMadrid(ultimaHora.hasta) } : null,
    noticias,
    articulos: articulos.map(fichaArticulo),
    tendencias: tendencias ? { hora: isoMadrid(tendencias.hora), lista: tendencias.lista } : null
  }, 200, { 'Cache-Control': 'no-cache' });
}
