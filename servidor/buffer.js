// Publicación automática en Bluesky, X y TikTok a través de Buffer (buffer.com).
// TikTok necesita además el vídeo de la pieza (se sube en el panel; ver servidor/videos.js).
//
// Cómo funciona:
// - Cuando un editor aprueba una pieza de Bluesky o X en el panel, se programa en Buffer
//   para su hora (de Madrid). Desde ahí, Buffer la publica sola: no depende de ningún reloj nuestro.
// - Si su hora ya pasó hace menos de MARGEN (2 h), sale en ese momento. Si pasó hace más, no se programa:
//   ya no es actualidad y lo decide una persona (cambiándole la hora o publicándola a mano).
// - Si alguien edita el texto o la hora de una pieza ya programada, se anula en Buffer y se programa otra vez.
//   Si la descarta, pide un cambio o la marca como publicada a mano, se anula en Buffer.
// - De vez en cuando (al abrir Redes en el panel y con el workflow «Redes») se pregunta a Buffer
//   cómo van las que ya tenían que haber salido: si salieron, pasan a «publicada» con su enlace;
//   si fallaron, pasan a «cambiar» con el motivo.
//
// Necesita en Cloudflare:
// - BUFFER_KEY (secreto): la clave de la API de Buffer (Buffer → Settings → API → Create a new API key).
// Los canales se buscan solos: el de Bluesky y el de X conectados en Buffer.
// Si hiciera falta fijarlos a mano: variables BUFFER_CANAL_BLUESKY y BUFFER_CANAL_X con el id del canal.
import { horaMadrid } from './comun.js';
import { momentoPieza, publicarPendientes } from './bluesky.js';
import { videoDe } from './videos.js';

const API = 'https://api.buffer.com';
// Nuestras redes → el nombre que usa Buffer para cada una
const SERVICIO = { bluesky: 'bluesky', x: 'twitter', tiktok: 'tiktok' };
export const REDES_BUFFER = Object.keys(SERVICIO);
const LIMITE = { bluesky: 300, x: 280, tiktok: 2200 };
const RESERVANDO = 'reservando'; // buffer_id mientras se está creando el post (para que no salga dos veces)
const MAX_POR_VUELTA = 12;

// ---------- Llamar a Buffer ----------

async function gql(env, query, variables = {}) {
  const r = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.BUFFER_KEY}` },
    body: JSON.stringify({ query, variables })
  });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) throw new Error('Buffer no acepta la clave (BUFFER_KEY): ¿la has borrado o cambiado?');
  if (!r.ok || d.errors?.length) throw new Error(d.errors?.[0]?.message || `Buffer respondió ${r.status}`);
  return d.data;
}

// Los canales de Bluesky y X en Buffer. Se guardan 10 minutos para no preguntar en cada llamada.
let cache = null;
export async function canales(env) {
  if (!env.BUFFER_KEY) return {};
  if (cache && cache.clave === env.BUFFER_KEY && Date.now() - cache.hora < 10 * 60 * 1000) return cache.mapa;
  const mapa = {};
  if (env.BUFFER_CANAL_BLUESKY) mapa.bluesky = { id: env.BUFFER_CANAL_BLUESKY, nombre: 'Bluesky' };
  if (env.BUFFER_CANAL_X) mapa.x = { id: env.BUFFER_CANAL_X, nombre: 'X' };
  if (env.BUFFER_CANAL_TIKTOK) mapa.tiktok = { id: env.BUFFER_CANAL_TIKTOK, nombre: 'TikTok' };
  if (!mapa.bluesky || !mapa.x || !mapa.tiktok) {
    const { account } = await gql(env, 'query { account { organizations { id } } }');
    for (const org of account?.organizations || []) {
      const { channels } = await gql(env,
        `query ($org: OrganizationId!) { channels(input: { organizationId: $org }) {
           id service name isDisconnected isLocked isQueuePaused } }`, { org: org.id });
      for (const c of channels || []) {
        const red = Object.keys(SERVICIO).find((k) => SERVICIO[k] === String(c.service).toLowerCase());
        if (!red || mapa[red] || c.isDisconnected || c.isLocked) continue;
        mapa[red] = { id: c.id, nombre: c.name, pausado: c.isQueuePaused };
      }
    }
  }
  cache = { clave: env.BUFFER_KEY, hora: Date.now(), mapa };
  return mapa;
}

// ¿Qué redes salen solas? Las que tienen canal en Buffer; Bluesky también sin Buffer si tiene su contraseña de app.
export async function redesAutomaticas(env) {
  let porBuffer = [];
  try { porBuffer = Object.keys(await canales(env)); } catch (e) { porBuffer = []; }
  const directas = !porBuffer.includes('bluesky') && env.BSKY_USUARIO && env.BSKY_CLAVE_APP ? ['bluesky'] : [];
  return { buffer: porBuffer, todas: [...porBuffer, ...directas] };
}

// ---------- El texto que se publica ----------

// Los enlaces a pulso llevan ?ref=x o ?ref=bsky: así las estadísticas saben de qué red viene la visita.
// En X los enlaces cuentan siempre 23 caracteres; en Bluesky solo se añade si sigue cabiendo.
export function textoParaRed(texto, red) {
  const ref = { x: 'x', bluesky: 'bsky' }[red];
  if (!ref) return texto;   // en TikTok los enlaces del texto no se pueden tocar: se deja tal cual
  const con = texto.replace(/(https?:\/\/)?(www\.)?pulso\.com\.es(\/[^\s?#]*)?(\?[^\s#]*)?/gi, (m, esq, www, ruta = '', query = '') => {
    if (/[?&]ref=/.test(query)) return m;
    const fin = (ruta || '').match(/[.,;:!)»”"']+$/)?.[0] || '';
    const r = fin ? ruta.slice(0, -fin.length) : ruta;
    return `${esq || ''}${www || ''}pulso.com.es${r || '/'}${query ? `${query}&` : '?'}ref=${ref}${fin}`;
  });
  if (red === 'bluesky' && [...con].length > LIMITE.bluesky) return texto;
  return con;
}

// La tarjeta del enlace en Bluesky (titular, entradilla y foto de la noticia)
async function tarjetaBluesky(env, p, texto) {
  const enlace = texto.match(/(https?:\/\/)?(www\.)?pulso\.com\.es\/?[^\s]*/i)?.[0]?.replace(/[.,;:!?)»”"']+$/, '');
  if (!enlace) return null;
  let titulo = 'pulso, noticias en corto';
  let descripcion = 'Las noticias del día, en corto y con fuentes.';
  let foto = '/img/compartir.png';
  if (p.noticia) {
    const n = await env.DB.prepare('SELECT titular, datos FROM noticias WHERE id = ?').bind(p.noticia).first();
    if (n) {
      const datos = JSON.parse(n.datos || '{}');
      titulo = n.titular;
      descripcion = datos.entradilla || descripcion;
      if (datos.imagen?.src) foto = datos.imagen.src;
    }
  }
  const sitio = env.SITIO || 'https://pulso.com.es';
  return {
    url: /^https?:\/\//i.test(enlace) ? enlace : `https://${enlace}`,
    title: titulo.slice(0, 300),
    description: descripcion.slice(0, 1000),
    thumbnail: { url: /^https?:\/\//.test(foto) ? foto : `${sitio}/${foto.replace(/^\//, '')}` }
  };
}

// ---------- Programar, anular y comprobar ----------

const CREAR = `mutation ($input: CreatePostInput!) { createPost(input: $input) {
  __typename ... on PostActionSuccess { post { id dueAt status } } ... on MutationError { message } } }`;

// Programa en Buffer una pieza aprobada. Devuelve { ok, motivo } y deja la pieza al día en la base de datos.
export async function programar(env, p, ahora = Date.now()) {
  if (!REDES_BUFFER.includes(p.red) || p.estado !== 'aprobada') return { ok: false, motivo: 'no va por Buffer' };
  if (p.buffer_id) return { ok: true, motivo: 'ya estaba programada' };
  const momento = momentoPieza(p, ahora);
  if (momento === 'sin-hora' || momento === 'tarde') return { ok: false, motivo: momento };
  const canal = (await canales(env))[p.red];
  if (!canal) return { ok: false, motivo: `no hay canal de ${p.red} en Buffer` };
  // TikTok sin vídeo no se puede programar: se queda aprobada esperando a que se suba
  const video = p.red === 'tiktok' ? await videoDe(env, p.id) : null;
  if (p.red === 'tiktok' && !video) return { ok: false, motivo: 'sin-video' };

  // Reserva atómica: solo sigue quien consigue marcarla
  const r = await env.DB.prepare(
    "UPDATE piezas SET buffer_id = ? WHERE id = ? AND estado = 'aprobada' AND buffer_id = ''"
  ).bind(RESERVANDO, p.id).run();
  if (!r.meta || r.meta.changes !== 1) return { ok: true, motivo: 'otra llamada la está programando' };

  try {
    const texto = textoParaRed(p.texto.trim(), p.red);
    const input = { text: texto, channelId: canal.id, schedulingType: 'automatic' };
    if (momento === 'pronto') { input.mode = 'customScheduled'; input.dueAt = new Date(horaMadrid(p.dia, p.hora)).toISOString(); }
    else input.mode = 'shareNow';
    if (p.red === 'tiktok') {
      // Buffer descarga el vídeo de nuestra dirección pública y lo sube a TikTok; la portada, del segundo 1
      const sitio = env.SITIO || 'https://pulso.com.es';
      input.assets = [{ video: { url: `${sitio}${video.ruta}`, metadata: { thumbnailOffset: 1000 } } }];
    }
    if (p.red === 'bluesky') {
      const tarjeta = await tarjetaBluesky(env, p, texto).catch(() => null);
      if (tarjeta) input.metadata = { bluesky: { linkAttachment: tarjeta } };
    }
    const d = await gql(env, CREAR, { input });
    const res = d.createPost;
    if (res?.__typename !== 'PostActionSuccess' || !res.post?.id) throw new Error(res?.message || 'Buffer no ha creado el post');
    // La nota se vacía: el panel ya dice «Programada en Buffer» y una nota vieja se leería como cambio pendiente
    await env.DB.prepare("UPDATE piezas SET buffer_id = ?, nota = '', actualizada = ? WHERE id = ?")
      .bind(res.post.id, Date.now(), p.id).run();
    return { ok: true, id: res.post.id };
  } catch (e) {
    await env.DB.prepare("UPDATE piezas SET buffer_id = '', estado = 'cambiar', nota = ?, actualizada = ? WHERE id = ?")
      .bind(`Buffer no ha podido programarla: ${String(e.message).slice(0, 300)}. Revísala y vuelve a aprobarla.`, Date.now(), p.id).run();
    return { ok: false, motivo: e.message };
  }
}

// Anula en Buffer el post de una pieza (si lo tiene y aún no ha salido) y lo olvida
export async function anular(env, p) {
  if (!p.buffer_id) return;
  if (p.buffer_id !== RESERVANDO && p.estado === 'aprobada' && env.BUFFER_KEY) {
    try {
      await gql(env, `mutation ($input: DeletePostInput!) { deletePost(input: $input) {
        __typename ... on VoidMutationError { message } } }`, { input: { id: p.buffer_id } });
    } catch (e) { /* si ya no existe en Buffer, no pasa nada */ }
  }
  await env.DB.prepare("UPDATE piezas SET buffer_id = '' WHERE id = ?").bind(p.id).run();
}

// Pregunta a Buffer por las piezas programadas cuya hora ya pasó: ¿salieron o fallaron?
export async function comprobar(env, ahora = Date.now()) {
  if (!env.BUFFER_KEY) return { comprobadas: 0 };
  const { results } = await env.DB.prepare(
    `SELECT * FROM piezas WHERE estado = 'aprobada' AND buffer_id != '' AND dia >= date(?, '-2 day') ORDER BY dia, hora LIMIT 40`
  ).bind(new Date(ahora).toISOString().slice(0, 10)).all();
  const vencidas = results.filter((p) => p.hora && horaMadrid(p.dia, p.hora) <= ahora).slice(0, MAX_POR_VUELTA);
  let publicadas = 0, fallidas = 0;
  for (const p of vencidas) {
    if (p.buffer_id === RESERVANDO) {
      // Se quedó a medias (la llamada se cortó): si lleva más de 10 minutos así, se libera para reintentar
      if (ahora - p.actualizada > 10 * 60 * 1000) await env.DB.prepare("UPDATE piezas SET buffer_id = '' WHERE id = ? AND buffer_id = ?").bind(p.id, RESERVANDO).run();
      continue;
    }
    let post;
    try {
      ({ post } = await gql(env, `query ($input: PostInput!) { post(input: $input) { id status externalLink error { message } } }`,
        { input: { id: p.buffer_id } }));
    } catch (e) { continue; }
    if (!post) continue;
    if (post.status === 'sent') {
      await env.DB.prepare("UPDATE piezas SET estado = 'publicada', enlace = ?, nota = '', actualizada = ? WHERE id = ? AND estado = 'aprobada'")
        .bind(post.externalLink || '', Date.now(), p.id).run();
      publicadas++;
    } else if (post.status === 'error') {
      await env.DB.prepare("UPDATE piezas SET estado = 'cambiar', buffer_id = '', nota = ?, actualizada = ? WHERE id = ?")
        .bind(`Buffer no ha podido publicarla: ${String(post.error?.message || 'error desconocido').slice(0, 300)}. Revísala y vuelve a aprobarla.`, Date.now(), p.id).run();
      fallidas++;
    }
  }
  return { comprobadas: vencidas.length, publicadas, fallidas };
}

// Programa todas las aprobadas que aún no están en Buffer (ayer, hoy y mañana)
export async function programarPendientes(env, ahora = Date.now()) {
  if (!env.BUFFER_KEY) return { programadas: 0, fallidas: [] };
  const hoy = new Date(ahora).toISOString().slice(0, 10);
  const { results } = await env.DB.prepare(
    `SELECT * FROM piezas WHERE estado = 'aprobada' AND buffer_id = '' AND red IN (${REDES_BUFFER.map(() => '?').join(', ')})
     AND hora != '' AND dia BETWEEN date(?, '-1 day') AND date(?, '+1 day') ORDER BY dia, hora, id`
  ).bind(...REDES_BUFFER, hoy, hoy).all();
  let programadas = 0;
  const fallidas = [];
  for (const p of results) {
    const r = await programar(env, p, ahora);
    if (r.ok && r.id) programadas++;
    else if (!r.ok && !['tarde', 'sin-hora', 'sin-video'].includes(r.motivo)) fallidas.push({ id: p.id, motivo: r.motivo });
  }
  return { programadas, fallidas };
}

// La escaleta se aprueba sola: las piezas «por revisar» cuyo plazo (auto_en, 10 min tras llegar) ya pasó.
// Las paradas, editadas, con cambio pedido o descartadas no tienen plazo o no están «por revisar».
export async function aprobarVencidas(env, ahora = Date.now()) {
  const r = await env.DB.prepare(
    "UPDATE piezas SET estado = 'aprobada', auto_en = NULL, actualizada = ? WHERE estado = 'revisar' AND auto_en IS NOT NULL AND auto_en <= ?"
  ).bind(ahora, ahora).run();
  return r.meta?.changes || 0;
}

// Todo lo de redes al día: Buffer (programar y comprobar) y, si Bluesky no va por Buffer, Bluesky directo
export async function redesAlDia(env, ahora = Date.now()) {
  const res = { aprobadas: await aprobarVencidas(env, ahora), buffer: null, bluesky: null };
  let porBuffer = [];
  if (env.BUFFER_KEY) {
    try {
      porBuffer = Object.keys(await canales(env));
      res.buffer = { canales: porBuffer, ...(await programarPendientes(env, ahora)), ...(await comprobar(env, ahora)) };
    } catch (e) {
      res.buffer = { error: e.message };
    }
  }
  if (!porBuffer.includes('bluesky')) res.bluesky = await publicarPendientes(env, ahora);
  return res;
}
