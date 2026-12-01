// Vídeos de las piezas de TikTok, guardados en el almacén R2 (el mismo de las fotos).
//
// No hace falta ninguna columna nueva: el vídeo de la pieza 12 se guarda como
// "videos/pieza-12-<azar>.mp4". El azar cambia en cada subida, así la dirección nunca se queda
// guardada en ninguna caché con el vídeo viejo. Se sirve en https://pulso.com.es/videos/pieza-12-<azar>.mp4,
// que es la dirección pública que Buffer necesita para mandarlo a TikTok.
import { aleatorio } from './comun.js';

export const MAX_VIDEO = 95 * 1024 * 1024;   // Cloudflare no deja subir más de 100 MB de una vez
export const TIPOS_VIDEO = { 'video/mp4': 'mp4', 'video/quicktime': 'mov' };

const prefijo = (id) => `videos/pieza-${Number(id)}-`;

// El vídeo de una pieza: { clave, ruta, tam, subido } o null si no tiene
export async function videoDe(env, id) {
  if (!env.FOTOS) return null;
  const { objects } = await env.FOTOS.list({ prefix: prefijo(id), limit: 10 });
  if (!objects?.length) return null;
  const o = objects.sort((a, b) => b.uploaded - a.uploaded)[0];
  return { clave: o.key, ruta: `/${o.key}`, tam: o.size, subido: new Date(o.uploaded).getTime() };
}

// Todos los vídeos de piezas de una lista de ids, en una sola pasada: { [id]: { ruta, tam } }
export async function videosDe(env, ids) {
  const quiero = new Set(ids.map(Number));
  const mapa = {};
  if (!env.FOTOS || !quiero.size) return mapa;
  let cursor;
  do {
    const r = await env.FOTOS.list({ prefix: 'videos/pieza-', limit: 1000, cursor });
    for (const o of r.objects || []) {
      const id = Number(o.key.match(/^videos\/pieza-(\d+)-/)?.[1]);
      if (!quiero.has(id)) continue;
      if (!mapa[id] || new Date(o.uploaded) > new Date(mapa[id].subido)) {
        mapa[id] = { ruta: `/${o.key}`, tam: o.size, subido: new Date(o.uploaded).getTime() };
      }
    }
    cursor = r.truncated ? r.cursor : undefined;
  } while (cursor);
  return mapa;
}

// Guarda el vídeo nuevo de una pieza y borra los anteriores
export async function guardarVideo(env, id, cuerpo, tipo) {
  const ext = TIPOS_VIDEO[tipo];
  if (!ext) return null;
  const viejos = await env.FOTOS.list({ prefix: prefijo(id), limit: 100 });
  const clave = `${prefijo(id)}${aleatorio(6).toLowerCase().replace(/[^a-z0-9]/g, '')}.${ext}`;
  await env.FOTOS.put(clave, cuerpo, { httpMetadata: { contentType: tipo } });
  if (viejos.objects?.length) await env.FOTOS.delete(viejos.objects.map((o) => o.key));
  return `/${clave}`;
}

export async function borrarVideo(env, id) {
  const viejos = await env.FOTOS.list({ prefix: prefijo(id), limit: 100 });
  if (viejos.objects?.length) await env.FOTOS.delete(viejos.objects.map((o) => o.key));
}
