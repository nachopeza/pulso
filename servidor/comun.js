// Piezas que comparten todas las funciones del servidor (carpeta functions/).
// Cloudflare las junta en un solo archivo al publicar.

export const CATEGORIAS = ['elecciones', 'espana', 'sociedad', 'mundo', 'economia', 'ciencia', 'tecnologia', 'clima', 'cultura', 'deportes'];
export const MOMENTOS = ['manana', 'tarde', 'noche'];
export const ROLES = ['admin', 'editor', 'redactor'];
const HORA = 60 * 60 * 1000;
export const PORTADA_HORAS = 48;

// Desde diciembre de 2026: la edición de la mañana (la grande, sale a las 7:00 y avisa por email)
// y, cada 45 minutos hasta medianoche, una «ronda»: lo nuevo o lo que ha cambiado, que sale al momento.
// "tarde" y "noche" siguen valiendo (ediciones antiguas y por si hace falta volver a ellas).
// La clave de la edición ("2026-11-26 2-tarde", "2026-12-01 2-ronda-1015") se ordena bien como texto.
export const EDICIONES = {
  manana: { n: 1, hora: '07:00', nombre: 'de la mañana' },
  // Sale al momento de entregarla (sin espera ni email); en la clave va la hora de Madrid
  ronda: { n: 2, hora: null, nombre: 'de última hora', alMomento: true },
  tarde: { n: 2, hora: '14:00', nombre: 'de la tarde' },
  noche: { n: 3, hora: '21:00', nombre: 'de la noche' },
  // Solo para noches señaladas (resultados del 29N): sale media hora después de entregarla como pronto
  especial: { n: 4, hora: '23:30', nombre: 'especial' }
};
export const claveEdicion = (dia, tipo, ahora = Date.now()) => (tipo === 'ronda'
  ? `${dia} ${EDICIONES.ronda.n}-ronda-${new Date(ahora).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/Madrid' }).replace(':', '')}`
  : `${dia} ${EDICIONES[tipo].n}-${tipo}`);
export function leerEdicion(clave) {
  const [dia, resto = '1-manana'] = String(clave || '').split(' ');
  const tipo = resto.split('-')[1] || 'manana';
  return { dia, tipo, ...EDICIONES[tipo] };
}

// ---------- ¿Es la misma historia? ----------
// Dos titulares cuentan lo mismo si comparten al menos 3 palabras con significado y eso es el 60 %
// del más corto (sin tildes, sin palabras vacías). Lo usa el servidor para que una ronda no publique
// como noticia nueva lo que es una actualización (tiene que llevar «sustituye»). El navegador
// hace lo mismo para no enseñar dos veces la misma historia (ver js/app.js, «El algoritmo pulso»).
const VACIAS = new Set('para como pero porque cuando donde desde hasta sobre entre tras contra este esta estos estas otro otra otros otras sus del los las una unos unas que con por mas muy sin hoy ayer tiene tienen será sido han hay ser fue son'.split(' '));
const palabrasDe = (t) => new Set(String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .split(/[^a-z0-9ñ]+/).filter((w) => w.length > 3 && !VACIAS.has(w)));
export function mismaHistoria(a, b) {
  const x = palabrasDe(a), y = palabrasDe(b);
  if (x.size < 2 || y.size < 2) return false;
  let comun = 0; for (const w of x) if (y.has(w)) comun++;
  return comun >= 3 && comun / Math.min(x.size, y.size) >= 0.6;
}

// ---------- Orden de la portada ----------

// Cada noticia vale su importancia (1 a 5) y pierde la mitad cada 8 horas.
// Si se actualiza, cuenta desde la actualización: vuelve a subir.
// Las que se han ordenado a mano en el panel van primero, en ese orden.
const MEDIA_VIDA_H = 8;
export function puntuacion(f, ahora = Date.now()) {
  const d = typeof f.datos === 'string' ? JSON.parse(f.datos) : f.datos || {};
  const desde = Math.max(f.publicar_en || 0, Date.parse(d.actualizada || '') || 0);
  const horas = Math.max(0, (ahora - desde) / HORA);
  return (f.importancia || 3) * 0.5 ** (horas / MEDIA_VIDA_H);
}
export function ordenarPortada(filas, ahora = Date.now()) {
  return [...filas].sort((a, b) =>
    (a.orden ?? Infinity) - (b.orden ?? Infinity) || puntuacion(b, ahora) - puntuacion(a, ahora));
}

// La portada definitiva, igual para la web y para el panel. Quién va arriba del todo:
//   1. la noticia de la «Última hora», si hay una activa y lleva noticia;
//   2. si se ha ordenado a mano, la primera de ese orden (manda el editor);
//   3. si no, la destacada (la más reciente de las marcadas, de las últimas 20 horas);
//   4. y después, el orden automático.
// Devuelve la lista ya ordenada y cuál cuenta como destacada (la que abre la portada).
export function montarPortada(filas, ahora = Date.now(), ultimaHora = null) {
  const aMano = filas.some((f) => f.orden != null);
  let lista = ordenarPortada(filas, ahora);
  const subir = (id) => {
    const i = lista.findIndex((f) => f.id === id);
    if (i > 0) lista = [lista[i], ...lista.slice(0, i), ...lista.slice(i + 1)];
  };
  // La destacada que abre es la MÁS RECIENTE de las marcadas, y solo si es de las últimas 20 horas:
  // la de ayer no puede seguir abriendo la portada a las ocho de la tarde de hoy.
  const destacada = filas.filter((f) => f.destacado && ahora - (f.publicar_en || 0) < 20 * HORA)
    .sort((a, b) => (b.publicar_en || 0) - (a.publicar_en || 0))[0];
  if (!aMano) subir(destacada?.id);
  if (ultimaHora?.id) subir(ultimaHora.id);
  return { lista, destacada: lista[0]?.id, aMano };
}

// «Última hora» (se pone en el panel, en Portada, o la manda el agente): un aviso rojo arriba
// del todo durante unas horas. { texto, detalle: [líneas], id?: noticia, desde, hasta } (horas en ms)
export async function leerUltimaHora(env, ahora = Date.now()) {
  const f = await env.DB.prepare("SELECT valor FROM ajustes WHERE clave = 'ultimahora'").first();
  const u = f?.valor ? JSON.parse(f.valor) : null;
  return u && u.hasta > ahora ? u : null;
}
// Comprueba lo que llega del panel o del agente. «horas» = cuánto tiempo se ve (máximo 48).
export function limpiarUltimaHora(v, ahora = Date.now()) {
  const txt = (x, max) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
  const detalle = (Array.isArray(v?.detalle) ? v.detalle : String(v?.detalle || '').split('\n'))
    .map((x) => txt(String(x), 120)).filter(Boolean).slice(0, 5);
  const horas = Number(v?.horas);
  const u = { texto: txt(v?.texto, 140), detalle, id: txt(v?.id, 70), desde: ahora,
    hasta: ahora + (horas > 0 ? Math.min(horas, 48) : 3) * HORA };
  const errores = [];
  if (!u.texto) errores.push('La última hora necesita un titular.');
  if (u.id && !/^[a-z0-9-]{3,70}$/.test(u.id)) errores.push('La noticia enlazada no es válida.');
  return { valor: u, errores };
}
// Guarda (o quita, con null) la última hora. Si algo no vale, lanza un error con el motivo.
// Devuelve { nueva, valor }: «nueva» si el titular cambia (una actualización del mismo no cuenta);
// es lo que decide si se manda aviso a los lectores.
export async function guardarUltimaHora(env, v, autor) {
  let valor = null, u = null;
  if (v) {
    const r = limpiarUltimaHora(v);
    if (r.errores.length) throw new Error(r.errores.join(' '));
    u = r.valor;
    valor = JSON.stringify(u);
  }
  const previa = await leerUltimaHora(env);
  await env.DB.prepare(
    `INSERT INTO ajustes (clave, valor, autor, actualizado) VALUES ('ultimahora', ?, ?, ?)
     ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, autor = excluded.autor, actualizado = excluded.actualizado`
  ).bind(valor, autor, Date.now()).run();
  return { nueva: Boolean(u && u.texto !== previa?.texto), valor: u };
}

// ---------- Respuestas ----------

export function json(datos, estado = 200, cabeceras = {}) {
  return new Response(JSON.stringify(datos), {
    status: estado,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cabeceras }
  });
}
export const fallo = (mensaje, estado = 400) => json({ error: mensaje }, estado);

export async function leerJSON(request) {
  try { return await request.json(); } catch (e) { return null; }
}

// ---------- Horas (siempre pensando en Madrid) ----------

// Diferencia entre la hora de Madrid y la UTC en ese momento (cambia en verano)
function desfaseMadrid(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Madrid', hourCycle: 'h23', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
  }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}
// "2026-11-26" del día de Madrid en ese momento
export function diaMadrid(ms) {
  return new Date(ms + desfaseMadrid(ms)).toISOString().slice(0, 10);
}
// Milisegundos de una hora de Madrid: horaMadrid('2026-11-26', '07:00')
export function horaMadrid(dia, hhmm) {
  const aprox = Date.parse(`${dia}T${hhmm}:00Z`);
  return aprox - desfaseMadrid(aprox - desfaseMadrid(aprox));
}
// "2026-11-26T07:00:00+01:00", el formato que usa la web
export function isoMadrid(ms) {
  const d = desfaseMadrid(ms);
  const h = Math.abs(d) / HORA;
  const zona = `${d < 0 ? '-' : '+'}${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
  return new Date(ms + d).toISOString().slice(0, 19) + zona;
}

// ---------- Seguridad ----------

export function aleatorio(bytes = 32) {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function huella(texto) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
// Compara dos textos tardando lo mismo aunque fallen al principio (evita adivinar claves por tiempo)
export async function igualesSeguro(a, b) {
  const [x, y] = await Promise.all([huella(String(a)), huella(String(b))]);
  let dif = 0;
  for (let i = 0; i < x.length; i++) dif |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return dif === 0;
}
export function leerCookie(request, nombre) {
  const c = request.headers.get('Cookie') || '';
  const m = c.match(new RegExp(`(?:^|;\\s*)${nombre}=([^;]+)`));
  return m ? m[1] : null;
}
export const COOKIE = '__Host-pulso';

// Cuentas de lectores (gratis): su propia cookie y sus propias sesiones, separadas del panel
export const COOKIE_LECTOR = '__Host-pulso-lector';
// Huella del código de 6 cifras: va unida al email, así el mismo código no sirve para otra cuenta
export const huellaCodigo = (email, codigo) => huella(`${email}:${codigo}`);
export const DURA_LECTOR = 365 * 24 * 60 * 60 * 1000; // un año
export const cookieLector = (valor, ms) => `${COOKIE_LECTOR}=${valor}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(ms / 1000)}`;
// Comentarios: abiertos salvo en la pausa (por ejemplo, la jornada de reflexión). Ajuste «comentarios»:
// { activo: true, pausa: { desde: ISO, hasta: ISO, motivo } }. Sin ajuste, abiertos.
export async function estadoComentarios(env, ahora = Date.now()) {
  const f = await env.DB.prepare("SELECT valor FROM ajustes WHERE clave = 'comentarios'").first();
  const c = f?.valor ? JSON.parse(f.valor) : { activo: true };
  if (c.activo === false) return { abiertos: false, motivo: 'Los comentarios están cerrados de momento.' };
  const p = c.pausa;
  if (p && ahora >= Date.parse(p.desde) && ahora < Date.parse(p.hasta)) return { abiertos: false, motivo: p.motivo || 'Los comentarios están en pausa.' };
  return { abiertos: true, motivo: '' };
}

// Quién es el lector de esta petición (null si no ha entrado)
export async function lectorDe(request, env) {
  const s = leerCookie(request, COOKIE_LECTOR);
  if (!s) return null;
  return env.DB.prepare(
    `SELECT l.email, l.nombre FROM sesiones s JOIN lectores l ON l.email = s.email
     WHERE s.huella = ? AND s.para = 'lector' AND s.expira > ?`
  ).bind(await huella(s), Date.now()).first();
}

export const puede = {
  publicar: (u) => u.rol === 'admin' || u.rol === 'editor',
  usuarios: (u) => u.rol === 'admin'
};

// ---------- Validar una noticia ----------

const esURL = (u) => typeof u === 'string' && /^https?:\/\/\S+$/i.test(u) && u.length < 2000;
const texto = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// Limpia lo que llega (del panel o del agente) y dice qué falta.
// Devuelve { datos, errores }. Con "borrador" se permite que falten cosas.
export function limpiarNoticia(entrada, { borrador = false } = {}) {
  const e = entrada || {};
  const errores = [];
  const d = {
    categoria: texto(e.categoria, 20),
    momento: texto(e.momento, 10) || 'manana',
    fecha: texto(e.fecha, 40),
    ejemplo: false,
    titular: texto(e.titular, 160),
    entradilla: texto(e.entradilla, 600),
    puntos: (Array.isArray(e.puntos) ? e.puntos : []).map((p) => texto(p, 400)).filter(Boolean).slice(0, 4),
    porque: texto(e.porque, 400),
    fuentes: (Array.isArray(e.fuentes) ? e.fuentes : [])
      .map((f) => ({ medio: texto(f?.medio, 80), url: texto(f?.url, 2000) }))
      .filter((f) => f.medio || f.url).slice(0, 8),
    titulares: (Array.isArray(e.titulares) ? e.titulares : [])
      .map((t) => ({ medio: texto(t?.medio, 80), titular: texto(t?.titular, 300), url: texto(t?.url, 2000) }))
      .filter((t) => t.medio || t.titular || t.url).slice(0, 6),
    imagen: null
  };
  const corr = texto(e.correccion, 600);
  if (corr) d.correccion = corr;
  // Si no hay foto buena, el agente puede pedir un montaje: idea en una frase (no se ve en la web)
  const montaje = texto(e.montaje, 300);
  if (montaje) d.montaje = montaje;
  // "Actualizada a las…": la pone el servidor, aquí solo se conserva
  const act = texto(e.actualizada, 40);
  if (act && !Number.isNaN(Date.parse(act))) d.actualizada = act;
  if (e.imagen && typeof e.imagen === 'object' && e.imagen.src) {
    d.imagen = {
      src: texto(e.imagen.src, 2000),
      alt: texto(e.imagen.alt, 300),
      credito: texto(e.imagen.credito, 200),
      licencia: texto(e.imagen.licencia, 80),
      enlace: texto(e.imagen.enlace, 2000)
    };
    const pos = texto(e.imagen.posicion, 20);
    if (/^[\d.% a-z]+$/i.test(pos)) d.imagen.posicion = pos;
    if (!d.imagen.enlace) delete d.imagen.enlace;
  }

  if (!CATEGORIAS.includes(d.categoria)) errores.push('Elige una sección.');
  if (!MOMENTOS.includes(d.momento)) errores.push('El momento del día no es válido.');
  if (d.fecha && Number.isNaN(Date.parse(d.fecha))) errores.push('La fecha no es válida.');
  if (!d.titular) errores.push('Falta el titular.');
  if (d.titular.length > 110) errores.push(`El titular es demasiado largo (${d.titular.length} caracteres, máximo 110).`);
  for (const f of d.fuentes) if (!f.medio || !esURL(f.url)) errores.push('Cada fuente necesita el nombre del medio y un enlace que empiece por http.');
  for (const t of d.titulares) if (!t.medio || !t.titular || !esURL(t.url)) errores.push('Cada «Cómo lo titulan» necesita medio, titular literal y enlace.');
  if (d.imagen) {
    if (!d.imagen.alt || !d.imagen.credito || !d.imagen.licencia) errores.push('La foto necesita descripción, autoría y licencia.');
    if (!/^(https:\/\/|\/?fotos\/|img\/)[\w\-./%:~()]+$/i.test(d.imagen.src)) errores.push('La dirección de la foto no es válida.');
    if (d.imagen.enlace && !esURL(d.imagen.enlace)) errores.push('El enlace de la foto tiene que empezar por http.');
  }
  if (!borrador) {
    if (!d.entradilla) errores.push('Falta la entradilla.');
    if (!d.puntos.length) errores.push('Pon al menos un punto clave.');
    if (!d.fuentes.length) errores.push('Pon al menos una fuente.');
  }
  return { datos: d, errores: [...new Set(errores)] };
}

// "Ley de IA europea" → "ley-de-ia-europea-k3x9"
export function crearId(titular) {
  const base = (titular || 'noticia').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').split('-').slice(0, 7).join('-') || 'noticia';
  return `${base}-${aleatorio(3).toLowerCase().replace(/[^a-z0-9]/g, '')}`.slice(0, 70);
}

// ---------- Leer y guardar noticias ----------

// VISIBLE: lo que está en la portada ahora. «retirar_en» (lo pone el agente al sustituir o al quitar
// algo de portada) solo la saca de la portada: la noticia sigue existiendo.
export const VISIBLE = `estado = 'publicada' AND publicar_en <= ?1 AND (retirar_en IS NULL OR retirar_en > ?1)`;
// PUBLICADA: todo lo publicado alguna vez, aunque ya no esté en portada (hemeroteca, enlaces compartidos,
// comentarios, guardadas). Solo desaparece si alguien la retira a mano en el panel (estado 'retirada').
export const PUBLICADA = `estado = 'publicada' AND publicar_en <= ?1`;

// Fila de la base de datos → objeto para el panel
export function filaPanel(f, ahora = Date.now()) {
  // «visible» = se puede leer en la web (en portada o en la hemeroteca). enPortada dice si sigue en portada.
  const visible = f.estado === 'publicada' && f.publicar_en <= ahora;
  const enPortada = visible && (!f.retirar_en || f.retirar_en > ahora);
  let situacion = f.estado;
  if (visible) situacion = 'visible';
  else if (f.estado === 'publicada') situacion = 'programada';
  return {
    id: f.id, estado: f.estado, situacion, visible, enPortada,
    publicar_en: f.publicar_en, retirar_en: f.retirar_en,
    revisada: !!f.revisada, propuesta: !!f.propuesta, destacado: !!f.destacado, fijada: !!f.fijada,
    orden: f.orden, importancia: f.importancia ?? 3, categoria: f.categoria, titular: f.titular, edicion: f.edicion,
    autor: f.autor, creada: f.creada, actualizada: f.actualizada,
    datos: JSON.parse(f.datos)
  };
}

export async function leerFila(env, id) {
  return env.DB.prepare('SELECT * FROM noticias WHERE id = ?').bind(id).first();
}

// Sentencia que apunta en el historial cómo ha quedado una noticia
export function versionStmt(env, id, autor, accion) {
  return env.DB.prepare(
    `INSERT INTO versiones (noticia, fecha, autor, accion, fila)
     SELECT id, ?2, ?3, ?4, json_object('estado', estado, 'publicar_en', publicar_en, 'retirar_en', retirar_en,
       'destacado', destacado, 'fijada', fijada, 'importancia', importancia, 'categoria', categoria, 'titular', titular, 'datos', json(datos))
     FROM noticias WHERE id = ?1`
  ).bind(id, Date.now(), autor, accion);
}

// ---------- Redes sociales ----------

export const REDES = { bluesky: 'Bluesky', x: 'X', tiktok: 'TikTok', instagram: 'Instagram' };
export const LIMITE_RED = { bluesky: 300, x: 280, tiktok: 2200, instagram: 2200 };
export const ESTADOS_PIEZA = ['revisar', 'aprobada', 'cambiar', 'descartada', 'publicada'];
// Caracteres como los cuenta cada red: emojis y letras con tilde cuentan uno;
// en X cada enlace cuenta 23, lo largo que sea.
export function largoRed(t, red) {
  let s = String(t || '');
  if (red === 'x') s = s.replace(/https?:\/\/\S+/g, 'x'.repeat(23));
  try { return [...new Intl.Segmenter('es', { granularity: 'grapheme' }).segment(s)].length; }
  catch (e) { return [...s].length; }
}
// Limpia una pieza de la escaleta y dice qué falla
export function limpiarPieza(e) {
  const p = {
    hora: texto(e?.hora, 5), red: texto(e?.red, 12).toLowerCase(), serie: texto(e?.serie, 60),
    noticia: texto(e?.noticia, 70) || null,
    // Los enlaces al dominio antiguo se pasan al nuevo (pulsomedio.es redirige, pero mejor publicar el bueno)
    texto: texto(e?.texto, 3000).replace(/(https?:\/\/)?(www\.)?pulsomedio\.es/gi, (m, p) => (p ? 'https://' : '') + 'pulso.com.es')
      // y el enlace a una noticia va a su página para compartir (/n/<id>), que trae su propia tarjeta
      .replace(/\b(pulso\.com\.es)\/#([a-z0-9-]{3,70})\b/g, '$1/n/$2'),
    visual: texto(e?.visual, 600), alt: texto(e?.alt, 1000)
  };
  const errores = [];
  if (!REDES[p.red]) errores.push(`la red tiene que ser ${Object.keys(REDES).join(', ')}`);
  if (p.hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(p.hora)) errores.push('la hora va como "07:45"');
  if (!p.texto) errores.push('falta el texto');
  else if (REDES[p.red] && largoRed(p.texto, p.red) > LIMITE_RED[p.red]) {
    errores.push(`el texto tiene ${largoRed(p.texto, p.red)} caracteres y en ${REDES[p.red]} caben ${LIMITE_RED[p.red]}`);
  }
  if (p.noticia && !/^[a-z0-9-]{3,70}$/.test(p.noticia)) errores.push('el id de la noticia no es válido');
  return { pieza: p, errores };
}

// ---------- Fotos ----------

// Descarga una foto de Wikimedia Commons y la guarda en nuestro almacén.
// Devuelve la ruta "/fotos/…" o null si no se puede.
// Buscar fotos libres en Wikimedia Commons (lo usan el panel y el agente).
// Commons rechaza a quien no se identifica: por eso va siempre con nuestro User-Agent.
// Devuelve null si Commons no responde.
const sinHTML = (s) => String(s || '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
const LICENCIA_LIBRE = /^(cc0|cc by(-sa)? [\d.]+|public domain|pd|attribution)/i;
export async function buscarCommons(q, cuantas = 24) {
  const api = new URL('https://commons.wikimedia.org/w/api.php');
  Object.entries({
    action: 'query', format: 'json', generator: 'search', gsrnamespace: '6', gsrsearch: `${q} filetype:bitmap`,
    gsrlimit: String(cuantas), prop: 'imageinfo', iiprop: 'url|extmetadata|size', iiurlwidth: '1200'
  }).forEach(([k, v]) => api.searchParams.set(k, v));
  const r = await fetch(api, { headers: { 'User-Agent': 'pulso-noticias/1.0 (https://pulso.com.es; hola@pulso.com.es)' } });
  if (!r.ok) return null;
  const d = await r.json();
  return Object.values(d.query?.pages || {})
    .sort((a, b) => (a.index || 0) - (b.index || 0))
    .map((p) => {
      const i = p.imageinfo?.[0];
      const m = i?.extmetadata || {};
      return i && {
        titulo: sinHTML(m.ObjectName?.value) || p.title.replace(/^File:|\.\w+$/g, ''),
        // Sin el «?utm_source=…» que Commons añade ahora: la dirección limpia vale igual
        miniatura: i.thumburl.split('?')[0],
        url: i.thumburl.split('?')[0],
        ancho: i.width,
        alto: i.height,
        credito: sinHTML(m.Artist?.value).slice(0, 120) || 'Autoría en Wikimedia Commons',
        licencia: sinHTML(m.LicenseShortName?.value),
        enlace: i.descriptionurl,
        descripcion: sinHTML(m.ImageDescription?.value).slice(0, 200)
      };
    })
    .filter((f) => f && f.miniatura && LICENCIA_LIBRE.test(f.licencia));
}

export async function importarFoto(env, url, nombre) {
  let u;
  try { u = new URL(url); } catch (e) { return null; }
  if (u.protocol !== 'https:' || !['upload.wikimedia.org', 'thumb.wikimedia.org'].includes(u.hostname)) return null;
  const r = await fetch(u.toString(), { headers: { 'User-Agent': 'pulso-noticias/1.0 (https://pulso.com.es)' } });
  const tipo = r.headers.get('Content-Type') || '';
  if (!r.ok || !/^image\/(jpeg|png|webp)$/.test(tipo)) return null;
  const cuerpo = await r.arrayBuffer();
  if (cuerpo.byteLength > 8 * 1024 * 1024) return null;
  return guardarFoto(env, cuerpo, tipo, nombre);
}
export async function guardarFoto(env, cuerpo, tipo, nombre) {
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[tipo];
  if (!ext) return null;
  const base = String(nombre || 'foto').toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 50) || 'foto';
  const clave = `${base}-${aleatorio(4).toLowerCase().replace(/[^a-z0-9]/g, '')}.${ext}`;
  await env.FOTOS.put(clave, cuerpo, { httpMetadata: { contentType: tipo } });
  return `/fotos/${clave}`;
}

// ---------- Email (Brevo) ----------

// Sin la clave BREVO_KEY no se envía nada; en local (DEV=1) el mensaje sale por la consola.
// ---------- Emails con la imagen de pulso ----------
// Se escriben como texto (así también llegan bien a quien no ve HTML) y aquí se visten:
// cabecera con el logo «pulso•», párrafos, un botón amarillo opcional y pie.
// Todo con estilos en línea y tablas: es lo único que entienden bien Gmail, Outlook y compañía.
const MARCA = { amarillo: '#ffd400', tinta: '#141414', suave: '#5a5b61', fondo: '#f1f1ee', linea: '#e2e2dd' };
const FUENTE = "'Archivo', 'Helvetica Neue', Helvetica, Arial, sans-serif";
const escHTML = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function parrafoHTML(p) {
  const tit = p.match(/^══\s*(.+?)\s*══\n?([\s\S]*)$/);
  if (tit) {
    return `<h2 style="margin:28px 0 10px;font:800 13px/1.3 ${FUENTE};letter-spacing:.06em;color:${MARCA.suave};border-top:2px solid ${MARCA.tinta};padding-top:12px">${escHTML(tit[1])}</h2>`
      + (tit[2].trim() ? parrafoHTML(tit[2]) : '');
  }
  const html = escHTML(p)
    .replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" style="color:${MARCA.tinta};text-decoration:underline;word-break:break-all">${u}</a>`)
    .replace(/\n/g, '<br>');
  return `<p style="margin:0 0 14px;font:400 16px/1.55 ${FUENTE};color:${MARCA.tinta}">${html}</p>`;
}
export function emailHTML({ asunto, texto, boton, codigo }) {
  let partes = String(texto || '').split(/\n{2,}/).map((x) => x.trim()).filter(Boolean);
  // En HTML sobran las líneas que ya están dibujadas: el código y el enlace del botón
  if (codigo) partes = partes.filter((p) => !p.startsWith('Código: '));
  if (boton?.url) partes = partes.filter((p) => !p.includes(boton.url));
  // La firma «pulso» del final la pone el pie
  if (partes.at(-1) === 'pulso') partes.pop();
  const resumen = escHTML((partes[1] || partes[0] || '').slice(0, 140));
  const btn = boton?.url ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 22px"><tr><td style="background:${MARCA.amarillo};border-radius:999px">
      <a href="${escHTML(boton.url)}" style="display:inline-block;padding:14px 26px;font:800 16px/1 ${FUENTE};color:${MARCA.tinta};text-decoration:none">${escHTML(boton.texto)}</a></td></tr></table>` : '';
  // Código para entrar: grande, espaciado y fácil de copiar
  const cod = codigo ? `<p style="margin:6px 0 22px;padding:18px 0;text-align:center;background:${MARCA.fondo};border-radius:14px;font:900 38px/1 ${FUENTE};letter-spacing:.18em;color:${MARCA.tinta}">${escHTML(codigo)}</p>` : '';
  // El código y el botón van después del segundo párrafo (el saludo y la explicación)
  const cuerpo = partes.map((p, i) => parrafoHTML(p) + (i === Math.min(1, partes.length - 1) ? cod + btn : '')).join('');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>${escHTML(asunto)}</title></head>
<body style="margin:0;padding:0;background:${MARCA.fondo}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${resumen}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${MARCA.fondo}"><tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:20px;overflow:hidden">
    <tr><td style="padding:26px 28px 18px;border-bottom:4px solid ${MARCA.amarillo}">
      <span style="font:900 32px/1 ${FUENTE};letter-spacing:-.04em;color:${MARCA.tinta}">pulso</span><span style="display:inline-block;width:11px;height:11px;border-radius:50%;background:${MARCA.amarillo};margin-left:3px"></span>
    </td></tr>
    <tr><td style="padding:26px 28px 12px">${cuerpo}</td></tr>
    <tr><td style="padding:18px 28px 26px;background:${MARCA.tinta}">
      <p style="margin:0 0 4px;font:800 15px/1.4 ${FUENTE};color:#ffffff">pulso<span style="color:${MARCA.amarillo}">.</span> Lo importante del día, en corto y con fuentes.</p>
      <p style="margin:0;font:400 13px/1.5 ${FUENTE};color:#a9aab0"><a href="https://pulso.com.es" style="color:#a9aab0">pulso.com.es</a> · Bluesky y X: @pulsomedio · <a href="mailto:hola@pulso.com.es" style="color:#a9aab0">hola@pulso.com.es</a></p>
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
}

export async function enviarEmail(env, { para, asunto, texto: cuerpo, boton, codigo }) {
  if (env.DEV === '1') {
    console.log(`\n=== EMAIL a ${para.join(', ')} ===\n${asunto}\n\n${cuerpo}\n`);
    return true;
  }
  // La clave se pega desde el portapapeles: quitamos espacios o saltos de línea que se cuelen
  const clave = (env.BREVO_KEY || '').trim();
  if (!clave) return false;
  try {
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': clave, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: 'pulso', email: env.REMITENTE },
        to: para.map((email) => ({ email })),
        subject: asunto,
        textContent: cuerpo,
        htmlContent: emailHTML({ asunto, texto: cuerpo, boton, codigo })
      })
    });
    if (!r.ok) console.log('Brevo no ha enviado el email:', r.status, await r.text());
    return r.ok;
  } catch (e) {
    console.log('No se ha podido contactar con Brevo:', e.message);
    return false;
  }
}

// ---------- Recuento en directo (noche electoral) ----------
// Lo que se ve en el bloque «Recuento» de la web: hemiciclo, escrutado, participación y partidos.
// Lo rellena el agente (POST /api/agente/recuento) o el panel (Portada → Recuento), siempre con
// datos del escrutinio provisional del Ministerio del Interior. Se guarda en ajustes 'recuento'.
const HEX = /^#[0-9a-f]{6}$/i;
const num = (v, min, max) => { if (v == null || v === '') return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : null; };
// Candidaturas del 29N con opciones de escaño (BOE de 3 de noviembre de 2026, candidaturas proclamadas).
// escanos2023: solo cuando es la misma candidatura que en 2023 (Junta Electoral Central). Frente Amplio,
// Podemos y Compromís iban juntos en Sumar en 2023 (31 escaños): no se comparan con nadie.
// alias: cómo puede escribirlas el Ministerio o el agente; se guardan siempre con las siglas de aquí.
// El PP va con UPN en Navarra (UPN-PP) y con el PAR en Aragón; Coalición Canaria, como CCa-1ºCAN.
export const PARTIDOS_29N = [
  { siglas: 'PP', nombre: 'Partido Popular', color: '#1d84ce', escanos2023: 137, alias: ['UPN-PP', 'UPN', 'PARTIDO POPULAR'] },
  { siglas: 'PSOE', nombre: 'Partido Socialista Obrero Español', color: '#e30613', escanos2023: 121, alias: ['PSC', 'PSC-PSOE', 'PSOE-PSC'] },
  { siglas: 'VOX', nombre: 'Vox', color: '#63be21', escanos2023: 33, alias: [] },
  { siglas: 'FA', nombre: 'Frente Amplio', color: '#f2552c', escanos2023: null, alias: ['FRENTE AMPLIO', 'SUMAR', 'C-DEM', 'COMUNS', 'CHA-IU-MS-FRENTE AMPLIO', 'FRENTE AMPLIO - FRONTE AMPLA'] },
  { siglas: 'PODEMOS', nombre: 'Podemos', color: '#6b2d84', escanos2023: null, alias: ['PODEM'] },
  { siglas: 'SALF', nombre: 'Se Acabó La Fiesta', color: '#b07a3a', escanos2023: null, alias: ['SE ACABO LA FIESTA'] },
  { siglas: 'ERC', nombre: 'Esquerra Republicana de Catalunya', color: '#ffb232', escanos2023: 7, alias: [] },
  { siglas: 'JUNTS', nombre: 'Junts per Catalunya', color: '#00c3b2', escanos2023: 7, alias: ['JXCAT', 'JXCAT-JUNTS', 'JUNTS PER CATALUNYA'] },
  { siglas: 'EH BILDU', nombre: 'Euskal Herria Bildu', color: '#b5cf18', escanos2023: 6, alias: ['BILDU', 'EHBILDU'] },
  { siglas: 'PNV', nombre: 'EAJ-PNV', color: '#008000', escanos2023: 5, alias: ['EAJ-PNV', 'EAJ PNV', 'EAJPNV'] },
  { siglas: 'BNG', nombre: 'Bloque Nacionalista Galego', color: '#76b3dd', escanos2023: 1, alias: [] },
  { siglas: 'CCa', nombre: 'Coalición Canaria-Municipalistas Primero Canarias', color: '#ffd700', escanos2023: 1, alias: ['CCA-1ºCAN', 'CCA-1CAN', '1.ºCAN-CCA', '1ºCAN-CCA', 'CC', 'COALICION CANARIA'] },
  { siglas: 'COMPROMÍS', nombre: 'Compromís: Front Valencià', color: '#ef7d00', escanos2023: null, alias: ['COMPROMIS', 'COMPROMIS-EUPV-PODEM-ERPV'] },
  { siglas: 'UPC', nombre: 'Unidad del Pueblo Canario', color: '#c2185b', escanos2023: null, alias: ['UNIDAD DEL PUEBLO CANARIO', 'NC-BC, PODEMOS, IU, SUMAR', 'NC-BC'] },
  { siglas: 'ARA MÉS', nombre: 'Ara Més-Front Ampli', color: '#f4a300', escanos2023: null, alias: ['ARA MES', 'ARA MES-EU-MS'] },
  { siglas: 'GBAI', nombre: 'Geroa Bai', color: '#2e8b57', escanos2023: null, alias: ['GEROA BAI'] },
  { siglas: 'ADELANTE', nombre: 'Adelante Andalucía', color: '#1e9e47', escanos2023: null, alias: ['ADELANTE ANDALUCIA'] }
];
const clavePartido = (x) => String(x || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
const PARTIDO_POR_CLAVE = new Map(PARTIDOS_29N.flatMap((p) => [p.siglas, ...p.alias].map((a) => [clavePartido(a), p])));
export const buscarPartido29N = (siglas) => PARTIDO_POR_CLAVE.get(clavePartido(siglas)) || null;
// Lo que ve el panel antes de que haya nada guardado
export const recuentoPorDefecto = () => ({
  activo: false, fase: 'participacion', hora: '', escrutado: 0, novedades: [],
  participacion: [{ hora: '14:00', pct: null, pct2023: null }, { hora: '18:00', pct: null, pct2023: null }, { hora: 'Final', pct: null, pct2023: 66.59 }],
  partidos: PARTIDOS_29N.map(({ siglas, nombre, color, escanos2023 }) => ({ siglas, nombre, color, escanos: 0, votos: null, escanos2023 }))
});

// Cada partido conocido (por siglas o alias) se guarda SIEMPRE con las siglas, nombre, color y escaños de
// 2023 de PARTIDOS_29N (así no se cuela un dato viejo, como «Sumar» con 31); uno desconocido se queda como
// llega, en gris si no trae color. Si dos entradas son el mismo partido («PP» y «UPN-PP»), se suman.
export function normalizarPartidos(lista) {
  const txt = (x, max) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
  return (Array.isArray(lista) ? lista : []).slice(0, 30).map((p) => {
    const base = buscarPartido29N(p?.siglas);
    return {
      siglas: base?.siglas || txt(p?.siglas, 16), nombre: base?.nombre || txt(p?.nombre, 80),
      color: base?.color || (HEX.test(p?.color || '') ? p.color.toLowerCase() : '#8a8d96'),
      escanos: num(p?.escanos, 0, 350) ?? 0, votos: num(p?.votos, 0, 100),
      escanos2023: base ? base.escanos2023 : num(p?.escanos2023, 0, 350)
    };
  }).filter((p) => p.siglas).reduce((acc, p) => {
    const ya = acc.find((x) => x.siglas === p.siglas);
    if (!ya) acc.push(p);
    else { ya.escanos += p.escanos; if (p.votos != null) ya.votos = Math.round(((ya.votos || 0) + p.votos) * 100) / 100; }
    return acc;
  }, []);
}
// Al leer lo guardado: partidos al día y, si aún no hay ni un escaño ni nada escrutado, es que todavía
// no ha empezado el recuento (aunque alguien haya marcado «Recuento en marcha» antes de tiempo).
export function prepararRecuento(r) {
  if (!r) return r;
  const partidos = normalizarPartidos(r.partidos);
  const sinDatos = !partidos.some((p) => p.escanos > 0) && !(r.escrutado > 0);
  const fase = r.fase !== 'participacion' && sinDatos ? 'participacion' : (r.fase === 'escrutinio' && r.escrutado >= 99.9 ? 'final' : r.fase);
  return { ...r, partidos, novedades: sinRepetidas(r.novedades || []), fase };
}

// antes: lo que había guardado. Sirve para apuntar solas las «Últimas horas» (ver notasAutomaticas).
export function limpiarRecuento(v, antes = null) {
  const txt = (x, max) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
  const r = {
    activo: v?.activo !== false,
    fase: ['participacion', 'escrutinio', 'final'].includes(v?.fase) ? v.fase : 'participacion',
    hora: txt(v?.hora, 5),
    escrutado: num(v?.escrutado, 0, 100) ?? 0,
    participacion: (Array.isArray(v?.participacion) ? v.participacion : []).slice(0, 4).map((p) => ({
      hora: txt(p?.hora, 12), pct: num(p?.pct, 0, 100), pct2023: num(p?.pct2023, 0, 100)
    })).filter((p) => p.hora && p.pct != null),
    partidos: normalizarPartidos(v?.partidos),
    fuente: { nombre: txt(v?.fuente?.nombre, 80) || 'Ministerio del Interior (escrutinio provisional)',
      url: /^https:\/\/\S+$/.test(v?.fuente?.url || '') ? v.fuente.url.slice(0, 300) : 'https://resultados.29neleccionesgenerales.com/' },
    // «Últimas horas»: lo que ha ido pasando en el día, la más nueva primero (máx. 12)
    automatico: v?.automatico !== false,  // si es false, el Worker no actualiza con los datos del Ministerio
    mesas: num(v?.mesas, 0, 100),  // % de mesas constituidas por la mañana (Ministerio)
    envios: txt(v?.envios, 40),    // números de envío del Ministerio: si no cambian, no hay nada nuevo
    novedades: (Array.isArray(v?.novedades) ? v.novedades : []).map((x) => ({ hora: txt(x?.hora, 5), texto: txt(x?.texto, 160) }))
      .filter((x) => x.texto).slice(0, 12),
    actualizado: Date.now()
  };
  r.novedades = sinRepetidas([...notasAutomaticas(antes, r), ...r.novedades]).slice(0, 12);
  const errores = [];
  const suma = r.partidos.reduce((s, p) => s + p.escanos, 0);
  if (suma > 350) errores.push(`Los escaños suman ${suma}: no pueden pasar de 350.`);
  if (r.hora && !/^\d{1,2}:\d{2}$/.test(r.hora)) errores.push('La hora del dato va como 22:45.');
  return { valor: r, errores };
}
// Un mismo avance de participación solo aparece una vez: se queda en su sitio y con su hora
// (la primera vez que se dio) pero con la cifra más reciente, por si el Ministerio la corrigió.
function sinRepetidas(lista) {
  const clave = (t) => (t.match(/^Participación (a las \S+|final)/) || [])[0];
  const ultimaCifra = {};
  for (const x of lista) { const k = clave(x.texto); if (k && !(k in ultimaCifra)) ultimaCifra[k] = x.texto; }
  const vistas = new Set();
  return lista.slice().reverse().filter((x) => {
    const k = clave(x.texto);
    if (!k) return true;
    if (vistas.has(k)) return false;
    vistas.add(k); x.texto = ultimaCifra[k];
    return true;
  }).reverse();
}
// Hitos que se apuntan solos al llegar datos nuevos (mismo texto para todos los partidos, sin valorar):
// un avance de participación, el cierre de los colegios, cada tramo del escrutado y el final.
const TRAMOS = [10, 25, 50, 75, 90];
function notasAutomaticas(previo, r) {
  if (!previo) return [];
  const antes = prepararRecuento(previo);  // si se marcó «en marcha» sin datos, cuenta como «antes de las 20:00»
  const hora = r.hora || isoMadrid(Date.now()).slice(11, 16);
  const pct = (n) => `${String(n).replace('.', ',')} %`;
  const notas = [];
  const top = () => [...r.partidos].sort((a, b) => b.escanos - a.escanos).filter((p) => p.escanos > 0).slice(0, 4)
    .map((p) => `${p.siglas} ${p.escanos}`).join(' · ');
  if (r.mesas != null && antes.mesas == null) notas.push({ hora, texto: `Constituidas el ${pct(r.mesas)} de las mesas electorales.` });
  for (const p of r.participacion) {
    const viejo = (antes.participacion || []).find((x) => x.hora === p.hora);
    if (!viejo) notas.push({ hora, texto: `Participación${/^\d/.test(p.hora) ? ` a las ${p.hora}` : ` ${p.hora.toLowerCase()}`}: ${pct(p.pct)}${p.pct2023 != null ? ` (en 2023, ${pct(p.pct2023)})` : ''}.` });
  }
  if ((antes.fase || 'participacion') === 'participacion' && r.fase !== 'participacion') notas.push({ hora, texto: 'Cierran los colegios: empieza el recuento.' });
  const tramo = [...TRAMOS].reverse().find((t) => r.escrutado >= t && (antes.escrutado || 0) < t);
  if (tramo && r.fase !== 'final' && top()) notas.push({ hora, texto: `Escrutado el ${pct(r.escrutado)}: ${top()}.` });
  if (antes.fase !== 'final' && r.fase === 'final' && top()) notas.push({ hora, texto: `Escrutinio terminado: ${top()}.` });
  return notas.reverse();
}
export async function leerRecuento(env) {
  const f = await env.DB.prepare("SELECT valor FROM ajustes WHERE clave = 'recuento'").first();
  const r = f?.valor ? JSON.parse(f.valor) : null;
  return r?.activo ? prepararRecuento(r) : null;
}

// ---------- Datos del Ministerio del Interior (resultados.29neleccionesgenerales.com) ----------
// La web oficial de resultados se alimenta de un servicio público en JSON. Lo leemos tal cual:
//   /backend-difu/nomenclator/getPartidosColorAgrup → catálogo de candidaturas (siglas, nombre, color)
//   /backend-difu/scope/data/getScopeData/<ámbito>/1/2/<momento>/0 → datos de España
//      (ámbito de España: 00000000000000000000000b; elección 2 = Congreso; momento 0 = día, 1 = noche)
// y lo convertimos al formato del bloque «Recuento 29N». Lo llama cada minuto el Worker pulso-recuento.
export const MINISTERIO = 'https://resultados.29neleccionesgenerales.com';
const AMBITO_ESPANA = '00000000000000000000000b';
const CABECERAS_MIN = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Referer: `${MINISTERIO}/`, Accept: 'application/json', 'Accept-Language': 'es-ES,es;q=0.9'
};
async function pedirMinisterio(ruta) {
  const r = await fetch(MINISTERIO + ruta, { headers: CABECERAS_MIN, cf: { cacheTtl: 0 } });
  const t = await r.text();
  if (!r.ok || !t.trim().startsWith('{')) throw new Error(`Ministerio ${ruta}: ${r.status}`);
  return JSON.parse(t);
}
const horaUTCaMadrid = (iso) => (iso ? isoMadrid(Date.parse(iso)).slice(11, 16) : '');
export async function leerMinisterio() {
  const [catalogo, dia, noche] = await Promise.all([
    pedirMinisterio('/backend-difu/nomenclator/getPartidosColorAgrup'),
    pedirMinisterio(`/backend-difu/scope/data/getScopeData/${AMBITO_ESPANA}/1/2/0/0`),
    pedirMinisterio(`/backend-difu/scope/data/getScopeData/${AMBITO_ESPANA}/1/2/1/0`)
  ]);
  // Candidaturas de 2026 por código de agrupación
  const conv = (catalogo.elecciones || []).find((e) => e.eleccion === 2)?.convocatoria?.['11-26']?.partidos || {};
  const agrup = {};
  for (const [cod, p] of Object.entries(conv)) if (!agrup[p.agrupacion] || cod === p.agrupacion) agrup[p.agrupacion] = p;
  const ap = dia.scope?.apertura;
  const av = dia.scope?.avances;
  const es = noche.scope?.escrutinio;
  const pro = (x) => x?.pro ?? 0;
  const participacion = (av?.avances || []).filter((a) => pro(a.participacion) > 0).map((a) => ({
    hora: a.hora, pct: pro(a.participacion), pct2023: a.avancesAnt?.[0]?.participacion?.pro ?? null
  }));
  const escrutado = pro(es?.porcCensoNocheEscrutado) || pro(es?.porcMesasEscrutadas);
  const hayEscrutinio = (es?.envio || 0) > 0 && escrutado > 0;
  if (hayEscrutinio && escrutado >= 99.9) {
    participacion.push({ hora: 'Final', pct: pro(es.participacion), pct2023: es.escrutinioAnt?.[0]?.participacion?.def ?? 66.59 });
  }
  const partidos = hayEscrutinio ? (es.partidos || []).filter((p) => pro(p.cargos) > 0 || pro(p.porcentaje) >= 1).map((p) => {
    const c = agrup[p.codigo] || {};
    return { siglas: c.siglas || `Candidatura ${p.codigo}`, nombre: c.nombre || '', color: c.color, escanos: pro(p.cargos), votos: pro(p.porcentaje) };
  }) : undefined;
  const fecha = hayEscrutinio ? es.fecha?.pro : (av?.envio > 0 ? av.fecha?.pro : ap?.fecha?.pro);
  return {
    activo: true,
    fase: hayEscrutinio ? (escrutado >= 99.9 ? 'final' : 'escrutinio') : 'participacion',
    hora: horaUTCaMadrid(fecha),
    escrutado: hayEscrutinio ? escrutado : 0,
    mesas: ap?.envio > 0 ? pro(ap.porcMesasAbiertas) : null,
    participacion,
    ...(partidos ? { partidos } : {}),
    envios: `${ap?.envio || 0}-${av?.envio || 0}-${es?.envio || 0}`,
    fuente: { nombre: 'Ministerio del Interior (escrutinio provisional)', url: `${MINISTERIO}/` }
  };
}
