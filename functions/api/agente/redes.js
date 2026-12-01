// POST /api/agente/redes → pone al día las redes: programa en Buffer las piezas aprobadas que falten,
// comprueba cuáles ya han salido y, si Bluesky no va por Buffer, publica Bluesky directamente.
// Lo llama el workflow de GitHub «Redes» (.github/workflows/redes.yml).
// Necesita la cabecera "Authorization: Bearer <clave>", con REDES_KEY (clave propia del aviso de redes)
// o AGENTE_KEY (la de los agentes).
import { json, fallo, igualesSeguro } from '../../../servidor/comun.js';
import { entrar } from '../../../servidor/bluesky.js';
import { canales, redesAlDia } from '../../../servidor/buffer.js';

export async function onRequestPost({ request, env }) {
  const clave = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const validas = [env.REDES_KEY, env.AGENTE_KEY].filter(Boolean);
  let ok = false;
  for (const v of validas) if (clave && (await igualesSeguro(clave, v))) ok = true;
  if (!ok) return fallo('Clave no válida.', 401);
  // ?probar=1 → solo comprueba las conexiones (Buffer y, de reserva, Bluesky), sin publicar nada
  if (new URL(request.url).searchParams.get('probar')) {
    const r = {};
    if (!env.BUFFER_KEY) r.buffer = { ok: false, motivo: 'Falta el secreto BUFFER_KEY en Cloudflare.' };
    else {
      try {
        const c = await canales(env);
        r.buffer = { ok: Boolean(c.bluesky || c.x), canales: Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.nombre])) };
        if (!c.x) r.buffer.aviso = 'No hay ninguna cuenta de X conectada en Buffer.';
        if (!c.bluesky) r.buffer.aviso = (r.buffer.aviso ? `${r.buffer.aviso} ` : '') + 'No hay ninguna cuenta de Bluesky conectada en Buffer.';
      } catch (e) { r.buffer = { ok: false, motivo: e.message }; }
    }
    if (env.BSKY_USUARIO && env.BSKY_CLAVE_APP) {
      try { const s = await entrar(env); r.blueskyDirecto = { ok: true, cuenta: s.handle }; }
      catch (e) { r.blueskyDirecto = { ok: false, motivo: e.message }; }
    }
    return json(r);
  }
  return json({ ok: true, ...(await redesAlDia(env)) });
}
