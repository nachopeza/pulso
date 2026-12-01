// Avisos push para lectores (sin cuenta: basta con activarlos en la app).
// GET    /api/avisos                         → { clave }: la clave pública VAPID que pide el navegador
// POST   /api/avisos { suscripcion, nivel }  → guarda o actualiza la suscripción ("importante" o "ultimahora")
// DELETE /api/avisos { endpoint }            → la borra (botón «Desactivar» del menú)
import { json, fallo, leerJSON } from '../../servidor/comun.js';
import { suscribir, darDeBaja } from '../../servidor/avisos.js';

export async function onRequestGet({ env }) {
  if (!env.VAPID_PUBLICA) return fallo('Los avisos todavía no están activados.', 503);
  return json({ clave: env.VAPID_PUBLICA }, 200, { 'Cache-Control': 'public, max-age=3600' });
}

export async function onRequestPost({ request, env }) {
  const c = await leerJSON(request);
  try { return json(await suscribir(env, c?.suscripcion, c?.nivel)); }
  catch (e) { return fallo(e.message); }
}

export async function onRequestDelete({ request, env }) {
  const c = await leerJSON(request);
  await darDeBaja(env, c?.endpoint);
  return json({ ok: true });
}
