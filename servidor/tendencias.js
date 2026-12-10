// «Lo que se habla»: las tendencias de redes (sobre todo X) explicadas y comprobadas.
//
// Cada pocas horas el agente (en la ronda, ver AGENTE.md) mira qué es tendencia en España, se queda
// con lo que importa (5 a 8 temas), explica en una frase por qué se habla de cada uno, lo comprueba
// con fuentes que no sean la propia red y le pone una etiqueta:
//   confirmado     lo que se cuenta es verdad (lo dicen medios o fuentes oficiales)
//   sin-confirmar  circula pero nadie fiable lo ha confirmado todavía
//   bulo           es falso (lo desmiente una fuente oficial o un verificador)
//   debate         no es un dato: es una polémica o una conversación (un programa, un partido, una opinión)
// Cada entrega es una «ronda» y sustituye a la anterior. La web enseña la última si tiene menos de 8 horas.
//
// La tabla se crea sola la primera vez (CREATE TABLE IF NOT EXISTS).
import { CATEGORIAS } from './comun.js';

export const TABLA_TENDENCIAS = `CREATE TABLE IF NOT EXISTS tendencias (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hora INTEGER NOT NULL,
  datos TEXT NOT NULL
)`;
export const VIGENCIA_H = 8;
export const ESTADOS = { confirmado: 'Confirmado', 'sin-confirmar': 'Sin confirmar', bulo: 'Bulo', debate: 'Debate' };

const hechas = new WeakSet();
export async function asegurarTendencias(env) {
  if (hechas.has(env.DB)) return;
  await env.DB.prepare(TABLA_TENDENCIAS).run();
  hechas.add(env.DB);
}

const texto = (v, max) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
const esURL = (u) => typeof u === 'string' && /^https?:\/\/\S+$/i.test(u) && u.length < 2000;
// Redes sociales: valen para enseñar de dónde sale algo, nunca para confirmarlo
const RED = /^https?:\/\/([a-z0-9-]+\.)*(x|twitter|tiktok|instagram|facebook|threads|bsky|youtube|youtu|t|reddit|twitch)\.(com|net|app|be|me|tv)\//i;
export const esRed = (u) => RED.test(u || '');
// Tendencias que son insultos o acoso: no se publican (ni el hashtag)
const INSULTO = /(\bput[ao]s?\b|put[ií]sim|zorra|maric[oó]n|subnormal|retrasad|gilipoll|cabr[oó]n|mierda|hij[oa]\s*de\s*p|hdp|guarra|follar|pederast)/i;

export function limpiarRonda(e) {
  const errores = [];
  const lista = Array.isArray(e?.tendencias) ? e.tendencias.slice(0, 10) : [];
  if (lista.length < 3) errores.push('Manda de 3 a 8 tendencias (si no hay 3 que merezcan la pena, no mandes nada).');
  if (lista.length > 8) errores.push('Como mucho 8 tendencias: quédate con las que importan.');
  const vistas = new Set();
  const datos = lista.slice(0, 8).map((t, i) => {
    const n = `Tendencia ${i + 1}`;
    const d = {
      tema: texto(t?.tema, 60),
      titulo: texto(t?.titulo, 120),
      texto: texto(t?.texto, 400),
      estado: texto(t?.estado, 20),
      seccion: texto(t?.seccion, 20),
      volumen: texto(t?.volumen, 24) || null,
      noticia: texto(t?.noticia, 70) || null,
      fuentes: (Array.isArray(t?.fuentes) ? t.fuentes : []).map((f) => ({ medio: texto(f?.medio, 80), url: texto(f?.url, 2000) }))
        .filter((f) => f.medio || f.url).slice(0, 5)
    };
    if (!d.tema) errores.push(`${n}: falta "tema" (cómo sale en la red, por ejemplo «#AsambleaLaGranja» o «Arsenal»).`);
    if (vistas.has(d.tema.toLowerCase())) errores.push(`${n}: «${d.tema}» está repetida.`);
    vistas.add(d.tema.toLowerCase());
    if (INSULTO.test(d.tema) || INSULTO.test(d.titulo)) errores.push(`${n}: «${d.tema}» es un insulto o acoso: esas tendencias no se publican.`);
    if (!d.titulo) errores.push(`${n}: falta "titulo" (qué pasa, en pocas palabras).`);
    if (d.titulo.length > 90) errores.push(`${n}: el título es largo (${d.titulo.length} caracteres, máximo 90).`);
    if (d.texto.length < 40) errores.push(`${n}: falta "texto" o es muy corto: explica en una o dos frases por qué se habla de esto.`);
    if (d.texto.length > 320) errores.push(`${n}: el texto es largo (${d.texto.length} caracteres, máximo 320).`);
    if (!ESTADOS[d.estado]) errores.push(`${n}: "estado" tiene que ser ${Object.keys(ESTADOS).join(', ')}.`);
    if (!CATEGORIAS.includes(d.seccion)) errores.push(`${n}: "seccion" tiene que ser una de: ${CATEGORIAS.join(', ')}.`);
    if (d.noticia && !/^[a-z0-9-]{3,70}$/.test(d.noticia)) errores.push(`${n}: "noticia" es el id de una noticia de pulso (o no lo pongas).`);
    for (const f of d.fuentes) if (!f.medio || !esURL(f.url)) errores.push(`${n}: cada fuente necesita "medio" y un "url" que empiece por http.`);
    const fiables = d.fuentes.filter((f) => esURL(f.url) && !esRed(f.url));
    if (!fiables.length) errores.push(`${n}: hace falta al menos una fuente que no sea una red social (un medio, un organismo, un verificador).`);
    if (d.estado === 'bulo' && fiables.length < 1) errores.push(`${n}: un bulo se marca solo con un desmentido de una fuente oficial o un verificador.`);
    return d;
  });
  return { datos, errores: [...new Set(errores)] };
}

// La última ronda vigente, lista para la web (o null)
export async function rondaVigente(env, ahora = Date.now()) {
  await asegurarTendencias(env);
  const f = await env.DB.prepare('SELECT hora, datos FROM tendencias WHERE hora >= ? ORDER BY hora DESC LIMIT 1')
    .bind(ahora - VIGENCIA_H * 3600e3).first();
  if (!f) return null;
  return { hora: f.hora, lista: JSON.parse(f.datos || '[]') };
}
