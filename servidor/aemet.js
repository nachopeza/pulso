// El tiempo de AEMET (Agencia Estatal de Meteorología) para la portada.
//
// AEMET OpenData da la predicción por municipio, hora a hora, para hoy y mañana. Cada consulta
// son dos pasos: la API devuelve un JSON con la dirección de los datos («datos») y luego se piden
// esos datos. Hace falta la clave gratuita de AEMET, guardada en Cloudflare como AEMET_API_KEY.
//
// Como el lector nos da un punto (lat, lon) y AEMET habla de municipios, buscamos el municipio
// más cercano en la lista oficial de AEMET (unos 8.000). Esa lista casi no cambia: se descarga
// una vez, se guarda compacta en R2 y se renueva cada 90 días.
//
// El resultado tiene la misma forma que el de MET Norway (functions/api/tiempo.js), con los
// códigos de cielo traducidos a los de MET, así la portada no tiene que saber de dónde viene.
//
// Condiciones de AEMET: uso libre (también comercial) citando la fuente: «© AEMET».

const API = 'https://opendata.aemet.es/opendata/api';
const LISTA_R2 = 'sistema/aemet-municipios.json';
const LISTA_DIAS = 90;
const MAX_KM = 25;               // más lejos que esto del municipio más cercano: no es España (o es mar)

// AEMET sirve sus datos en ISO-8859-15 aunque a veces diga otra cosa: si no es UTF-8 válido,
// se lee como Latin-1 (las letras españolas coinciden).
export function decodificar(buf) {
  const bytes = new Uint8Array(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch (e) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return s;
  }
}

async function pedir(url, clave) {
  if (url.startsWith(API)) url += `${url.includes('?') ? '&' : '?'}api_key=${encodeURIComponent(clave)}`;
  const r = await fetch(url, { headers: { api_key: clave, Accept: 'application/json', 'Cache-Control': 'no-cache' } });
  const texto = decodificar(await r.arrayBuffer());
  let d;
  try { d = JSON.parse(texto); } catch (e) { throw new Error(`AEMET ${r.status}: respuesta no JSON`); }
  if (!r.ok) throw new Error(`AEMET ${r.status}: ${d?.descripcion || 'error'}`);
  return d;
}

// Los dos pasos de AEMET: primero la dirección de los datos, luego los datos
async function pedirDatos(ruta, clave) {
  const meta = await pedir(`${API}${ruta}`, clave);
  if (Array.isArray(meta)) return meta;                       // algunos maestros responden directo
  if (meta?.estado && meta.estado !== 200) throw new Error(`AEMET ${meta.estado}: ${meta.descripcion || 'error'}`);
  if (!meta?.datos) throw new Error('AEMET: falta la dirección de los datos');
  return pedir(meta.datos, clave);
}

// Lista de municipios compacta: [[id, lat, lon, nombre], ...]
export function compactar(lista) {
  return (lista || []).map((m) => [
    String(m.id || '').replace(/^id/, ''),
    Math.round(Number(m.latitud_dec) * 1e4) / 1e4,
    Math.round(Number(m.longitud_dec) * 1e4) / 1e4,
    m.nombre || ''
  ]).filter((m) => /^\d{5}$/.test(m[0]) && Number.isFinite(m[1]) && Number.isFinite(m[2]));
}

let enMemoria = null;            // dura lo que dure el proceso de Cloudflare: ahorra leer R2 en cada consulta
async function municipios(env, clave) {
  if (enMemoria && enMemoria.hasta > Date.now()) return enMemoria.lista;
  if (env.FOTOS) {
    const o = await env.FOTOS.get(LISTA_R2);
    if (o && Date.now() - o.uploaded.getTime() < LISTA_DIAS * 864e5) {
      const lista = await o.json();
      enMemoria = { lista, hasta: Date.now() + 6 * 3600e3 };
      return lista;
    }
  }
  const lista = compactar(await pedirDatos('/maestro/municipios', clave));
  if (lista.length < 5000) throw new Error(`AEMET: lista de municipios incompleta (${lista.length})`);
  if (env.FOTOS) await env.FOTOS.put(LISTA_R2, JSON.stringify(lista), { httpMetadata: { contentType: 'application/json' } });
  enMemoria = { lista, hasta: Date.now() + 6 * 3600e3 };
  return lista;
}

export function masCercano(lista, lat, lon) {
  const k = Math.cos(lat * Math.PI / 180);
  let mejor = null, d2 = Infinity;
  for (const m of lista) {
    const dy = m[1] - lat, dx = (m[2] - lon) * k;
    const d = dy * dy + dx * dx;
    if (d < d2) { d2 = d; mejor = m; }
  }
  if (!mejor) return null;
  const km = Math.sqrt(d2) * 111.2;
  return km <= MAX_KM ? { id: mejor[0], nombre: mejor[3], km: Math.round(km * 10) / 10 } : null;
}

// Canarias va una hora menos (provincias 35 Las Palmas y 38 Santa Cruz de Tenerife)
export const zonaDe = (id) => (/^(35|38)/.test(id) ? 'Atlantic/Canary' : 'Europe/Madrid');

// Minutos que la zona va por delante de UTC en ese instante
function desfase(ts, zona) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: zona, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ts));
  const g = (t) => Number(p.find((x) => x.type === t).value);
  return (Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')) - ts) / 60000;
}
// «2026-12-10» + hora 20 en Madrid → instante
export function instante(fecha, hora, zona) {
  const [y, m, d] = fecha.slice(0, 10).split('-').map(Number);
  const aprox = Date.UTC(y, m - 1, d, hora);
  return aprox - desfase(aprox - desfase(aprox, zona) * 60000, zona) * 60000;
}

// Código de cielo de AEMET → código de MET Norway (lo que entiende la portada)
//   11 despejado · 12 poco nuboso · 13 intervalos · 14-16 nuboso a cubierto · 17 nubes altas
//   2x lluvia · 3x nieve · 4x lluvia escasa · 5x tormenta · 6x tormenta con lluvia escasa
//   7x nieve escasa · 81 niebla · 82 bruma · 83 calima
export function cieloMet(codigo) {
  const c = String(codigo || '');
  const n = parseInt(c, 10);
  const noche = /n$/.test(c) ? '_night' : '_day';
  if (!Number.isFinite(n)) return '';
  if (n === 11) return 'clearsky' + noche;
  if (n === 12) return 'fair' + noche;
  if (n === 13 || n === 17) return 'partlycloudy' + noche;
  if (n >= 14 && n <= 16) return 'cloudy';
  if (n === 23) return 'rainshowers' + noche;
  if (n >= 24 && n <= 26) return 'rain';
  if (n >= 33 && n <= 36) return 'snow';
  if (n >= 43 && n <= 46) return 'lightrain';
  if (n >= 51 && n <= 64) return 'rainandthunder';
  if (n >= 71 && n <= 74) return 'lightsnow';
  if (n === 81 || n === 82) return 'fog';
  if (n === 83) return 'cloudy';
  return '';
}

const num = (v) => {
  if (v === 'Ip') return 0.1;                                 // «inapreciable»: gotas sueltas
  const x = Number(String(v ?? '').replace(',', '.'));
  return Number.isFinite(x) ? x : null;
};

// Predicción horaria de AEMET → el mismo resumen que da MET Norway
export function resumirAemet(datos, ahora, idMunicipio) {
  const p = Array.isArray(datos) ? datos[0] : datos;
  const zona = zonaDe(idMunicipio || p?.id || '');
  const horas = new Map();                                    // instante → { temp, cielo, mm, nieve, viento }
  const poner = (ts, k, v) => { if (!horas.has(ts)) horas.set(ts, {}); horas.get(ts)[k] = v; };
  for (const dia of p?.prediccion?.dia || []) {
    const ts = (x) => instante(dia.fecha, Number(x.periodo), zona);
    for (const x of dia.temperatura || []) poner(ts(x), 'temp', num(x.value));
    for (const x of dia.estadoCielo || []) if (x.value) poner(ts(x), 'cielo', cieloMet(x.value));
    for (const x of dia.precipitacion || []) poner(ts(x), 'mm', num(x.value) ?? 0);
    for (const x of dia.nieve || []) poner(ts(x), 'nieve', num(x.value) ?? 0);
    for (const x of dia.vientoAndRachaMax || []) if (x.velocidad) poner(ts(x), 'viento', num(x.velocidad[0]));
  }
  const hora = (ts) => new Date(ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: zona });
  const serie = [...horas.entries()].sort((a, b) => a[0] - b[0])
    .filter(([ts, h]) => ts >= ahora - 60 * 60 * 1000 && Number.isFinite(h.temp));
  if (!serie.length) return { error: 'Sin datos' };
  const [, ya] = serie[0];
  const doce = serie.filter(([ts]) => ts <= ahora + 12 * 60 * 60 * 1000);
  const temps = doce.map(([, h]) => h.temp);
  const vientos = doce.map(([, h]) => h.viento).filter(Number.isFinite);
  // AEMET da la lluvia de la hora que acaba en «periodo»: la de 20 es la que cae de 19 a 20
  const conLluvia = doce.filter(([, h]) => (h.mm ?? 0) >= 0.2);
  const total = doce.reduce((s, [, h]) => s + (h.mm ?? 0), 0);
  const primera = conLluvia[0];
  const cielos = doce.map(([, h]) => h.cielo).filter(Boolean);
  return {
    ahora: { temp: Math.round(ya.temp), cielo: ya.cielo || '' },
    min: Math.round(Math.min(...temps)),
    max: Math.round(Math.max(...temps)),
    cielo: masRepetido(cielos.map((s) => s.replace(/_(day|night)$/, ''))),
    lluvia: conLluvia.length ? {
      ya: primera[0] - 60 * 60 * 1000 <= ahora + 30 * 60 * 1000,
      desde: hora(primera[0] - 60 * 60 * 1000),
      mm: Math.round(total * 10) / 10,
      tormenta: conLluvia.some(([, h]) => /thunder/.test(h.cielo || '')) || cielos.some((c) => /thunder/.test(c))
    } : null,
    nieve: doce.some(([, h]) => (h.nieve ?? 0) > 0 || /snow|sleet/.test(h.cielo || '')),
    viento: vientos.length ? Math.round(Math.max(...vientos)) : null,      // AEMET ya da km/h
    hasta: hora(doce[doce.length - 1][0]),
    municipio: p?.nombre || null,
    fuente: 'AEMET',
    actualizado: p?.elaborado || null
  };
}

function masRepetido(lista) {
  const c = {};
  for (const x of lista) c[x] = (c[x] || 0) + 1;
  return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

// Todo junto: punto → municipio → predicción → resumen. Lanza un error si algo falla
// (quien llama vuelve entonces a MET Norway).
export async function tiempoAemet(env, lat, lon, ahora = Date.now()) {
  const clave = env.AEMET_API_KEY;
  if (!clave) throw new Error('sin clave de AEMET');
  const m = masCercano(await municipios(env, clave), lat, lon);
  if (!m) throw new Error('fuera de España');
  const datos = await pedirDatos(`/prediccion/especifica/municipio/horaria/${m.id}`, clave);
  const r = resumirAemet(datos, ahora, m.id);
  if (r.error) throw new Error('AEMET sin horas útiles');
  return r;
}
