// «A fondo»: los artículos de interés de pulso. Piezas más largas que una noticia (600 a 900 palabras)
// que explican un tema que importa a la gente de 16 a 30 años: vivienda, trabajo, dinero, tecnología,
// ciencia… Los escribe el agente (tarea «Mediodía»), salen al momento y se pueden retirar desde el panel.
//
// La tabla se crea sola la primera vez (CREATE TABLE IF NOT EXISTS): no hace falta lanzar una migración
// a mano. migraciones/0010_articulos.sql tiene la misma tabla para el entorno local.
import { CATEGORIAS } from './comun.js';

export const TABLA_ARTICULOS = `CREATE TABLE IF NOT EXISTS articulos (
  id TEXT PRIMARY KEY,
  titulo TEXT NOT NULL,
  tema TEXT NOT NULL,
  datos TEXT NOT NULL,
  publicado INTEGER NOT NULL,
  actualizado INTEGER NOT NULL,
  retirado INTEGER
)`;

// Una vez por base de datos (en cada servidor de Cloudflare, la primera petición la crea si falta)
const hechas = new WeakSet();
export async function asegurarArticulos(env) {
  if (hechas.has(env.DB)) return;
  await env.DB.prepare(TABLA_ARTICULOS).run();
  hechas.add(env.DB);
}

const texto = (v, max) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
const esURL = (u) => typeof u === 'string' && /^https?:\/\/\S+$/i.test(u) && u.length < 2000;

// El cuerpo va por bloques, así no entra HTML del agente en la web:
//   { "h": "Subtítulo" }   { "p": "Párrafo, con [enlaces](https://…) si hace falta" }
//   { "lista": ["…", "…"] } { "dato": "38 %", "texto": "de los jóvenes …" } (la cifra grande de pulso)
export function limpiarArticulo(e) {
  const errores = [];
  const d = {
    titulo: texto(e?.titulo, 140),
    entradilla: texto(e?.entradilla, 500),
    tema: texto(e?.tema, 20),
    cuerpo: [],
    claves: (Array.isArray(e?.claves) ? e.claves : []).map((x) => texto(x, 220)).filter(Boolean).slice(0, 4),
    fuentes: (Array.isArray(e?.fuentes) ? e.fuentes : [])
      .map((f) => ({ medio: texto(f?.medio, 100), url: texto(f?.url, 2000) })).filter((f) => f.medio || f.url).slice(0, 12),
    imagen: null
  };
  for (const b of Array.isArray(e?.cuerpo) ? e.cuerpo.slice(0, 60) : []) {
    if (typeof b?.h === 'string' && texto(b.h, 120)) d.cuerpo.push({ h: texto(b.h, 120) });
    else if (typeof b?.p === 'string' && texto(b.p, 1800)) d.cuerpo.push({ p: texto(b.p, 1800) });
    else if (Array.isArray(b?.lista)) {
      const l = b.lista.map((x) => texto(x, 400)).filter(Boolean).slice(0, 8);
      if (l.length) d.cuerpo.push({ lista: l });
    } else if (typeof b?.dato === 'string' && texto(b.dato, 14) && texto(b.texto, 200)) d.cuerpo.push({ dato: texto(b.dato, 14), texto: texto(b.texto, 200) });
    else errores.push('Hay un bloque del cuerpo que no es { "h" }, { "p" }, { "lista" } ni { "dato", "texto" }.');
  }
  if (e?.imagen && typeof e.imagen === 'object' && e.imagen.src) {
    d.imagen = {
      src: texto(e.imagen.src, 2000), alt: texto(e.imagen.alt, 300),
      credito: texto(e.imagen.credito, 200), licencia: texto(e.imagen.licencia, 80), enlace: texto(e.imagen.enlace, 2000)
    };
    if (!d.imagen.enlace) delete d.imagen.enlace;
    if (!d.imagen.alt || !d.imagen.credito || !d.imagen.licencia) errores.push('La foto necesita descripción, autoría y licencia.');
    if (!/^(https:\/\/|\/?fotos\/|img\/)[\w\-./%:~()]+$/i.test(d.imagen.src)) errores.push('La dirección de la foto no es válida.');
  }
  if (!d.titulo) errores.push('Falta el título.');
  if (d.titulo.length > 110) errores.push(`El título es demasiado largo (${d.titulo.length} caracteres, máximo 110).`);
  if (!d.entradilla) errores.push('Falta la entradilla.');
  if (!CATEGORIAS.includes(d.tema)) errores.push(`El tema tiene que ser una de las secciones: ${CATEGORIAS.join(', ')}.`);
  if (d.fuentes.length < 2) errores.push('Un artículo necesita al menos 2 fuentes.');
  for (const f of d.fuentes) if (!f.medio || !esURL(f.url)) errores.push('Cada fuente necesita el nombre del medio y un enlace que empiece por http.');
  const palabras = contarPalabras(d);
  if (palabras < 450) errores.push(`El artículo es corto (${palabras} palabras): tiene que tener entre 600 y 900.`);
  if (palabras > 1400) errores.push(`El artículo es largo (${palabras} palabras): tiene que tener entre 600 y 900.`);
  // Enlaces dentro de los párrafos: solo http(s)
  for (const b of d.cuerpo) {
    for (const m of String(b.p || '').matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)) if (!esURL(m[2])) errores.push(`El enlace «${m[1]}» no empieza por http.`);
  }
  return { datos: d, errores: [...new Set(errores)] };
}

export function contarPalabras(d) {
  const todo = [d.entradilla, ...d.cuerpo.map((b) => b.h || b.p || (b.lista || []).join(' ') || `${b.dato} ${b.texto}`)].join(' ');
  return todo.split(/\s+/).filter(Boolean).length;
}
export const minutosLectura = (d) => Math.max(2, Math.round(contarPalabras(d) / 220));

// Lo que necesita la portada y la lista (sin el cuerpo)
export function fichaArticulo(f) {
  const d = JSON.parse(f.datos || '{}');
  return {
    id: f.id, titulo: f.titulo, tema: f.tema, entradilla: d.entradilla || '',
    imagen: d.imagen ? { src: d.imagen.src, alt: d.imagen.alt } : null,
    publicado: new Date(f.publicado).toISOString(), minutos: minutosLectura(d)
  };
}
