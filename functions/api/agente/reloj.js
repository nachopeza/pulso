// POST /api/agente/reloj → lo llama cada 5 minutos el Worker «pulso-reloj» (carpeta reloj/).
// Hace todo lo que depende de la hora y no tiene otro momento para ocurrir:
// - Redes: programa en Buffer las piezas aprobadas que falten y apunta las ya publicadas.
// - Avisos: el resumen de la mañana, las importantes programadas que acaban de salir
//   y los avisos que no cupieron en una vuelta.
// - Boletín: «El pulso de la mañana» por email, en cuanto sale la edición (una vez al día).
// Cabecera "Authorization: Bearer <clave>": RELOJ_KEY (si existe) o AGENTE_KEY.
import { json, fallo, igualesSeguro } from '../../../servidor/comun.js';
import { redesAlDia } from '../../../servidor/buffer.js';
import { vueltaAvisos } from '../../../servidor/avisos.js';
import { vueltaBoletin } from '../../../servidor/boletin.js';

export async function onRequestPost({ request, env }) {
  const clave = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  let ok = false;
  for (const v of [env.RELOJ_KEY, env.AGENTE_KEY].filter(Boolean)) if (clave && (await igualesSeguro(clave, v))) ok = true;
  if (!ok) return fallo('Clave no válida.', 401);
  const res = {};
  // Cada parte por separado: si una falla, la otra sigue
  try { res.redes = await redesAlDia(env); } catch (e) { res.redes = { error: e.message }; }
  try { res.avisos = env.VAPID_PRIVADA ? await vueltaAvisos(env) : { error: 'Falta VAPID_PRIVADA' }; } catch (e) { res.avisos = { error: e.message }; }
  try { res.boletin = await vueltaBoletin(env); } catch (e) { res.boletin = { error: e.message }; }
  return json({ ok: true, ...res });
}
