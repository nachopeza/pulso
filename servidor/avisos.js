// Avisos push a los lectores: quién está suscrito, qué se avisa y con qué límites.
// El cifrado y la firma están en push.js; aquí, las reglas (docs/superpowers/specs/2026-12-01-avisos-push-design.md):
// - Niveles: «importante» (por defecto: lo importante, la última hora y el resumen de la mañana)
//   y «ultimahora» (solo última hora).
// - Como mucho TOPE_DIA avisos «importante» al día (de Madrid). La última hora y el resumen no cuentan.
// - Silencio de 23:30 a 7:00 para todo salvo la última hora. Lo que cae en silencio no se manda luego.
// - Cada aviso tiene una clave («noticia:<id>», «ultimahora:<desde>», «manana:<dia>»…) y nunca se repite.
// - Una vuelta manda como mucho POR_VUELTA avisos (límite de peticiones de Cloudflare); el resto
//   queda «pendiente» y lo termina el reloj con terminarPendientes().
import { enviarPush } from './push.js';
import { diaMadrid, isoMadrid, VISIBLE } from './comun.js';

export const NIVELES = ['importante', 'ultimahora'];
export const TOPE_DIA = 6;
const POR_VUELTA = 900;
const LOTE = 50;
// Servicios push de verdad (Apple, Google, Microsoft, Mozilla): no se guarda ninguna otra dirección
const SERVICIOS = [/(^|\.)push\.apple\.com$/, /^fcm\.googleapis\.com$/, /(^|\.)notify\.windows\.com$/, /^updates\.push\.services\.mozilla\.com$/];
// Cuánto tiempo guarda el servicio un aviso si el móvil está apagado, y su prioridad
const ENTREGA = {
  ultimahora: { ttl: 3 * 3600, urgencia: 'high' },
  importante: { ttl: 6 * 3600, urgencia: 'normal' },
  manana: { ttl: 4 * 3600, urgencia: 'normal' },
  manual: { ttl: 6 * 3600, urgencia: 'normal' }
};

const b64uValido = (s, min, max) => typeof s === 'string' && s.length >= min && s.length <= max && /^[A-Za-z0-9_-]+$/.test(s);

// Guarda (o actualiza) una suscripción. Lanza un error con el motivo si no vale.
export async function suscribir(env, s, nivel) {
  let url;
  try { url = new URL(String(s?.endpoint || '')); } catch (e) { throw new Error('La suscripción no es válida.'); }
  if (url.protocol !== 'https:' || !SERVICIOS.some((re) => re.test(url.hostname)) || url.href.length > 1000) {
    throw new Error('La suscripción no es de un servicio de avisos conocido.');
  }
  const { p256dh, auth } = s.keys || {};
  if (!b64uValido(p256dh, 80, 100) || !b64uValido(auth, 16, 32)) throw new Error('Faltan las claves de la suscripción.');
  const n = NIVELES.includes(nivel) ? nivel : 'importante';
  const ahora = Date.now();
  await env.DB.prepare(
    `INSERT INTO avisos_suscripciones (endpoint, p256dh, auth, nivel, creada, actualizada) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, nivel = excluded.nivel,
       actualizada = excluded.actualizada, fallos = 0`
  ).bind(url.href, p256dh, auth, n, ahora, ahora).run();
  return { ok: true, nivel: n };
}

export async function darDeBaja(env, endpoint) {
  await env.DB.prepare('DELETE FROM avisos_suscripciones WHERE endpoint = ?').bind(String(endpoint || '')).run();
}

// ¿Es hora de silencio en Madrid? (de 23:30 a 7:00)
export function enSilencio(ms) {
  const hm = isoMadrid(ms).slice(11, 16);
  return hm >= '23:30' || hm < '07:00';
}

// Manda un aviso. aviso = { clave, tipo, titulo, cuerpo, url, autor }.
// Devuelve { ok, motivo?, enviados, fallidos, pendientes }.
export async function avisar(env, aviso, ahora = Date.now()) {
  const nada = (motivo) => ({ ok: false, motivo, enviados: 0, fallidos: 0, pendientes: 0 });
  const tipo = ENTREGA[aviso.tipo] ? aviso.tipo : 'importante';
  if (tipo !== 'ultimahora' && tipo !== 'manual' && enSilencio(ahora)) return nada('silencio');
  const dia = diaMadrid(ahora);
  if (tipo === 'importante') {
    const f = await env.DB.prepare("SELECT count(*) AS n FROM avisos_enviados WHERE dia = ? AND tipo = 'importante'").bind(dia).first();
    if (f.n >= TOPE_DIA) return nada('tope');
  }
  // Reserva atómica de la clave: si ya estaba, este aviso ya salió (o está saliendo)
  const r = await env.DB.prepare(
    `INSERT INTO avisos_enviados (clave, tipo, titulo, cuerpo, url, dia, creado, autor) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (clave) DO NOTHING`
  ).bind(String(aviso.clave), tipo, String(aviso.titulo || 'pulso').slice(0, 120), String(aviso.cuerpo || '').slice(0, 200),
    String(aviso.url || '/'), dia, ahora, aviso.autor || 'sistema').run();
  if (r.meta.changes !== 1) return nada('ya avisado');
  const fila = await env.DB.prepare('SELECT * FROM avisos_enviados WHERE clave = ?').bind(String(aviso.clave)).first();
  return { ok: true, ...(await mandarTanda(env, fila)) };
}

// Manda una vuelta (hasta POR_VUELTA) de un aviso a partir de su cursor y apunta el resultado
async function mandarTanda(env, aviso) {
  const niveles = aviso.tipo === 'ultimahora' ? NIVELES : ['importante'];
  const filtro = `nivel IN (${niveles.map(() => '?').join(', ')}) AND creada <= ? AND endpoint > ?`;
  const { results: subs } = await env.DB.prepare(
    `SELECT endpoint, p256dh, auth FROM avisos_suscripciones WHERE ${filtro} ORDER BY endpoint LIMIT ?`
  ).bind(...niveles, aviso.creado, aviso.cursor, POR_VUELTA).all();
  const datos = { titulo: aviso.titulo, cuerpo: aviso.cuerpo, url: aviso.url, etiqueta: aviso.clave };
  const ok = [], muertos = [], fallan = [];
  for (let i = 0; i < subs.length; i += LOTE) {
    const lote = subs.slice(i, i + LOTE);
    const res = await Promise.all(lote.map((s) => enviarPush(env, s, datos, ENTREGA[aviso.tipo]).catch(() => ({ ok: false, estado: 0 }))));
    res.forEach((x, j) => (x.ok ? ok : x.estado === 404 || x.estado === 410 ? muertos : fallan).push(lote[j].endpoint));
  }
  const cursor = subs.length ? subs[subs.length - 1].endpoint : aviso.cursor;
  const quedan = await env.DB.prepare(`SELECT count(*) AS n FROM avisos_suscripciones WHERE ${filtro}`)
    .bind(...niveles, aviso.creado, cursor).first();
  const ahora = Date.now();
  const lista = (v) => JSON.stringify(v);
  await env.DB.batch([
    env.DB.prepare('UPDATE avisos_suscripciones SET ultimo_ok = ?, fallos = 0 WHERE endpoint IN (SELECT value FROM json_each(?))').bind(ahora, lista(ok)),
    env.DB.prepare('UPDATE avisos_suscripciones SET fallos = fallos + 1 WHERE endpoint IN (SELECT value FROM json_each(?))').bind(lista(fallan)),
    env.DB.prepare('DELETE FROM avisos_suscripciones WHERE endpoint IN (SELECT value FROM json_each(?))').bind(lista(muertos)),
    env.DB.prepare('UPDATE avisos_enviados SET enviados = enviados + ?, fallidos = fallidos + ?, pendientes = ?, cursor = ? WHERE clave = ?')
      .bind(ok.length, muertos.length + fallan.length, quedan.n, cursor, aviso.clave)
  ]);
  return { enviados: ok.length, fallidos: muertos.length + fallan.length, pendientes: quedan.n };
}

// Sigue los avisos que no cupieron en una vuelta. Devuelve cuántos ha entregado.
export async function terminarPendientes(env) {
  const { results } = await env.DB.prepare('SELECT * FROM avisos_enviados WHERE pendientes > 0 ORDER BY creado LIMIT 3').all();
  let n = 0;
  for (const a of results) n += (await mandarTanda(env, a)).enviados;
  return n;
}

// ---------- Qué se avisa ----------

const recorta = (t, max) => { const s = String(t || '').trim(); return s.length <= max ? s : `${s.slice(0, max - 1).replace(/\s+\S*$/, '')}…`; };

// Noticias recién publicadas → un aviso por cada una de importancia 4 o 5.
// noticias = [{ id, importancia, titular, entradilla, sustituye? }]. Si actualiza a una ya avisada, no se repite.
export async function avisarNoticias(env, noticias, ahora = Date.now()) {
  const importantes = noticias.filter((n) => Number(n.importancia) >= 4)
    .sort((x, y) => Number(y.importancia) - Number(x.importancia));
  for (const n of importantes) {
    if (n.sustituye) {
      const ya = await env.DB.prepare('SELECT 1 FROM avisos_enviados WHERE clave = ?').bind(`noticia:${n.sustituye}`).first();
      if (ya) continue;
    }
    await avisar(env, { clave: `noticia:${n.id}`, tipo: 'importante', titulo: recorta(n.titular, 120), cuerpo: recorta(n.entradilla, 140), url: `/noticia/${n.id}` }, ahora);
  }
}

// Última hora nueva → aviso a todos (también a quien eligió «solo última hora»), a cualquier hora
export async function avisarUltimaHora(env, u, ahora = Date.now()) {
  return avisar(env, {
    clave: `ultimahora:${u.desde}`, tipo: 'ultimahora', titulo: 'Última hora',
    cuerpo: recorta(u.texto, 140), url: u.id ? `/noticia/${u.id}` : '/'
  }, ahora);
}

// Lo que hace el reloj cada 5 minutos:
// 1. El resumen de la mañana, en cuanto se ve la edición de la mañana (una vez al día).
// 2. Las importantes que se han hecho visibles en la última media hora y aún no se han avisado
//    (las programadas desde el panel, por ejemplo). Las de la edición de la mañana no:
//    ya van en el resumen y si no, a las 7:00 llegarían seis avisos seguidos.
// 3. Terminar los avisos que no cupieron en una vuelta.
export async function vueltaAvisos(env, ahora = Date.now()) {
  const dia = diaMadrid(ahora);
  const manana = `${dia} 1-manana`;
  const res = { manana: null, importantes: 0, pendientes: 0 };
  const yaResumen = await env.DB.prepare('SELECT 1 FROM avisos_enviados WHERE clave = ?').bind(`manana:${dia}`).first();
  if (!yaResumen) {
    const { results } = await env.DB.prepare(
      `SELECT titular FROM noticias WHERE edicion = ?2 AND ${VISIBLE} ORDER BY importancia DESC, destacado DESC, publicar_en`
    ).bind(ahora, manana).all();
    if (results.length) {
      res.manana = await avisar(env, {
        clave: `manana:${dia}`, tipo: 'manana', titulo: 'Lo que importa hoy',
        cuerpo: recorta(`${results[0].titular}${results.length > 1 ? ` y ${results.length - 1} más` : ''}`, 160), url: '/'
      }, ahora);
    }
  }
  const { results: nuevas } = await env.DB.prepare(
    `SELECT id, importancia, titular, datos FROM noticias
     WHERE ${VISIBLE} AND importancia >= 4 AND publicar_en > ?2 AND (edicion IS NULL OR edicion NOT LIKE '% 1-manana')
       AND NOT EXISTS (SELECT 1 FROM avisos_enviados WHERE clave = 'noticia:' || noticias.id)`
  ).bind(ahora, ahora - 30 * 60 * 1000).all();
  if (nuevas.length) {
    await avisarNoticias(env, nuevas.map((f) => {
      const d = JSON.parse(f.datos || '{}');
      return { id: f.id, importancia: f.importancia, titular: f.titular, entradilla: d.entradilla, sustituye: d.sustituye };
    }), ahora);
    res.importantes = nuevas.length;
  }
  res.pendientes = await terminarPendientes(env);
  return res;
}
