// GET /api/tiempo?lat=43.5&lon=-3.8 → el tiempo de las próximas horas en ese punto, ya resumido
// para la portada: temperatura ahora, cielo, mínima y máxima de las próximas 12 horas, si va a
// llover y cuándo, y el viento.
//
// Primero AEMET (servidor/aemet.js), que es la referencia en España y afina por municipio.
// Si AEMET falla, no hay clave o el punto está fuera de España, se usa MET Norway.
//
// Los datos de reserva son del Instituto Meteorológico de Noruega (MET Norway, api.met.no), gratis y con uso
// comercial permitido citando la fuente (licencia CC BY 4.0). Sus condiciones piden identificarse
// con un User-Agent y no preguntar más de lo necesario: por eso cada punto se guarda en caché
// 30 minutos y las coordenadas se redondean a 1 decimal (unos 10 km), que además protege la
// ubicación del lector: no la guardamos en ningún sitio.
import { json, fallo } from '../../servidor/comun.js';
import { tiempoAemet } from '../../servidor/aemet.js';

const ZONA = 'Europe/Madrid';
const CACHE_SEG = 30 * 60;

export async function onRequestGet({ request, env, waitUntil }) {
  const u = new URL(request.url);
  // 2 decimales (~1 km) para acertar el municipio de una ciudad de la lista. «Mi ubicación» ya
  // llega redondeada a 1 decimal desde el navegador, así que nunca vemos dónde está el lector.
  const lat = Math.round(Number(u.searchParams.get('lat')) * 100) / 100;
  const lon = Math.round(Number(u.searchParams.get('lon')) * 100) / 100;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180
      || !u.searchParams.get('lat') || !u.searchParams.get('lon')) return fallo('Faltan las coordenadas.');

  // Caché de Cloudflare por punto redondeado: muchos lectores de la misma zona = una sola consulta
  const clave = new Request(`https://pulso.com.es/api/tiempo?lat=${lat}&lon=${lon}&f=aemet`);  // «f»: cambia si cambia la fuente, para no servir lo viejo
  const cache = caches.default;
  const guardada = await cache.match(clave);
  if (guardada) return guardada;

  let resumen = null, porque = '';
  try { resumen = await tiempoAemet(env, lat, lon); }
  catch (e) { porque = String(e.message || e).slice(0, 120); }
  if (resumen) {
    const res = json(resumen, 200, { 'Cache-Control': `public, max-age=${CACHE_SEG}`, 'X-Tiempo-Fuente': 'aemet' });
    waitUntil(cache.put(clave, res.clone()));
    return res;
  }

  let datos;
  try {
    const r = await fetch(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat}&lon=${lon}`, {
      headers: { 'User-Agent': 'pulso.com.es (hola@pulso.com.es)', Accept: 'application/json' }
    });
    if (!r.ok) return fallo('El servicio del tiempo no responde ahora.', 502);
    datos = await r.json();
  } catch (e) {
    return fallo('El servicio del tiempo no responde ahora.', 502);
  }

  // Si AEMET falló sin motivo «normal», solo 10 minutos de caché para volver a probar pronto
  const normal = /fuera de España|sin clave/.test(porque);
  const res = json(resumir(datos, Date.now()), 200, {
    'Cache-Control': `public, max-age=${normal ? CACHE_SEG : 600}`,
    'X-Tiempo-Fuente': `met (aemet: ${porque.replace(/[^\w .:()áéíóúñ-]/gi, '')})`
  });
  waitUntil(cache.put(clave, res.clone()));
  return res;
}

// Hora local de Madrid "18:00" de una fecha ISO
const horaLocal = (iso) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: ZONA });

export function resumir(datos, ahora) {
  const serie = (datos?.properties?.timeseries || []).filter((p) => Date.parse(p.time) >= ahora - 60 * 60 * 1000);
  if (!serie.length) return { error: 'Sin datos' };
  const ya = serie[0];
  const doce = serie.filter((p) => Date.parse(p.time) <= ahora + 12 * 60 * 60 * 1000);
  const temps = doce.map((p) => p.data.instant.details.air_temperature).filter(Number.isFinite);
  const vientos = doce.map((p) => p.data.instant.details.wind_speed).filter(Number.isFinite);
  // Lluvia: la primera hora con al menos 0,2 mm (llovizna que ya moja) y el total de las 12 horas
  const conLluvia = doce.filter((p) => (p.data.next_1_hours?.details?.precipitation_amount ?? 0) >= 0.2);
  const total = doce.reduce((s, p) => s + (p.data.next_1_hours?.details?.precipitation_amount ?? 0), 0);
  const simbolo = (p) => p.data.next_1_hours?.summary?.symbol_code || p.data.next_6_hours?.summary?.symbol_code || '';
  const primera = conLluvia[0];
  return {
    ahora: { temp: Math.round(ya.data.instant.details.air_temperature), cielo: simbolo(ya) },
    min: Math.round(Math.min(...temps)),
    max: Math.round(Math.max(...temps)),
    // El cielo que más se repite en las próximas horas (para decir «nublado» o «sol» del resto del día)
    cielo: masRepetido(doce.map(simbolo).filter(Boolean).map((s) => s.replace(/_(day|night|polartwilight)$/, ''))),
    lluvia: conLluvia.length ? {
      ya: Date.parse(primera.time) <= ahora + 30 * 60 * 1000,
      desde: horaLocal(primera.time),
      mm: Math.round(total * 10) / 10,
      tormenta: conLluvia.some((p) => /thunder/.test(simbolo(p)))
    } : null,
    nieve: doce.some((p) => /snow|sleet/.test(simbolo(p))),
    viento: vientos.length ? Math.round(Math.max(...vientos) * 3.6) : null,   // m/s → km/h
    hasta: horaLocal(doce[doce.length - 1].time),
    fuente: 'MET Norway',
    actualizado: datos?.properties?.meta?.updated_at || null
  };
}

function masRepetido(lista) {
  const c = {};
  for (const x of lista) c[x] = (c[x] || 0) + 1;
  return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}
